// Familieplanlægger: uge (Alle / Karla / Tristan / Mor / Far) og måned. Tryk på en dag for detaljer.
import { icon } from "./icons.js";

const DAY = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];
const DAYFULL = ["Søndag", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag"];
const MON = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const pad = (n) => String(n).padStart(2, "0");
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = (d) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));
const weekNo = (d) => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const dn = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dn); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };

export function initFamily({ toast }) {
  const $ = (id) => document.getElementById(id);
  const root = $("famRoot");
  const st = { mode: "month", who: "all", anchor: new Date(), data: null, loading: false, err: "" };
  let timer = null;

  // ------------------------------------------------------------ data
  const range = () => {
    if (st.mode === "week") { const m = monday(st.anchor); return [m, addDays(m, 7)]; }
    const first = new Date(st.anchor.getFullYear(), st.anchor.getMonth(), 1);
    return [first, new Date(first.getFullYear(), first.getMonth() + 1, 1)];
  };
  async function load(quiet = false) {
    const [a, b] = range();
    if (!quiet) { st.loading = true; render(); }
    try {
      const r = await fetch(`api/family/state?start=${key(a)}&end=${key(b)}`, { cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      st.data = await r.json(); st.err = "";
    } catch (e) { st.err = String(e.message || e); }
    st.loading = false; render();
  }
  const people = () => (st.data?.people || []).filter((p) => p.id !== "familie" || p.calendar || st.data?.demo);
  const pmap = () => Object.fromEntries((st.data?.people || []).map((p) => [p.id, p]));

  function onDay(k, who) {
    const out = [];
    for (const e of st.data?.events || []) {
      if (who !== "all" && e.owner !== who) continue;
      let ok;
      if (e.all_day) ok = e.start.slice(0, 10) <= k && k < e.end.slice(0, 10);
      else ok = key(new Date(e.start)) <= k && k <= key(new Date(new Date(e.end).getTime() - 1));
      if (ok) out.push(e);
    }
    return out.sort((x, y) => (x.all_day ? 0 : 1) - (y.all_day ? 0 : 1) || String(x.start).localeCompare(String(y.start)));
  }
  const tm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const when = (e) => (e.all_day ? "Hele dagen" : `${tm(e.start)}–${tm(e.end)}`);

  // ------------------------------------------------------------ visning
  function head() {
    const [a] = range();
    const title = st.mode === "week"
      ? `Uge ${weekNo(a)} · ${a.getDate()}. ${MON[a.getMonth()].slice(0, 3)} – ${addDays(a, 6).getDate()}. ${MON[addDays(a, 6).getMonth()].slice(0, 3)}`
      : `${MON[st.anchor.getMonth()][0].toUpperCase()}${MON[st.anchor.getMonth()].slice(1)} ${st.anchor.getFullYear()}`;
    const chips = [{ id: "all", name: "Alle", color: "#DCEBE6" }, ...(st.data?.people || []).filter((p) => p.id !== "familie")]
      .map((p) => `<button class="fchip ${st.who === p.id ? "on" : ""}" data-who="${p.id}" style="--c:${p.color}"><i></i>${esc(p.name)}</button>`).join("");
    return `<div class="fam-head">
      <div class="fam-chips">${chips}</div>
      <div class="fam-nav">
        <button class="fbtn" data-act="prev" aria-label="Forrige">${icon("chevron-left")}</button>
        <button class="ftitle" data-act="today">${title}</button>
        <button class="fbtn" data-act="next" aria-label="Næste">${icon("chevron-right")}</button>
      </div>
      <div class="fam-tools">
        <div class="seg"><button data-mode="week" class="${st.mode === "week" ? "on" : ""}">Uge</button><button data-mode="month" class="${st.mode === "month" ? "on" : ""}">Måned</button></div>
        <button class="fbtn plus" data-act="add" aria-label="Tilføj">${icon("plus")}</button>
        <button class="fbtn" data-act="setup" aria-label="Opsætning">${icon("settings")}</button>
      </div></div>`;
  }

  const chip = (e, pm, showWho = false) => {
    const c = pm[e.owner]?.color || "#999";
    return `<div class="fev ${e.all_day ? "allday" : ""}" style="--c:${c}">${e.all_day ? "" : `<b>${tm(e.start)}</b>`}<span>${esc(e.title)}</span></div>`;
  };

  function weekAll() {
    const m = monday(st.anchor), days = Array.from({ length: 7 }, (_, i) => addDays(m, i)), today = key(new Date());
    const pm = pmap();
    const rows = people();
    let h = `<div class="wk-all"><div class="wk-row wk-top"><div class="wk-lbl"></div>${days.map((d) => `<button class="wk-day ${key(d) === today ? "today" : ""}" data-day="${key(d)}" data-w="all"><small>${DAY[d.getDay()]}</small><b>${d.getDate()}</b></button>`).join("")}</div>`;
    for (const p of rows) {
      h += `<div class="wk-row"><div class="wk-lbl" style="--c:${p.color}"><i></i>${esc(p.name)}</div>`;
      for (const d of days) {
        const ev = onDay(key(d), p.id);
        h += `<button class="wk-cell ${key(d) === today ? "today" : ""}" data-day="${key(d)}" data-w="${p.id}">${ev.slice(0, 3).map((e) => chip(e, pm)).join("")}${ev.length > 3 ? `<em>+${ev.length - 3} mere</em>` : ""}</button>`;
      }
      h += "</div>";
    }
    return h + "</div>";
  }
  function weekOne() {
    const m = monday(st.anchor), today = key(new Date()), pm = pmap();
    const p = pm[st.who];
    let h = `<div class="wk-one">`;
    for (let i = 0; i < 7; i++) {
      const d = addDays(m, i), k = key(d), ev = onDay(k, st.who);
      h += `<button class="wk-col ${k === today ? "today" : ""}" data-day="${k}" data-w="${st.who}" style="--c:${p?.color || "#fff"}">
        <div class="wk-colhead"><small>${DAYFULL[d.getDay()]}</small><b>${d.getDate()}</b></div>
        <div class="wk-list">${ev.map((e) => `<div class="fev big ${e.all_day ? "allday" : ""}" style="--c:${p?.color}"><b>${when(e)}</b><span>${esc(e.title)}</span>${e.location ? `<small>${icon("map-pin")} ${esc(e.location)}</small>` : ""}</div>`).join("") || `<div class="fam-none">–</div>`}</div></button>`;
    }
    return h + "</div>";
  }
  // ---- helligdage / mærkedage (som på vægkalenderen)
  const easter = (y) => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return new Date(y, mo - 1, da); };
  const specials = (y) => {
    const E = easter(y), o = {}, put = (d, t, red = false) => { const k = key(d); (o[k] = o[k] || []).push({ t, red }); };
    const fixed = [[1, 1, "Nytårsdag", 1], [2, 14, "Valentinsdag"], [3, 8, "Kvindernes dag"], [4, 9, "Danmarks besættelse"], [5, 1, "Arbejdernes dag"], [5, 4, "Danmarks befrielse"], [6, 5, "Grundlovsdag"], [6, 24, "Sankt Hans"], [10, 31, "Halloween"], [12, 24, "Juleaften"], [12, 25, "Juledag", 1], [12, 26, "2. juledag", 1], [12, 31, "Nytårsaften"], [4, 16, "Dronning Margrethe"], [5, 26, "Kong Frederik"], [10, 5, "Kronprinsesse Mary"]];
    for (const [m, d, t, r] of fixed) put(new Date(y, m - 1, d), t, !!r);
    put(addDays(E, -49), "Fastelavn"); put(addDays(E, -7), "Palmesøndag"); put(addDays(E, -3), "Skærtorsdag", true); put(addDays(E, -2), "Langfredag", true);
    put(E, "Påskedag", true); put(addDays(E, 1), "2. påskedag", true); put(addDays(E, 26), "Store bededag", true); put(addDays(E, 39), "Kr. himmelfart", true);
    put(addDays(E, 49), "Pinsedag", true); put(addDays(E, 50), "2. pinsedag", true);
    const mother = new Date(y, 4, 1); mother.setDate(1 + ((7 - mother.getDay()) % 7) + 7); put(mother, "Mors dag");
    const a4 = new Date(y, 11, 24); a4.setDate(a4.getDate() - (a4.getDay() || 7)); put(addDays(a4, -21), "1. søndag i advent");
    return o;
  };
  const ICON_RULES = [
    [/gym|fitness|træning|styrke/i, "dumbbell"], [/biograf|film|teater/i, "clapperboard"], [/spinning|cykel|cykl/i, "bike"], [/svøm|bad|pool/i, "waves"],
    [/skole|sfo|klasse|lektie|forældre/i, "school"], [/vuggestue|børnehave|dagpleje|baby/i, "baby"], [/læge|tandlæge|sundhed|hospital|frisør/i, "stethoscope"],
    [/fødselsdag|fest|jubi|bryllup/i, "cake"], [/arbejde|møde|job|kontor|kursus/i, "briefcase"], [/yoga|pilates|meditation/i, "flower-2"],
    [/mad|middag|frokost|brunch|restaurant|kage|bag/i, "utensils"], [/musik|kor|koncert|guitar|klaver/i, "music"], [/fodbold|håndbold|volley|bold/i, "volleyball"],
    [/turnering|kamp|stævne|pokal/i, "trophy"], [/rejse|ferie|fly|lufthavn/i, "plane"], [/hund|dyrlæge|kat/i, "paw-print"], [/bil|værksted|syn/i, "car-front"],
    [/ridning|ride|hest/i, "paw-print"], [/hygge|familie|besøg|mormor|farmor/i, "heart"], [/shopping|indkøb|køb/i, "shopping-cart"], [/gave|jul/i, "gift"],
    [/tur|vandre|skov|camp/i, "tent"], [/bog|bibliotek|læs/i, "book-open"], [/male|kreativ|tegn/i, "palette"],
  ];
  const evIcon = (t) => { for (const [re, ic] of ICON_RULES) if (re.test(t)) return ic; return "calendar-days"; };
  const SEASON = [["snowflake", "tree-pine", "snowflake"], ["heart", "snowflake", "sun"], ["sprout", "wind", "egg"], ["egg", "sprout", "sun"], ["sun", "flower-2", "leaf"], ["sun", "ice-cream-cone", "waves"], ["ice-cream-cone", "sun", "umbrella"], ["sun", "apple", "leaf"], ["apple", "leaf", "school"], ["leaf", "wind", "party-popper"], ["tree-pine", "leaf", "wind"], ["tree-pine", "gift", "snowflake"]];

  function month() {
    const y = st.anchor.getFullYear(), mo = st.anchor.getMonth(), today = key(new Date()), pm = pmap();
    const n = new Date(y, mo + 1, 0).getDate(), sp = specials(y);
    const order = ["mor", "far", "tristan", "karla", "familie"];
    let cols = order.map((id) => pm[id]).filter(Boolean).filter((p) => p.id !== "familie" || p.calendar || st.data?.demo);
    if (st.who !== "all") cols = cols.filter((p) => p.id === st.who);
    const grid = `grid-template-columns:3.2rem 4.6rem minmax(5.5rem,.7fr) repeat(${cols.length},minmax(7.5rem,1fr))`;
    const ic = SEASON[mo];
    let h = `<div class="wc"><div class="wc-band"><span class="wc-deco">${ic.map((i) => icon(i)).join("")}</span><b>${MON[mo][0].toUpperCase() + MON[mo].slice(1)}</b><span class="wc-year">${y}</span><span class="wc-deco r">${[...ic].reverse().map((i) => icon(i)).join("")}</span></div>`;
    h += `<div class="wc-table"><div class="wc-row wc-hd" style="${grid}"><div class="wc-wk">Uge</div><div class="wc-dt">Dato</div><div class="wc-nt">Mærkedage</div>${cols.map((p) => `<div class="wc-p" style="--c:${p.color}">${esc(p.name)}</div>`).join("")}</div>`;
    for (let i = 1; i <= n; i++) {
      const d = new Date(y, mo, i), k = key(d), wd = d.getDay(), sps = sp[k] || [];
      const red = wd === 0 || sps.some((x) => x.red);
      h += `<div class="wc-row ${wd === 0 || wd === 6 ? "we" : ""} ${red ? "red" : ""} ${k === today ? "today" : ""} ${wd === 1 ? "mon" : ""}" style="${grid}">
        <div class="wc-wk">${wd === 1 || i === 1 ? weekNo(d) : ""}</div>
        <button class="wc-dt" data-day="${k}" data-w="all"><small>${DAY[wd].slice(0, 2)}</small><b>${i}</b></button>
        <button class="wc-nt" data-day="${k}" data-w="all">${sps.map((x) => `<span class="${x.red ? "red" : ""}">${esc(x.t)}</span>`).join("")}</button>`;
      for (const p of cols) {
        const ev = onDay(k, p.id);
        h += `<button class="wc-c" data-day="${k}" data-w="${p.id}" style="--c:${p.color}">${ev.slice(0, 2).map((e) => `<span class="wc-ev" title="${esc(e.title)}"><i>${icon(evIcon(e.title))}</i>${e.all_day ? "" : `<b>${tm(e.start)}</b>`}<em>${esc(e.title)}</em></span>`).join("")}${ev.length > 2 ? `<span class="wc-more">+${ev.length - 2}</span>` : ""}</button>`;
      }
      h += "</div>";
    }
    return h + "</div></div>";
  }

  function render() {
    let body;
    if (!st.data) body = `<div class="fam-msg">${st.err ? esc(st.err) : "Henter kalender …"}</div>`;
    else if (!st.data.configured) body = `<div class="fam-msg">Vælg først, hvilken kalender hver person bruger.<br><button class="btn primary" data-act="setup">Åbn opsætning</button></div>`;
    else body = st.mode === "week" ? (st.who === "all" ? weekAll() : weekOne()) : month();
    const demo = st.data?.demo ? `<div class="fam-demo">Demo-data – forbind Google Kalender via Home Assistant for rigtige begivenheder</div>` : "";
    const errs = st.data?.errors?.length ? `<div class="fam-err">${esc(st.data.errors.join(" · "))}</div>` : "";
    root.innerHTML = `${head()}${demo}${errs}<div class="fam-body fam-scroll ${st.loading ? "loading" : ""}">${body}</div>`;
  }

  // ------------------------------------------------------------ dag-vindue
  function openDay(k, who) {
    const pm = pmap(), d = new Date(k + "T12:00");
    const list = who === "all" ? (st.data?.people || []) : [pm[who]];
    let h = "";
    for (const p of list) {
      if (!p) continue;
      const ev = onDay(k, p.id);
      if (who === "all" && !ev.length) continue;
      h += `<div class="dy-p" style="--c:${p.color}"><div class="dy-name"><i></i>${esc(p.name)}</div>${ev.map((e) => `
        <div class="dy-ev"><div class="dy-t">${when(e)}</div><div class="dy-b"><b>${esc(e.title)}</b>${e.location ? `<small>${icon("map-pin")} ${esc(e.location)}</small>` : ""}${e.description ? `<small>${esc(e.description).slice(0, 140)}</small>` : ""}</div>
          <button class="fbtn del" data-del="${esc(e.uid)}" data-owner="${p.id}" data-rec="${esc(e.recurrence_id || "")}" aria-label="Slet">${icon("trash-2")}</button></div>`).join("") || `<div class="fam-none">Ingen begivenheder</div>`}</div>`;
    }
    if (!h) h = `<div class="fam-none big">Ingen begivenheder denne dag</div>`;
    $("dayTitle").textContent = `${DAYFULL[d.getDay()]} ${d.getDate()}. ${MON[d.getMonth()]}`;
    $("dayBody").innerHTML = h;
    $("dayAdd").dataset.day = k; $("dayAdd").dataset.who = who;
    $("famDay").hidden = false;
  }

  // ------------------------------------------------------------ opret
  function openAdd(k, who) {
    const ps = (st.data?.people || []).filter((p) => p.id !== "familie");
    const sel = who && who !== "all" ? [who] : [];
    $("addWho").innerHTML = [{ id: "alle", name: "Alle", color: "#c4b5fd" }, ...ps].map((p) => `<label class="fchip ${sel.includes(p.id) || (!sel.length && p.id === "alle") ? "on" : ""}" style="--c:${p.color}"><input type="checkbox" value="${p.id}" ${sel.includes(p.id) || (!sel.length && p.id === "alle") ? "checked" : ""}><i></i>${esc(p.name)}</label>`).join("");
    $("addTitle").value = ""; $("addDate").value = k || key(new Date()); $("addEnd").value = "";
    $("addAll").checked = false; $("addStart").value = "16:00"; $("addTo").value = "17:00"; $("addLoc").value = ""; $("addMsg").textContent = "";
    $("addTimes").hidden = false;
    $("famAdd").hidden = false;
  }
  async function saveAdd() {
    const who = [...document.querySelectorAll("#addWho input:checked")].map((i) => i.value);
    const body = { who, title: $("addTitle").value, date: $("addDate").value, end_date: $("addEnd").value || null, all_day: $("addAll").checked,
      start: $("addStart").value, end: $("addTo").value, location: $("addLoc").value };
    $("addMsg").textContent = "Gemmer …";
    try {
      const r = await fetch("api/family/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      $("famAdd").hidden = true; toast("Begivenheden er gemt");
      await load(true);
      if (!$("famDay").hidden) openDay($("dayAdd").dataset.day, $("dayAdd").dataset.who);
    } catch (e) { $("addMsg").textContent = String(e.message || e); }
  }

  // ------------------------------------------------------------ opsætning
  async function openSetup() {
    $("famSetup").hidden = false; $("setBody").textContent = "Henter kalendere …";
    try {
      const d = await (await fetch("api/family/setup", { cache: "no-store" })).json();
      const opts = (cur) => `<option value="">– ingen –</option>${d.calendars.map((c) => `<option value="${esc(c.entity_id)}" ${c.entity_id === cur ? "selected" : ""}>${esc(c.name)} (${esc(c.entity_id)})</option>`).join("")}`;
      const rows = [["karla", "Karla"], ["tristan", "Tristan"], ["mor", "Mor"], ["far", "Far"], ["familie", "Fælles (alle fire)"]];
      $("setBody").innerHTML = `${d.error ? `<div class="fam-err">${esc(d.error)}</div>` : ""}${d.demo ? `<div class="fam-demo">Kører uden Home Assistant – demo-kalendere</div>` : ""}
        ${d.calendars.length ? "" : `<div class="fam-err">Der er ingen kalendere i Home Assistant endnu. Tilføj Google Kalender under Indstillinger → Enheder & tjenester.</div>`}
        ${rows.map(([id, n]) => `<label class="set-row"><span>${n}</span><select data-cal="${id}">${opts(d.mapping[id] || "")}</select></label>`).join("")}`;
    } catch (e) { $("setBody").textContent = "Fejl: " + e; }
  }
  async function saveSetup() {
    const mapping = {}; document.querySelectorAll("#setBody select").forEach((s) => (mapping[s.dataset.cal] = s.value));
    await fetch("api/family/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ calendars: mapping }) });
    $("famSetup").hidden = true; toast("Kalendere gemt"); load();
  }

  // ------------------------------------------------------------ hændelser
  root.addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.who) { st.who = t.dataset.who; render(); return; }
    if (t.dataset.mode) { st.mode = t.dataset.mode; load(); return; }
    if (t.dataset.day) { openDay(t.dataset.day, t.dataset.w || st.who); return; }
    const act = t.dataset.act;
    if (act === "prev" || act === "next") {
      const s = act === "next" ? 1 : -1;
      st.anchor = st.mode === "week" ? addDays(st.anchor, 7 * s) : new Date(st.anchor.getFullYear(), st.anchor.getMonth() + s, 1);
      load();
    } else if (act === "today") { st.anchor = new Date(); load(); }
    else if (act === "add") openAdd(key(new Date()), st.who);
    else if (act === "setup") openSetup();
  });
  $("dayClose").addEventListener("click", () => ($("famDay").hidden = true));
  $("dayAdd").addEventListener("click", () => openAdd($("dayAdd").dataset.day, $("dayAdd").dataset.who));
  $("dayBody").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    if (!confirm("Slet begivenheden?")) return;
    try {
      const r = await fetch("api/family/event/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ owner: b.dataset.owner, uid: b.dataset.del, recurrence_id: b.dataset.rec || null }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      toast("Slettet"); await load(true); openDay($("dayAdd").dataset.day, $("dayAdd").dataset.who);
    } catch (err) { toast("Kunne ikke slette: " + (err.message || err)); }
  });
  $("addAll").addEventListener("change", () => ($("addTimes").hidden = $("addAll").checked));
  $("addWho").addEventListener("change", (e) => { e.target.closest(".fchip").classList.toggle("on", e.target.checked); });
  $("addSave").addEventListener("click", saveAdd);
  $("addCancel").addEventListener("click", () => ($("famAdd").hidden = true));
  $("setSave").addEventListener("click", saveSetup);
  $("setCancel").addEventListener("click", () => ($("famSetup").hidden = true));
  for (const id of ["famDay", "famAdd", "famSetup"]) $(id).addEventListener("click", (e) => { if (e.target.id === id) $(id).hidden = true; });

  return {
    active(on) {
      clearInterval(timer);
      if (on) { load(!!st.data); timer = setInterval(() => load(true), 120000); }
    },
  };
}
