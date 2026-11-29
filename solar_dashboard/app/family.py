"""Familieplanlægger: uge/måned for Karla, Tristan, Mor, Far og en fælles kalender.

Kalenderne hentes og skrives via Home Assistant (dens Google Kalender-forbindelse), så alt hvad der oprettes her
havner i Google Kalender, og alt der oprettes på telefonen dukker op her (HA henter fra Google ca. hvert 15. minut).
Uden Home Assistant (fx på en Pi) vises demo-data, som kan redigeres i hukommelsen.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import secrets
import struct
import threading
import time
import uuid
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx

from .config import DATA_DIR
from .store import load_json, save_json

LOG = logging.getLogger(__name__)

DEFAULT_PEOPLE = [
    {"id": "karla", "name": "Karla", "color": "#f472b6"},
    {"id": "tristan", "name": "Tristan", "color": "#60a5fa"},
    {"id": "mor", "name": "Mor", "color": "#fbbf24"},
    {"id": "far", "name": "Far", "color": "#34d399"},
]
FAMILY = {"id": "familie", "name": "Fælles", "color": "#c4b5fd"}


# --------------------------------------------------------------------------- minimal websocket-klient (kun standardbibliotek)
async def ws_call(host: str, path: str, token: str, command: dict, port: int = 80, timeout: float = 15.0) -> dict:
    """Send én kommando til Home Assistants websocket-API og returnér svaret."""
    reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
    try:
        key = base64.b64encode(secrets.token_bytes(16)).decode()
        writer.write((f"GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        await writer.drain()
        head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise RuntimeError(f"Websocket afvist: {head.split(b'\\r\\n')[0].decode(errors='ignore')}")

        async def send(obj: dict) -> None:
            data = json.dumps(obj).encode()
            mask = secrets.token_bytes(4)
            n = len(data)
            hdr = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
            writer.write(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
            await writer.drain()

        async def recv() -> dict:
            while True:
                b1, b2 = await asyncio.wait_for(reader.readexactly(2), timeout)
                op, n = b1 & 0x0F, b2 & 0x7F
                if n == 126:
                    n = struct.unpack(">H", await reader.readexactly(2))[0]
                elif n == 127:
                    n = struct.unpack(">Q", await reader.readexactly(8))[0]
                payload = await asyncio.wait_for(reader.readexactly(n), timeout) if n else b""
                if op == 8:
                    raise RuntimeError("Websocket lukket af Home Assistant")
                if op in (1, 2):
                    return json.loads(payload.decode())

        first = await recv()
        if first.get("type") != "auth_required":
            raise RuntimeError(f"Uventet svar: {first}")
        await send({"type": "auth", "access_token": token})
        auth = await recv()
        if auth.get("type") != "auth_ok":
            raise RuntimeError("Home Assistant afviste adgangen")
        await send({"id": 1, **command})
        while True:
            msg = await recv()
            if msg.get("id") == 1:
                return msg
    finally:
        writer.close()


# --------------------------------------------------------------------------- Home Assistant
class HomeAssistant:
    def __init__(self) -> None:
        self.token = os.environ.get("SUPERVISOR_TOKEN") or os.environ.get("HA_TOKEN") or ""
        self.base = os.environ.get("HA_BASE") or "http://supervisor/core"
        self.http = httpx.Client(timeout=20.0, trust_env=False, headers={"Authorization": f"Bearer {self.token}"})

    @property
    def available(self) -> bool:
        return bool(self.token)

    def calendars(self) -> list[dict]:
        r = self.http.get(f"{self.base}/api/calendars")
        r.raise_for_status()
        return [{"entity_id": c["entity_id"], "name": c.get("name") or c["entity_id"]} for c in r.json()]

    def events(self, entity: str, start: datetime, end: datetime) -> list[dict]:
        r = self.http.get(f"{self.base}/api/calendars/{entity}", params={"start": start.isoformat(), "end": end.isoformat()})
        r.raise_for_status()
        out = []
        for e in r.json():
            s, en = e.get("start") or {}, e.get("end") or {}
            all_day = "date" in s and "dateTime" not in s
            out.append({
                "uid": e.get("uid"), "recurrence_id": e.get("recurrence_id"),
                "title": e.get("summary") or "(uden titel)",
                "start": s.get("date") or s.get("dateTime"), "end": en.get("date") or en.get("dateTime"),
                "all_day": all_day, "location": e.get("location") or "", "description": e.get("description") or "",
            })
        return out

    def create(self, entity: str, ev: dict) -> None:
        body = {"entity_id": entity, "summary": ev["title"]}
        if ev.get("location"):
            body["location"] = ev["location"]
        if ev.get("description"):
            body["description"] = ev["description"]
        if ev["all_day"]:
            d0 = date.fromisoformat(ev["date"])
            body["start_date"] = d0.isoformat()
            body["end_date"] = (date.fromisoformat(ev.get("end_date") or ev["date"]) + timedelta(days=1)).isoformat()
        else:
            body["start_date_time"] = f"{ev['date']} {ev['start']}:00"
            body["end_date_time"] = f"{ev.get('end_date') or ev['date']} {ev['end']}:00"
        r = self.http.post(f"{self.base}/api/services/calendar/create_event", json=body)
        if r.status_code >= 400:
            raise RuntimeError(f"Home Assistant afviste: {r.text[:200]}")

    def delete(self, entity: str, uid: str, recurrence_id: str | None = None) -> None:
        cmd = {"type": "calendar/event/delete", "entity_id": entity, "uid": uid}
        if recurrence_id:
            cmd["recurrence_id"] = recurrence_id
        host = self.base.split("//", 1)[1].split("/", 1)[0]
        res = asyncio.run(ws_call(host.split(":")[0], "/core/websocket" if "supervisor" in host else "/api/websocket", self.token, cmd,
                                  int(host.split(":")[1]) if ":" in host else 80))
        if not res.get("success"):
            raise RuntimeError((res.get("error") or {}).get("message") or "Kunne ikke slette")


# --------------------------------------------------------------------------- planlægger
class FamilyPlanner:
    def __init__(self, tz: ZoneInfo) -> None:
        self.tz = tz
        self.ha = HomeAssistant()
        self.path = DATA_DIR / "family.json"
        self.cfg = load_json(self.path, {"calendars": {}})
        self._lock = threading.RLock()
        self._cache: dict[tuple, tuple[float, list]] = {}
        self._demo: list[dict] = []
        self._demo_ready = False

    # ---- opsætning
    def people(self) -> list[dict]:
        return [{**p, "calendar": (self.cfg.get("calendars") or {}).get(p["id"], "")} for p in DEFAULT_PEOPLE] + \
               [{**FAMILY, "calendar": (self.cfg.get("calendars") or {}).get("familie", "")}]

    def setup_info(self) -> dict:
        cals, err = [], None
        if self.ha.available:
            try:
                cals = self.ha.calendars()
            except Exception as e:  # noqa: BLE001
                err = str(e)
        else:
            cals = [{"entity_id": f"demo.{p['id']}", "name": f"Demo – {p['name']}"} for p in DEFAULT_PEOPLE]
        return {"demo": not self.ha.available, "calendars": cals, "mapping": self.cfg.get("calendars") or {}, "error": err}

    def save_setup(self, mapping: dict) -> None:
        valid = {p["id"] for p in DEFAULT_PEOPLE} | {"familie"}
        with self._lock:
            self.cfg["calendars"] = {k: str(v) for k, v in mapping.items() if k in valid and v}
            save_json(self.path, self.cfg)
            self._cache.clear()

    # ---- demo
    def _ensure_demo(self) -> None:
        if self._demo_ready:
            return
        mon = date.today() - timedelta(days=date.today().weekday())

        def add(owner, d, title, st=None, en=None, loc=""):
            day = mon + timedelta(days=d)
            self._demo.append({"uid": uuid.uuid4().hex, "recurrence_id": None, "title": title, "owner": owner,
                               "start": (f"{day}T{st}:00" if st else str(day)), "end": (f"{day}T{en}:00" if st else str(day + timedelta(days=1))),
                               "all_day": not st, "location": loc, "description": ""})
        add("karla", 0, "Skole", "08:00", "14:00"); add("karla", 2, "Svømning", "16:30", "17:30", "Svømmehallen")
        add("karla", 4, "Legeaftale hos Emma", "15:00", "18:00"); add("karla", 5, "Fødselsdag", None)
        add("tristan", 0, "Vuggestue", "08:00", "15:00"); add("tristan", 1, "Vuggestue", "08:00", "15:00")
        add("tristan", 3, "Besøg hos farmor", "10:00", "13:00"); add("tristan", 4, "Vuggestue", "08:00", "14:00")
        add("mor", 0, "Arbejde", "08:00", "16:00"); add("mor", 1, "Arbejde", "08:00", "16:00"); add("mor", 3, "Yoga", "18:00", "19:00", "Studiet")
        add("mor", 5, "Brunch med veninder", "10:30", "13:00")
        add("far", 0, "Arbejde", "07:30", "16:00"); add("far", 2, "Fodbold", "19:00", "20:30", "Banen"); add("far", 4, "Tandlæge", "09:00", "09:45")
        add("far", 6, "Madlavning", "17:00", "19:00")
        add("familie", 5, "Middag hos mormor og morfar", "17:30", "21:00", "Aalborg"); add("familie", 6, "Familiehygge", "14:00", "17:00")
        first = date.today().replace(day=1)
        nxt = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
        for i in range((nxt - first).days):
            day = first + timedelta(days=i)
            wd = day.weekday()
            if str(day) >= str(mon) and str(day) < str(mon + timedelta(days=7)):
                continue  # ugen ovenfor er allerede fyldt
            def put(owner, title, st=None, en=None, loc="", day=day):
                self._demo.append({"uid": uuid.uuid4().hex, "recurrence_id": None, "title": title, "owner": owner,
                                   "start": (f"{day}T{st}:00" if st else str(day)), "end": (f"{day}T{en}:00" if st else str(day + timedelta(days=1))),
                                   "all_day": not st, "location": loc, "description": ""})
            if wd < 5:
                put("mor", "Arbejde", "08:00", "16:00"); put("far", "Arbejde", "07:30", "16:00")
                if wd in (0, 1, 4): put("tristan", "Vuggestue", "08:00", "15:00")
                if wd < 4: put("karla", "Skole", "08:00", "14:00")
            if wd == 1 and i % 2 == 0: put("mor", "Yoga", "18:00", "19:00")
            if wd == 2: put("far", "Fodbold", "19:00", "20:30")
            if wd == 3 and i % 3 == 0: put("karla", "Svømning", "16:30", "17:30")
            if wd == 3 and i % 2: put("mor", "Spinning", "17:00", "18:00")
            if i % 9 == 4: put("far", "Fitness", "17:00", "18:00")
            if wd == 5 and i % 2 == 0: put("familie", "Biograf", "19:00", "21:30")
            if i % 13 == 6: put("tristan", "Læge", "10:00", "10:30")
        self._demo_ready = True

    # ---- hent / opret / slet
    def state(self, start: date, end: date) -> dict:
        people = self.people()
        events: list[dict] = []
        errors: list[str] = []
        s_dt = datetime.combine(start, datetime.min.time(), self.tz)
        e_dt = datetime.combine(end, datetime.min.time(), self.tz)
        if not self.ha.available:
            self._ensure_demo()
            for ev in self._demo:
                d = (ev["start"] or "")[:10]
                if str(start) <= d < str(end) or (ev["all_day"] and ev["start"] < str(end) and ev["end"] > str(start)):
                    events.append({**ev, "calendar": "demo"})
        else:
            for p in people:
                ent = p["calendar"]
                if not ent:
                    continue
                key = (ent, str(start), str(end))
                with self._lock:
                    hit = self._cache.get(key)
                if hit and time.time() - hit[0] < 45:
                    evs = hit[1]
                else:
                    try:
                        evs = self.ha.events(ent, s_dt, e_dt)
                    except Exception as err:  # noqa: BLE001
                        errors.append(f"{p['name']}: {err}")
                        evs = hit[1] if hit else []
                    else:
                        with self._lock:
                            self._cache[key] = (time.time(), evs)
                events += [{**e, "owner": p["id"], "calendar": ent} for e in evs]
        return {"demo": not self.ha.available, "people": people, "events": events, "errors": errors,
                "configured": any(p["calendar"] for p in people) or not self.ha.available}

    def create(self, who: list[str], ev: dict) -> list[str]:
        if not ev.get("title"):
            raise ValueError("Skriv en titel")
        cals = {p["id"]: p["calendar"] for p in self.people()}
        targets = [w for w in who if w != "alle"]
        if "alle" in who:  # fælles kalender hvis den findes, ellers alle fire personers kalendere
            targets += ["familie"] if (cals.get("familie") or not self.ha.available) else [p["id"] for p in DEFAULT_PEOPLE]
        targets = list(dict.fromkeys(targets))
        if not self.ha.available:
            self._ensure_demo()
            for t in targets:
                if ev["all_day"]:
                    st, en = ev["date"], str(date.fromisoformat(ev.get("end_date") or ev["date"]) + timedelta(days=1))
                else:
                    st, en = f"{ev['date']}T{ev['start']}:00", f"{ev.get('end_date') or ev['date']}T{ev['end']}:00"
                self._demo.append({"uid": uuid.uuid4().hex, "recurrence_id": None, "title": ev["title"], "owner": t, "start": st, "end": en,
                                   "all_day": bool(ev["all_day"]), "location": ev.get("location", ""), "description": ev.get("description", "")})
            return targets
        done = []
        for t in targets:
            if not cals.get(t):
                raise ValueError(f"Der er ikke valgt en kalender til {t} (tryk på tandhjulet)")
            self.ha.create(cals[t], ev)
            done.append(t)
        with self._lock:
            self._cache.clear()
        return done

    def delete(self, owner: str, uid: str, recurrence_id: str | None) -> None:
        if not self.ha.available:
            self._demo = [e for e in self._demo if e["uid"] != uid]
            return
        ent = {p["id"]: p["calendar"] for p in self.people()}.get(owner)
        if not ent:
            raise ValueError("Ukendt kalender")
        self.ha.delete(ent, uid, recurrence_id)
        with self._lock:
            self._cache.clear()
