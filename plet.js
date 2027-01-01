/* Pleť: produkty, místo a doporučená rutina. Data zůstávají v tomto zařízení (localStorage).
   Počasí: open-meteo.com (zdarma, bez klíče). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.PletLogic;
  const KEY = "stickies:plet";
  let data = { products: [], place: null, skin: "normal" };
  try { Object.assign(data, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* prázdná data */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { $("status").textContent = "Nejde uložit, úložiště prohlížeče je nedostupné."; } };

  let weather = null, loading = false, failed = false, day = 0;
  let when = new Date().getHours() >= 15 ? "pm" : "am";

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (k === "on") e.addEventListener("click", v); else if (v !== false && v != null) e.setAttribute(k, v); }
    e.append(...kids.filter((k) => k != null && k !== false));
    return e;
  }
  const typeName = (k) => (L.TYPES.find((t) => t[0] === k) || [k, k])[1];
  const seg = (list, current, pick, label) => el("div", { class: "seg", role: "group", "aria-label": label },
    ...list.map(([k, t]) => el("button", { type: "button", "aria-pressed": String(current === k), on: () => pick(k) }, t)));

  async function loadWeather() {
    if (!data.place) return;
    loading = true; failed = false; render();
    const p = data.place;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=temperature_2m_max,temperature_2m_min,uv_index_max,wind_speed_10m_max,precipitation_probability_max&hourly=relative_humidity_2m&forecast_days=2&timezone=auto`);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json(), d = j.daily;
      weather = d.time.map((t, i) => {
        const hum = j.hourly.relative_humidity_2m.slice(i * 24 + 7, i * 24 + 20).filter((x) => x != null);   // přes den
        return { tmax: Math.round(d.temperature_2m_max[i]), tmin: Math.round(d.temperature_2m_min[i]), uv: Math.round(d.uv_index_max[i] || 0),
          wind: Math.round(d.wind_speed_10m_max[i]), rain: d.precipitation_probability_max[i] || 0, humidity: Math.round(hum.reduce((a, b) => a + b, 0) / hum.length), date: t };
      });
    } catch (e) { weather = null; failed = true; }
    loading = false; render();
  }

  async function findPlace(q) {
    $("status").textContent = "Hledám…";
    try {
      const r = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=cs&name=" + encodeURIComponent(q));
      const g = (await r.json()).results?.[0];
      if (!g) { $("status").textContent = "Takové místo jsem nenašla."; return; }
      data.place = { name: g.name, lat: g.latitude, lon: g.longitude }; save();
      $("status").textContent = ""; $("place").value = ""; loadWeather();
    } catch (e) { $("status").textContent = "Místo se nepodařilo ověřit. Zkus to s internetem."; }
  }

  function renderWeather() {
    const box = $("weather");
    if (!data.place) return box.replaceChildren(el("p", { class: "muted" }, "Napiš město a ukážu, co dnes tvoje pleť potřebuje."));
    if (loading) return box.replaceChildren(el("p", { class: "muted" }, "Načítám počasí…"));
    if (failed || !weather) return box.replaceChildren(el("p", { class: "muted" }, "Počasí se nenačetlo."), el("button", { type: "button", class: "btn sec", on: loadWeather }, "Zkusit znovu"));
    const w = weather[day];
    const stat = (v, t) => el("div", {}, el("b", {}, v), el("span", {}, t));
    box.replaceChildren(
      el("div", { class: "row" }, el("h2", {}, data.place.name), seg([[0, "Dnes"], [1, "Zítra"]], day, (k) => { day = k; render(); }, "Den")),
      el("div", { class: "stats" }, stat(`${w.tmax}°`, `noc ${w.tmin}°`), stat(String(w.uv), "UV index"), stat(`${w.humidity} %`, "vlhkost"), stat(`${w.wind}`, "vítr km/h")));
  }

  function renderRoutine() {
    const box = $("routine");
    if (!weather || loading || !data.place) return box.replaceChildren();
    if (!data.products.length) return box.replaceChildren(el("p", { class: "muted" }, "Přidej níž aspoň jeden produkt a sestavím rutinu."));
    const w = weather[day];
    const r = L.routine(data.products, w, data.skin, new Date(w.date + "T12:00:00").getDay());
    const steps = r[when];
    box.replaceChildren(
      seg([["am", "Ráno"], ["pm", "Večer"]], when, (k) => { when = k; render(); }, "Část dne"),
      steps.length ? el("ol", {}, ...steps.map((s) => el("li", {}, el("b", {}, s.name), el("small", {}, typeName(s.type)), s.why ? el("p", {}, s.why) : null)))
        : el("p", { class: "muted" }, "Na tuhle část dne z tvých produktů nic nesedí."),
      ...(when === "pm" ? r.notes.map((n) => el("p", { class: "note" }, n)) : []),
      ...(r.missing.length ? [el("p", { class: "note" }, "Chybí ti: " + r.missing.join(" "))] : []));
  }

  function renderProducts() {
    $("skin").replaceChildren(...L.SKIN.map(([k, t]) => el("button", { type: "button", "aria-pressed": String(data.skin === k), on: () => { data.skin = k; save(); render(); } }, t)));
    const list = [...data.products].sort((a, b) => L.TYPES.findIndex((t) => t[0] === a.type) - L.TYPES.findIndex((t) => t[0] === b.type));
    $("products").replaceChildren(...list.map((p) => el("li", {}, el("span", {}, el("b", {}, p.name), el("small", {}, typeName(p.type))),
      el("button", { type: "button", class: "x", "aria-label": "Smazat " + p.name, on: () => {
        const i = data.products.indexOf(p); data.products.splice(i, 1); save(); render();
        $("status").replaceChildren(`Smazáno: ${p.name} `, el("button", { type: "button", class: "link", on: () => { data.products.splice(i, 0, p); save(); $("status").textContent = ""; render(); } }, "Zpět"));
      } }, "✕"))));
  }

  function render() { renderWeather(); renderRoutine(); renderProducts(); }

  $("type").append(...L.TYPES.map(([k, t]) => el("option", { value: k }, t)));
  $("placeForm").addEventListener("submit", (e) => { e.preventDefault(); const q = $("place").value.trim(); if (q) findPlace(q); });
  $("addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("name").value.trim(), type = $("type").value;
    if (!name || !type) { $("status").textContent = "Vyplň název i druh produktu."; return; }
    data.products.push({ id: Date.now().toString(36), name: name.slice(0, 80), type }); save();
    $("status").textContent = ""; $("name").value = ""; $("type").value = ""; render(); $("name").focus();
  });
  render();
  loadWeather();
})();
