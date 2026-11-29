"""Webserver: leverer dashboardet og et JSON-API med al data."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import Body, FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import WEB_DIR, load_config
from .energy import EnergyTracker
from .providers.demo import DemoProvider
from .providers.prices import PriceProvider
from .providers.news import NewsProvider, demo_news
from .providers.weather import WeatherProvider, demo_weather
from .store import Store, iso

LOG = logging.getLogger("dashboard")

cfg = load_config()
tz = ZoneInfo(cfg["timezone"])
store = Store()
force_demo = bool(cfg.get("demo"))
demo_ok = force_demo or bool(cfg.get("demo_when_disabled", True))

prices = PriceProvider(cfg["prices"], store, tz, demo_fallback=demo_ok)
solar_live = not force_demo and bool(cfg["solplanet"].get("enabled") and cfg["solplanet"].get("host"))
tracker = EnergyTracker(tz, price_lookup=prices.price_at, source="solplanet" if solar_live else "demo")

threads: list = []
solplanet = vw = tuya = None
demo_parts: set[str] = set()

if solar_live:
    from .providers.solplanet import SolplanetProvider

    solplanet = SolplanetProvider(cfg["solplanet"], store, tracker)
    threads.append(solplanet)
elif demo_ok:
    demo_parts.add("solar")

if not force_demo and cfg["vw"].get("enabled") and cfg["vw"].get("username"):
    from .providers.vw import VWProvider

    vw = VWProvider(cfg["vw"], store)
    threads.append(vw)
elif demo_ok:
    demo_parts.add("car")

if not force_demo and cfg["tuya"].get("enabled"):
    from .providers.tuya import TuyaProvider

    tuya = TuyaProvider(cfg["tuya"], store)
    from .charger_stats import ChargerStats

    tuya.stats = ChargerStats(tz, prices.price_at, cfg["tuya"].get("charger_start_kwh") or 0)
    threads.append(tuya)
elif demo_ok:
    demo_parts.update({"devices", "charger"})

if not force_demo and cfg["prices"].get("enabled", True):
    threads.append(prices)

wcfg = cfg["weather"]
weather_live = (not force_demo and wcfg.get("enabled", True)
                and wcfg.get("latitude") not in (None, "") and wcfg.get("longitude") not in (None, ""))
if weather_live:
    threads.append(WeatherProvider(wcfg, store, tz))
elif demo_ok:
    demo_parts.add("weather")

if not force_demo and cfg["news"].get("enabled", True):
    threads.append(NewsProvider(cfg["news"], store))

demo = DemoProvider(store, tracker, tz, demo_parts) if demo_parts else None
if demo:
    threads.append(demo)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    for t in threads:
        t.start()
    LOG.info("Startet: %s", ", ".join(t.name for t in threads) or "intet")
    yield
    for t in threads:
        stop = getattr(t, "stop", None)
        if stop:
            stop()
    tracker.save()


app = FastAPI(title="Solar Dashboard", lifespan=lifespan, docs_url="/api/docs", redoc_url=None)


@app.middleware("http")
async def _no_stale_cache(request, call_next):
    resp = await call_next(request)
    if not request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-cache, must-revalidate"   # browseren spørger altid, om filen er ændret
    return resp


@app.get("/api/state")
def api_state() -> JSONResponse:
    snap = store.snapshot()
    snap["prices"] = prices.snapshot()
    if tuya is not None and getattr(tuya, "stats", None):
        snap["charger_stats"] = tuya.stats.summary()
    if (snap.get("cameras") or {}).get("items") is None and demo_ok:
        snap["cameras"] = {"demo": True, "items": [{"id": "demo-1", "name": "Indkørsel", "online": True},
                                                   {"id": "demo-2", "name": "Baghave", "online": True},
                                                   {"id": "demo-3", "name": "Gadedør", "online": True},
                                                   {"id": "demo-4", "name": "Garage", "online": True}]}
    if not (snap.get("news") or {}).get("items") and demo_ok:
        snap["news"] = demo_news()
    if not weather_live and demo_ok:
        snap["weather"] = demo_weather(tz, wcfg.get("demo_effect") or "snow")
    snap["energy"] = tracker.summary()
    snap["server_time"] = iso(datetime.now(tz))
    snap["ui"] = {
        "title": cfg["ui"].get("title"),
        "refresh_seconds": cfg["ui"].get("refresh_seconds", 5),
        "night_dim": cfg["ui"].get("night_dim"),
        "car_name": cfg["vw"].get("name") or "ID.3",
        "cheap_window_hours": cfg["prices"].get("cheap_window_hours", 3),
        "demo_parts": sorted(demo_parts),
        "weather_effects": wcfg.get("effects", "full"),
    }
    return JSONResponse(snap, headers={"Cache-Control": "no-store"})


def _toggle(dev_id: str, value: bool | None) -> dict:
    try:
        if dev_id.startswith("demo-") and demo is not None:
            return demo.toggle(dev_id, value)
        if tuya is None:
            raise HTTPException(404, "Tuya er ikke sat op")
        return tuya.toggle(dev_id, value)
    except KeyError as err:
        raise HTTPException(404, f"Ukendt enhed {dev_id}") from err
    except HTTPException:
        raise
    except Exception as err:  # noqa: BLE001
        LOG.warning("Kunne ikke skifte %s: %s", dev_id, err)
        raise HTTPException(502, str(err)) from err


@app.post("/api/devices/{dev_id}/toggle")
def api_toggle(dev_id: str, body: dict | None = Body(default=None)) -> dict:
    value = body.get("on") if isinstance(body, dict) else None
    return _toggle(dev_id, value)


@app.post("/api/charger/toggle")
def api_charger(body: dict | None = Body(default=None)) -> dict:
    charger = store.get("charger") or {}
    if not charger.get("id"):
        raise HTTPException(404, "Ingen lader fundet")
    value = body.get("on") if isinstance(body, dict) else None
    return _toggle(charger["id"], value)


@app.post("/api/car/target")
def api_car_target(body: dict = Body(...)) -> dict:
    try:
        level = float(body.get("level"))
    except (TypeError, ValueError) as err:
        raise HTTPException(400, "level mangler") from err
    car = store.get("car") or {}
    try:
        if car.get("demo") and demo is not None:
            return demo.set_target(level)
        if vw is None:
            raise HTTPException(404, "VW er ikke sat op")
        return vw.set_target(level)
    except HTTPException:
        raise
    except Exception as err:  # noqa: BLE001
        LOG.warning("Kunne ikke sætte ladegrænse: %s", err)
        raise HTTPException(502, str(err)) from err


@app.post("/api/car/climate")
def api_car_climate(body: dict = Body(...)) -> dict:
    start = bool(body.get("on"))
    car = store.get("car") or {}
    try:
        if car.get("demo") and demo is not None:
            return demo.set_climate(start)
        if vw is None:
            raise HTTPException(404, "VW er ikke sat op")
        return vw.set_climate(start)
    except HTTPException:
        raise
    except Exception as err:  # noqa: BLE001
        LOG.warning("Kunne ikke styre klima: %s", err)
        raise HTTPException(502, str(err)) from err


@app.get("/api/camera/{cam_id}/snapshot")
async def api_camera_snapshot(cam_id: str, w: int = 480):
    import asyncio

    from fastapi.responses import Response

    from .providers.camera import snapshot

    w = max(160, min(w, 1280))
    if cam_id.startswith("demo-"):
        return Response(await snapshot("", w, True), media_type="image/jpeg", headers={"Cache-Control": "no-store"})
    if tuya is None:
        raise HTTPException(404, "Tuya er ikke sat op")
    try:
        source = await asyncio.to_thread(tuya.stream_url, cam_id)
    except KeyError as err:
        raise HTTPException(404, "Ukendt kamera") from err
    except Exception as err:  # noqa: BLE001
        raise HTTPException(502, str(err)) from err
    data = await snapshot(source, w)
    if not data:
        raise HTTPException(504, "Kameraet gav intet billede")
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/camera/{cam_id}/stream")
async def api_camera(cam_id: str, w: int = 480, fps: int = 4):
    import asyncio

    from fastapi.responses import StreamingResponse

    from .providers.camera import mjpeg_stream

    w = max(160, min(w, 1280))
    fps = max(1, min(fps, 12))
    demo_cam = cam_id.startswith("demo-")
    source = ""
    if not demo_cam:
        if tuya is None:
            raise HTTPException(404, "Tuya er ikke sat op")
        try:
            source = await asyncio.to_thread(tuya.stream_url, cam_id)
        except KeyError as err:
            raise HTTPException(404, "Ukendt kamera") from err
        except Exception as err:  # noqa: BLE001
            LOG.warning("Kamera %s: %s", cam_id, err)
            raise HTTPException(502, str(err)) from err
    return StreamingResponse(mjpeg_stream(source, w, fps, demo_cam),
                             media_type="multipart/x-mixed-replace; boundary=frame",
                             headers={"Cache-Control": "no-store"})


@app.get("/api/diag/camera")
async def api_diag_camera(ip: str):
    import ipaddress

    from .diag import scan

    try:
        addr = ipaddress.ip_address(ip)
    except ValueError as err:
        raise HTTPException(400, "Ugyldig IP-adresse") from err
    if not addr.is_private:
        raise HTTPException(400, "Kun adresser på dit eget netværk")
    return await scan(ip)


@app.post("/api/camera/login")
async def api_camera_login(body: dict = Body(...)) -> dict:
    import ipaddress

    from .diag import find_stream

    cam_id, ip = str(body.get("id") or ""), str(body.get("ip") or "").strip()
    try:
        if not ipaddress.ip_address(ip).is_private:
            raise ValueError
    except ValueError as err:
        raise HTTPException(400, "Skriv kameraets IP-adresse på dit eget netværk") from err
    res = await find_stream(ip, str(body.get("user") or "admin"), str(body.get("password") or ""))
    if res.get("ok"):
        if tuya is None:
            raise HTTPException(404, "Tuya er ikke sat op")
        tuya.save_camera_url(cam_id, res["url"])
        return {"ok": True, "besked": "Fundet og gemt. Billedet kommer om lidt.", "porte": res.get("porte")}
    return {"ok": False, "besked": res.get("fejl")}


@app.get("/api/diag/cameras")
async def api_diag_cameras():
    import asyncio

    if tuya is None:
        raise HTTPException(404, "Tuya er ikke sat op")
    await asyncio.to_thread(tuya.scan_cameras)
    return await asyncio.to_thread(tuya.camera_debug)


@app.get("/api/diag/charger")
def api_diag_charger() -> dict:
    if tuya is None:
        raise HTTPException(404, "Tuya er ikke sat op")
    return tuya.charger_debug()


# ------------------------------------------------------------------ familieplanlægger
family = None


def _family():
    global family
    if family is None:
        from .family import FamilyPlanner

        family = FamilyPlanner(tz)
    return family


@app.get("/api/family/state")
def api_family_state(start: str, end: str) -> dict:
    from datetime import date

    try:
        s, e = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError as err:
        raise HTTPException(400, "Ugyldig dato") from err
    if (e - s).days > 60 or e <= s:
        raise HTTPException(400, "Ugyldigt tidsrum")
    return _family().state(s, e)


@app.get("/api/family/setup")
def api_family_setup() -> dict:
    return _family().setup_info()


@app.post("/api/family/setup")
def api_family_setup_save(body: dict = Body(...)) -> dict:
    _family().save_setup(body.get("calendars") or {})
    return {"ok": True}


@app.post("/api/family/event")
def api_family_event(body: dict = Body(...)) -> dict:
    who = [str(w) for w in body.get("who") or []]
    if not who:
        raise HTTPException(400, "Vælg mindst en person")
    ev = {k: body.get(k) for k in ("title", "date", "end_date", "start", "end", "all_day", "location", "description")}
    ev["title"] = (ev["title"] or "").strip()
    ev["all_day"] = bool(ev["all_day"])
    if not ev["date"]:
        raise HTTPException(400, "Vælg en dato")
    if not ev["all_day"]:
        ev["start"] = ev["start"] or "09:00"
        ev["end"] = ev["end"] or "10:00"
        if (ev.get("end_date") or ev["date"]) == ev["date"] and ev["end"] <= ev["start"]:
            h = int(ev["start"][:2]) + 1
            ev["end"] = f"{min(h, 23):02d}:{ev['start'][3:5]}" if h < 24 else "23:59"
    try:
        return {"ok": True, "oprettet_i": _family().create(who, ev)}
    except ValueError as err:
        raise HTTPException(400, str(err)) from err
    except Exception as err:  # noqa: BLE001
        LOG.warning("Kunne ikke oprette begivenhed: %s", err)
        raise HTTPException(502, str(err)) from err


@app.post("/api/family/event/delete")
def api_family_event_delete(body: dict = Body(...)) -> dict:
    try:
        _family().delete(str(body.get("owner") or ""), str(body.get("uid") or ""), body.get("recurrence_id"))
        return {"ok": True}
    except ValueError as err:
        raise HTTPException(400, str(err)) from err
    except Exception as err:  # noqa: BLE001
        LOG.warning("Kunne ikke slette begivenhed: %s", err)
        raise HTTPException(502, str(err)) from err


@app.get("/api/health")
def api_health() -> dict:
    return {"ok": True, "threads": {t.name: t.is_alive() for t in threads}}


@app.get("/")
def index() -> FileResponse:
    return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-cache"})


app.mount("/", StaticFiles(directory=WEB_DIR), name="web")
