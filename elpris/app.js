(() => {
  "use strict";

  // ---- Konstanter -------------------------------------------------------
  const API = "https://api.energidataservice.dk/dataset";
  const TZ = "Europe/Copenhagen";
  const VAT = 0.25;             // dansk moms
  const EUR_DKK = 7.46;         // kun brugt hvis et datasæt kun har EUR-priser
  const DAY_MS = 24 * 3600 * 1000;
  const DATA_EVERY_MS = 10 * 60 * 1000;
  const VIEW_EVERY_MS = 30 * 1000;
  const COLORS = { low: "#22c55e", mid: "#f59e0b", high: "#ef4444" };
  const LEVEL_TEXT = { low: "Billig", mid: "Normal", high: "Dyr" };
  const SVG_NS = "http://www.w3.org/2000/svg";

  // ---- Tilstand ---------------------------------------------------------
  const state = {
    area: localStorage.getItem("elpris.area") === "DK2" ? "DK2" : "DK1",
    vat: localStorage.getItem("elpris.vat") === "excl" ? "excl" : "incl",
    day: "today",
    intervals: [],  // {start: Date, end: Date, kwh: number} kr/kWh ekskl. moms, sorteret
    stepMin: 0,
    source: "",
    updated: null,
    error: null,
  };
  let chart = null; // senest tegnede diagram, bruges af musen/fingeren

  // ---- Hjælpere (altid dansk tid, uanset enhedens tidszone) -------------
  const $ = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  const timeFmt = new Intl.DateTimeFormat("da-DK", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
  const minFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, minute: "2-digit" });

  const dayKey = (d) => dayFmt.format(d);           // "2026-12-27"
  const timeOf = (d) => timeFmt.format(d);          // "14.00" (dansk skrivemåde)
  const hourOf = (d) => Number(hourFmt.format(d));  // 0-23
  const minOf = (d) => Number(minFmt.format(d));    // 0-59
  const vatFactor = () => (state.vat === "incl" ? 1 + VAT : 1);
  const money = (kwh) => fmt.format(kwh * vatFactor());
  const avgOf = (arr) => arr.reduce((s, x) => s + x.kwh, 0) / arr.length;

  // ---- Data --------------------------------------------------------------
  // Energi Data Service sender tid uden tidszone i UTC. "Z" gør tidspunktet entydigt.
  const parseUtc = (s) => new Date(/([zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : s + "Z");

  function parseRecords(records) {
    const rows = [];
    for (const r of records) {
      const t = r.TimeUTC || r.HourUTC;
      if (!t) continue;
      let perMWh = r.DayAheadPriceDKK ?? r.SpotPriceDKK;
      if (perMWh == null) {
        const eur = r.DayAheadPriceEUR ?? r.SpotPriceEUR;
        if (eur == null) continue;
        perMWh = Number(eur) * EUR_DKK;
      }
      rows.push({ start: parseUtc(t), kwh: Number(perMWh) / 1000 }); // kr/MWh -> kr/kWh
    }
    rows.sort((a, b) => a.start - b.start);
    const uniq = rows.filter((r, i) => i === 0 || r.start.getTime() !== rows[i - 1].start.getTime());
    const step = uniq.length > 1
      ? Math.min(...uniq.slice(1).map((r, i) => r.start - uniq[i].start))
      : 60 * 60000;
    uniq.forEach((r, i) => {
      r.end = i + 1 < uniq.length ? uniq[i + 1].start : new Date(r.start.getTime() + step);
    });
    return { intervals: uniq, stepMin: Math.round(step / 60000) };
  }

  async function fetchDataset(name, area, from, to) {
    const qs = new URLSearchParams({
      start: from,
      end: to,
      filter: JSON.stringify({ PriceArea: [area] }),
      limit: "1000",
    });
    const res = await fetch(`${API}/${name}?${qs}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`${name} HTTP ${res.status}`);
    const json = await res.json();
    return json.records || [];
  }

  async function loadPrices() {
    const area = state.area;
    const now = Date.now();
    const from = dayKey(new Date(now - DAY_MS)) + "T00:00";
    const to = dayKey(new Date(now + 2 * DAY_MS)) + "T00:00";
    const errors = [];
    // 15-min data først; time-data som reserve
    for (const name of ["DayAheadPrices", "Elspotprices"]) {
      try {
        const { intervals, stepMin } = parseRecords(await fetchDataset(name, area, from, to));
        if (area !== state.area) return; // området er skiftet undervejs
        if (intervals.length) {
          Object.assign(state, { intervals, stepMin, source: name, error: null, updated: new Date() });
          return;
        }
        errors.push(`${name}: ingen data`);
      } catch (err) {
        errors.push(err.message || String(err));
      }
    }
    if (area === state.area) state.error = errors.join("; ");
  }

  // ---- Udregninger -------------------------------------------------------
  const dayIvs = (which) => {
    const key = dayKey(new Date(Date.now() + (which === "tomorrow" ? DAY_MS : 0)));
    return state.intervals.filter((iv) => dayKey(iv.start) === key);
  };

  const currentIv = (nowMs) => state.intervals.find((iv) => iv.start.getTime() <= nowMs && nowMs < iv.end.getTime()) || null;

  // Tertiler for dagen: billig / normal / dyr
  function levels(arr) {
    const s = arr.map((x) => x.kwh).sort((a, b) => a - b);
    if (!s.length) return null;
    return {
      lo: s[Math.floor(s.length / 3)],
      hi: s[Math.min(s.length - 1, Math.floor((2 * s.length) / 3))],
    };
  }
  const levelOf = (kwh, th) => (!th ? "mid" : kwh <= th.lo ? "low" : kwh >= th.hi ? "high" : "mid");

  // Billigste sammenhængende 3 timer fra nu (gennemsnit af intervallerne)
  function cheapestWindow(nowMs, hours = 3) {
    const iv = state.intervals;
    if (!iv.length) return null;
    const span = hours * 3600e3;
    const lastEnd = iv[iv.length - 1].end.getTime();
    let best = null;
    for (const c of iv) {
      if (c.end.getTime() <= nowMs) continue;
      const s = c.start.getTime();
      const e = s + span;
      if (e > lastEnd) break;
      let sum = 0;
      let n = 0;
      for (const x of iv) {
        const t = x.start.getTime();
        if (t >= s && t < e) { sum += x.kwh; n++; }
      }
      if (n && (!best || sum / n < best.kwh)) best = { start: c.start, end: new Date(e), kwh: sum / n };
    }
    return best;
  }

  // ---- Diagram -----------------------------------------------------------
  function svgEl(name, attrs, text) {
    const n = document.createElementNS(SVG_NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function renderChart(ivs) {
    const svg = $("chart");
    const W = Math.max(300, Math.round(svg.parentElement.clientWidth));
    const H = 260, padL = 40, padR = 8, padT = 10, padB = 24;
    const iw = W - padL - padR, ih = H - padT - padB;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    chart = null;
    if (!ivs.length) {
      svg.append(svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "tick" }, "Ingen priser for denne dag endnu"));
      return;
    }

    const f = vatFactor();
    const vals = ivs.map((iv) => iv.kwh * f);
    const lo = Math.min(0, ...vals);
    let hi = Math.max(0, ...vals);
    if (hi - lo < 0.05) hi = lo + 0.05;
    const span = hi - lo;
    const y = (v) => padT + ((hi - v) / span) * ih;

    // Gitter og akseetiketter
    const step = [0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2].find((s) => span / s <= 5) || 2;
    for (let k = Math.ceil(lo / step); k * step <= hi + 1e-9; k++) {
      const v = (k * step) || 0;
      const ty = y(v);
      svg.append(svgEl("line", { x1: padL, x2: W - padR, y1: ty, y2: ty, class: v === 0 ? "axis" : "grid" }));
      svg.append(svgEl("text", { x: padL - 6, y: ty + 4, "text-anchor": "end", class: "tick" }, fmt.format(v)));
    }

    // Søjler
    const th = levels(ivs);
    const slot = iw / ivs.length;
    const bw = Math.max(1, slot * 0.8);
    const nowMs = Date.now();
    ivs.forEach((iv, i) => {
      const v = vals[i];
      const top = y(Math.max(v, 0));
      const bot = y(Math.min(v, 0));
      const x = padL + i * slot + (slot - bw) / 2;
      const isNow = iv.start.getTime() <= nowMs && nowMs < iv.end.getTime();
      svg.append(svgEl("rect", {
        x, y: top, width: bw, height: Math.max(1, bot - top), rx: 2,
        fill: COLORS[levelOf(iv.kwh, th)],
        class: isNow ? "bar now" : "bar",
      }));
      if (hourOf(iv.start) % 3 === 0 && minOf(iv.start) === 0) {
        svg.append(svgEl("text", { x: x + bw / 2, y: H - 6, "text-anchor": "middle", class: "tick" }, timeOf(iv.start)));
      }
    });

    chart = { ivs, slot, padL, W };
  }

  function showReadout(e) {
    if (!chart) return;
    const r = $("chart").getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * chart.W;
    const i = Math.floor((x - chart.padL) / chart.slot);
    if (i < 0 || i >= chart.ivs.length) return;
    const iv = chart.ivs[i];
    $("readout").textContent = `${timeOf(iv.start)}–${timeOf(iv.end)} · ${money(iv.kwh)} kr/kWh`;
  }

  // ---- Visning -----------------------------------------------------------
  function setPressed(selector, key, value) {
    document.querySelectorAll(selector).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[key] === value)));
  }

  function render() {
    const now = new Date();
    const nowMs = now.getTime();

    setPressed("[data-area]", "area", state.area);
    setPressed("[data-vat]", "vat", state.vat);

    const today = dayIvs("today");
    const tomorrow = dayIvs("tomorrow");
    $("tomorrowBtn").disabled = tomorrow.length === 0;
    if (state.day === "tomorrow" && !tomorrow.length) state.day = "today";
    setPressed("[data-day]", "day", state.day);

    // Nu
    const cur = currentIv(nowMs);
    const hero = $("hero");
    $("unit").textContent = state.vat === "incl" ? "kr/kWh inkl. moms" : "kr/kWh ekskl. moms";
    if (cur) {
      const lvl = levelOf(cur.kwh, levels(today));
      hero.dataset.level = lvl;
      $("heroPrice").textContent = money(cur.kwh);
      $("heroLabel").textContent = `Nu · ${timeOf(cur.start)}–${timeOf(cur.end)}`;
      $("heroLevel").textContent = LEVEL_TEXT[lvl];
      $("heroSub").textContent = today.length ? `Gennemsnit i dag: ${money(avgOf(today))} kr/kWh` : "";
    } else {
      hero.dataset.level = "";
      $("heroPrice").textContent = "–";
      $("heroLabel").textContent = "Nu";
      $("heroLevel").textContent = "";
      $("heroSub").textContent = state.intervals.length
        ? "Ingen pris for dette tidspunkt"
        : state.error ? `Kunne ikke hente priser: ${state.error}` : "Henter priser …";
    }

    // Dagens tal
    const dayList = state.day === "tomorrow" ? tomorrow : today;
    const dayName = state.day === "tomorrow" ? "i morgen" : "i dag";
    $("chartTitle").textContent = `Priser ${dayName}`;
    if (dayList.length) {
      const mn = dayList.reduce((a, b) => (b.kwh < a.kwh ? b : a));
      const mx = dayList.reduce((a, b) => (b.kwh > a.kwh ? b : a));
      $("statMin").textContent = money(mn.kwh);
      $("statMinT").textContent = `kl. ${timeOf(mn.start)}`;
      $("statAvg").textContent = money(avgOf(dayList));
      $("statMax").textContent = money(mx.kwh);
      $("statMaxT").textContent = `kl. ${timeOf(mx.start)}`;
    } else {
      for (const id of ["statMin", "statAvg", "statMax"]) $(id).textContent = "–";
      for (const id of ["statMinT", "statMaxT"]) $(id).textContent = "";
    }

    // Billigste 3 timer
    const cheap = cheapestWindow(nowMs);
    $("cheapCard").hidden = !cheap;
    if (cheap) {
      const nextDay = dayKey(cheap.start) !== dayKey(now) ? "i morgen " : "";
      $("cheapBody").textContent = `${nextDay}${timeOf(cheap.start)}–${timeOf(cheap.end)} · ${money(cheap.kwh)} kr/kWh i snit`;
    }

    // Diagram
    renderChart(dayList);
    $("chartNote").textContent = tomorrow.length ? "" : "Morgendagens priser offentliggøres typisk ca. kl. 13.";

    // Status
    const bits = [];
    if (state.updated) bits.push(`Opdateret kl. ${timeOf(state.updated)}`);
    if (state.source) bits.push(`${state.source}, ${state.stepMin} min`);
    if (state.error && state.intervals.length) bits.push(`Sidste hentning fejlede: ${state.error}`);
    $("status").textContent = bits.join(" · ");
    document.title = cur ? `${money(cur.kwh)} kr · Elpris ${state.area}` : `Elpris ${state.area}`;
  }

  const refresh = () => loadPrices().then(render);

  // ---- Start -------------------------------------------------------------
  function bind() {
    document.querySelectorAll("[data-area]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.area === state.area) return;
      state.area = b.dataset.area;
      localStorage.setItem("elpris.area", state.area);
      Object.assign(state, { intervals: [], stepMin: 0, source: "", updated: null, error: null });
      render();
      refresh();
    }));
    document.querySelectorAll("[data-vat]").forEach((b) => b.addEventListener("click", () => {
      state.vat = b.dataset.vat;
      localStorage.setItem("elpris.vat", state.vat);
      render();
    }));
    document.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => {
      state.day = b.dataset.day;
      render();
    }));

    const svg = $("chart");
    svg.addEventListener("pointermove", showReadout);
    svg.addEventListener("pointerdown", showReadout);
    svg.addEventListener("pointerleave", () => { $("readout").textContent = ""; });

    let t;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(render, 150); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  }

  bind();
  render();
  refresh();
  setInterval(render, VIEW_EVERY_MS);
  setInterval(refresh, DATA_EVERY_MS);
})();
