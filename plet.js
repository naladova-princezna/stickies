/* Pleť: produkty, místo a doporučená rutina. Data zůstávají v tomto zařízení (localStorage).
   Počasí: open-meteo.com (zdarma, bez klíče). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.PletLogic;
  const KEY = "stickies:plet";
  let data = { products: [], place: null, skin: "normal", concerns: [], noPerfume: false, pregnant: false };
  try { Object.assign(data, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* prázdná data */ }
  data.products = data.products.map(L.upgrade);
  let editing = null, form = { actives: [], skin: [], concerns: [] };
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
    const r = L.routine(data.products, w, data, w.date);
    const steps = r[when];
    box.replaceChildren(
      seg([["am", "Ráno"], ["pm", "Večer"]], when, (k) => { when = k; render(); }, "Část dne"),
      steps.length ? el("ol", {}, ...steps.map((s) => el("li", {}, el("b", {}, s.name), el("small", {}, typeName(s.type)), s.why ? el("p", {}, s.why) : null)))
        : el("p", { class: "muted" }, "Na tuhle část dne z tvých produktů nic nesedí."),
      ...r.notes.map((n) => el("p", { class: "note" }, n)),
      ...(r.missing.length ? [el("p", { class: "note" }, "Chybí ti: " + r.missing.join(" "))] : []));
  }

  const toggle = (list, k) => { const i = list.indexOf(k); if (i < 0) list.push(k); else list.splice(i, 1); };
  function chips(host, list, isOn, pick) {
    $(host).replaceChildren(...list.map(([k, t]) => el("button", { type: "button", "aria-pressed": String(isOn(k)), "data-k": k, on: () => { pick(k); } }, t)));
  }
  function renderForm() {
    chips("fActives", L.ACTIVES, (k) => form.actives.includes(k), (k) => { toggle(form.actives, k); renderForm(); });
    chips("fSkin", L.SKIN, (k) => form.skin.includes(k), (k) => { toggle(form.skin, k); renderForm(); });
    chips("fConcerns", L.CONCERNS, (k) => form.concerns.includes(k), (k) => { toggle(form.concerns, k); renderForm(); });
    const type = $("type").value;
    $("spfRow").hidden = type !== "spf" && type !== "cream";
    $("submit").textContent = editing ? "Uložit" : "Přidat";
    $("cancel").hidden = !editing;
  }
  function fillForm(p) {
    editing = p || null;
    form = { actives: [...(p?.actives || [])], skin: [...(p?.skin || [])], concerns: [...(p?.concerns || [])] };
    $("name").value = p?.name || ""; $("type").value = p?.type || "";
    for (const [id, key] of [["fWhen", "when"], ["fTexture", "texture"], ["fFreq", "freq"], ["fSpf", "spf"], ["fOpened", "opened"], ["fPao", "pao"]]) $(id).value = p?.[key] || "";
    $("fPerfume").checked = Boolean(p?.perfume); $("fPaused").checked = Boolean(p?.paused);
    $("more").open = Boolean(p);
    renderForm();
  }
  function summary(p) {
    const name = (list, k) => (list.find((x) => x[0] === k) || [k, k])[1];
    return [typeName(p.type), ...p.actives.map((a) => name(L.ACTIVES, a)), p.spf ? "SPF " + p.spf : "", p.paused ? "teď nepoužívám" : ""].filter(Boolean).join(" · ");
  }

  function renderProducts() {
    chips("skin", L.SKIN, (k) => data.skin === k, (k) => { data.skin = k; save(); render(); });
    chips("concerns", L.CONCERNS, (k) => data.concerns.includes(k), (k) => { toggle(data.concerns, k); save(); render(); });
    $("noPerfume").checked = data.noPerfume; $("pregnant").checked = data.pregnant;
    const order = (p) => L.TYPES.findIndex((t) => t[0] === p.type);
    const list = [...data.products].sort((a, b) => order(a) - order(b));
    $("products").replaceChildren(...list.map((p) => el("li", { class: p.paused ? "off" : false },
      el("button", { type: "button", class: "item", "aria-label": "Upravit " + p.name, on: () => { fillForm(p); $("addForm").scrollIntoView({ block: "center" }); } }, el("b", {}, p.name), el("small", {}, summary(p))),
      el("button", { type: "button", class: "x", "aria-label": "Smazat " + p.name, on: () => {
        const i = data.products.indexOf(p); data.products.splice(i, 1); save(); if (editing === p) fillForm(null); render();
        $("status").replaceChildren(`Smazáno: ${p.name} `, el("button", { type: "button", class: "link", on: () => { data.products.splice(i, 0, p); save(); $("status").textContent = ""; render(); } }, "Zpět"));
      } }, "✕"))));
  }

  function render() { renderWeather(); renderRoutine(); renderProducts(); }

  $("type").append(...L.TYPES.map(([k, t]) => el("option", { value: k }, t)));
  $("placeForm").addEventListener("submit", (e) => { e.preventDefault(); const q = $("place").value.trim(); if (q) findPlace(q); });
  $("type").addEventListener("change", renderForm);
  $("cancel").addEventListener("click", () => fillForm(null));
  $("addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("name").value.trim(), type = $("type").value;
    if (!name || !type) { $("status").textContent = "Vyplň název i druh produktu."; $("status").scrollIntoView({ block: "center" }); return; }
    const p = { id: editing?.id || Date.now().toString(36), name: name.slice(0, 80), type, actives: form.actives, skin: form.skin, concerns: form.concerns,
      when: $("fWhen").value, texture: $("fTexture").value, freq: $("fFreq").value, spf: type === "spf" || type === "cream" ? $("fSpf").value : "",
      opened: $("fOpened").value, pao: $("fPao").value, perfume: $("fPerfume").checked, paused: $("fPaused").checked };
    const i = editing ? data.products.indexOf(editing) : -1;
    if (i >= 0) data.products[i] = p; else data.products.push(p);
    save(); $("status").textContent = ""; fillForm(null); render();
  });
  for (const id of ["noPerfume", "pregnant"]) $(id).addEventListener("change", (e) => { data[id] = e.target.checked; save(); render(); });
  fillForm(null);
  render();
  loadWeather();
})();
