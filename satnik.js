/* Šatník: databáze oblečení, návrhy outfitů a plán po dnech.
   Data: tabulky wardrobe_* a soukromý bucket "wardrobe" v Supabase (RLS: každý vidí jen své).
   Počasí: open-meteo.com (zdarma, bez klíče). Návrhy počítá satnik-logic.js v prohlížeči. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.SatnikLogic;
  const CATS = [["top", "Trička a košile"], ["layer", "Saka a svetry"], ["bottom", "Kalhoty a sukně"], ["dress", "Šaty"], ["outer", "Bundy a kabáty"], ["shoes", "Boty"], ["accessory", "Doplňky"]];
  /* Typy: [klíč, název, skupina, kam se hodí (výchozí), sezona (výchozí)]. Nový typ = jeden řádek. */
  const BC = ["work", "school", "free"], BCF = ["work", "formal"];
  const KINDS = [
    ["tricko", "Tričko", "top", BC], ["kosile", "Košile", "top", ["work", "school", "formal"]], ["halenka", "Halenka", "top", ["work", "formal"]], ["polo", "Polo", "top", BC], ["rolak", "Rolák", "top", BC, "cold"], ["top", "Top, tílko", "top", ["free"], "warm"], ["sporttop", "Sportovní tričko", "top", ["sport"]],
    ["sako", "Sako", "layer", BCF], ["svetr", "Svetr", "layer", BC], ["kardigan", "Kardigan", "layer", BC], ["vesta", "Vesta", "layer", BC], ["mikina", "Mikina", "layer", ["free", "sport"]],
    ["dziny", "Džíny", "bottom", BC], ["spolkalhoty", "Společenské kalhoty", "bottom", BCF], ["chino", "Chino kalhoty", "bottom", BC], ["sukne", "Sukně", "bottom", ["work", "school", "formal"]], ["kratasy", "Kraťasy", "bottom", ["free"], "warm"], ["teplaky", "Tepláky, legíny", "bottom", ["sport", "free"]],
    ["saty", "Šaty", "dress", BC], ["spolsaty", "Společenské šaty", "dress", ["formal"]], ["overal", "Overal", "dress", BC],
    ["kabat", "Kabát", "outer", [], "cold"], ["trenc", "Trenčkot", "outer", []], ["bunda", "Bunda", "outer", []], ["zimbunda", "Zimní bunda", "outer", [], "cold"],
    ["tenisky", "Tenisky", "shoes", BC], ["mokasiny", "Mokasíny", "shoes", ["work", "school", "formal"]], ["lodicky", "Lodičky", "shoes", BCF], ["baleriny", "Baleríny", "shoes", BC], ["kotnikove", "Kotníkové boty", "shoes", BC, "cold"], ["kozacky", "Kozačky", "shoes", BC, "cold"], ["sandaly", "Sandály", "shoes", ["free"], "warm"], ["sportboty", "Sportovní boty", "shoes", ["sport"]],
    ["kabelka", "Kabelka", "accessory", []], ["batoh", "Batoh", "accessory", ["school", "free", "sport"]], ["pasek", "Pásek", "accessory", []], ["satek", "Šátek, šála", "accessory", []], ["sperk", "Šperk", "accessory", []], ["hodinky", "Hodinky", "accessory", []],
  ];
  const kindName = (k) => (KINDS.find((x) => x[0] === k) || [])[1];
  const typeName = (i) => kindName(i.kind) || label(CATS, i.category);
  const WARM = [["all", "Celoročně"], ["warm", "Teplé dny"], ["cold", "Zima"]];
  const OCC = [["work", "Business casual"], ["school", "Škola"], ["free", "Volno"], ["formal", "Společnost"], ["sport", "Sport"]];
  const STATUS = [["ok", "Ve skříni"], ["wash", "V prádle"], ["stored", "Uklizeno"]];
  const label = (list, k) => (list.find((x) => x[0] === k) || [k, k])[1];

  let items = [], outfits = [], plan = [], weather = {}, place = null;
  let tab = "today", occasion = "work", filter = "", brandFilter = "", locked = [], ideas = null, idea = 0;
  const urls = new Map();

  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const uid = () => StickiesCloud.session().user.id;
  const rest = (path, opts) => StickiesCloud.rest("/rest/v1/" + path, opts);
  const byId = (ids) => ids.map((id) => items.find((i) => i.id === id)).filter(Boolean);

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "on") e.addEventListener("click", v);
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    e.append(...kids.filter((k) => k != null && k !== false));
    return e;
  }
  const btn = (text, on, cls = "btn") => el("button", { type: "button", class: cls, on }, text);
  function chips(host, list, isOn, toggle) {
    host.replaceChildren(...list.map(([k, t]) => el("button", { type: "button", "aria-pressed": String(isOn(k)), on: () => toggle(k) }, t)));
    return host;
  }
  const fail = (e) => { $("status").textContent = e.status === 0 ? "offline" : "chyba: " + e.message; };
  async function run(fn) { try { $("status").textContent = ""; await fn(); } catch (e) { fail(e); } }

  /* ---------- fotky ---------- */
  async function photoUrl(path) {
    if (!urls.has(path)) urls.set(path, (async () => {
      const key = "/satnik-foto/" + path;
      const cache = window.caches && await caches.open("fonts"); // tuhle mezipaměť service worker při aktualizaci nemaže
      let res = cache && await cache.match(key);
      if (!res) {
        const blob = await StickiesCloud.storage("authenticated/wardrobe/" + path);
        res = new Response(blob);
        if (cache) await cache.put(key, res.clone());
      }
      return URL.createObjectURL(await res.blob());
    })().catch((e) => { urls.delete(path); throw e; }));
    return urls.get(path);
  }
  /* Bez fotky ukáže siluetu typu v barvě kusu. */
  const SHAPES = {
    top: "M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-1 3-7 3-8 0Z", bottom: "M7 3h10l2 18h-5l-2-11-2 11H5Z",
    dress: "M9 3c0 3 6 3 6 0l1 6-1 2 4 10H5l4-10-1-2Z", layer: "M8 3 4 6 3 20h4V10v11h4V8l1-1 1 1v13h4V10v10h4L20 6l-4-3-4 4Z",
    outer: "M8 2 4 5 3 21h4V11v11h10V11v10h4L20 5l-4-3-4 4Z", shoes: "M3 10h6l4 4 7 2c1 .5 1 3 0 3H3Z", accessory: "M5 9h14l1 12H4ZM9 9V7a3 3 0 0 1 6 0v2h-1.5V7a1.5 1.5 0 0 0-3 0v2Z",
  };
  function silhouette(item) {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    p.setAttribute("d", SHAPES[item.category] || SHAPES.top); p.setAttribute("fill", item.color);
    p.setAttribute("stroke", "#0003"); p.setAttribute("stroke-width", ".3"); svg.append(p);
    return svg;
  }
  function picture(item) {
    const box = el("span", { class: "pic" }, silhouette(item));
    if (item.photo_path) photoUrl(item.photo_path).then((u) => box.replaceChildren(el("img", { src: u, alt: "" }))).catch(() => {});
    return box;
  }
  function tile(item, { on, pressed, note } = {}) {
    return el("button", {
      type: "button", class: "tile" + (item.status === "ok" ? "" : " off"), "aria-label": item.name + (note ? ", " + note : ""),
      "aria-pressed": pressed == null ? null : String(pressed), on: on || (() => openItem(item)),
    }, picture(item), note ? el("small", {}, note) : null);
  }
  function icon(id) {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    u.setAttribute("href", "#" + id); svg.setAttribute("aria-hidden", "true"); svg.append(u); return svg;
  }
  /* Outfit jako rozložený na posteli: hlavní kusy velké, zbytek menší vedle. */
  function flatlay(list, { onPiece, isLocked } = {}) {
    const main = ["top", "dress", "bottom"], side = ["outer", "layer", "shoes", "accessory"];
    const make = (i) => {
      const lock = isLocked && isLocked(i.id);
      return el("button", { type: "button", class: "lay c-" + i.category, "aria-label": i.name + (lock ? ", zůstává" : ""), "aria-pressed": onPiece && isLocked ? String(lock) : null, on: () => (onPiece || openItem)(i) },
        picture(i), lock ? el("span", { class: "lock" }, icon("i-lock")) : null);
    };
    const col = (order) => order.flatMap((c) => list.filter((i) => i.category === c)).map(make);
    const a = col(main), b = col(side);
    return el("div", { class: "flatlay" + (b.length ? "" : " solo") }, el("div", { class: "main" }, ...a), b.length ? el("div", { class: "side" }, ...b) : null);
  }

  /* ---------- hlášky a spodní panel ---------- */
  let toastTimer = 0, undoFn = null;
  function toast(text, undo) {
    clearTimeout(toastTimer); undoFn = undo || null;
    $("toast").firstElementChild.textContent = text; $("toast").lastElementChild.hidden = !undo; $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 6000);
  }
  $("toast").lastElementChild.addEventListener("click", () => { $("toast").hidden = true; if (undoFn) run(async () => { await undoFn(); render(); }); });
  let sheetDone = null;
  function openSheet(title, content, done, okText = "Hotovo") {
    $("sheetTitle").textContent = title; $("sheetBody").replaceChildren(...content);
    $("sheetFoot").hidden = !done; $("sheetOk").textContent = okText; sheetDone = done;
    if (!$("sheet").open) $("sheet").showModal();
  }
  $("sheetForm").addEventListener("submit", (e) => { e.preventDefault(); $("sheet").close(); const f = sheetDone; if (f) run(async () => { await f(); render(); }); });

  /* ---------- počasí ---------- */
  async function loadWeather() {
    try { place = JSON.parse(localStorage.getItem("stickies:satnik:misto")); } catch { place = null; }
    place = place || { name: "Olomouc", lat: 49.59, lon: 17.25 };
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&daily=temperature_2m_max,precipitation_probability_max&forecast_days=8&timezone=auto`);
      const d = (await r.json()).daily;
      weather = Object.fromEntries(d.time.map((t, i) => [t, { temp: Math.round(d.temperature_2m_max[i]), rain: d.precipitation_probability_max[i] >= 50 }]));
    } catch { weather = {}; }
  }
  function changePlace() {
    const input = el("input", { "aria-label": "Město", value: place.name, autocomplete: "off" });
    openSheet("Počasí pro město", [input], async () => {
      const q = input.value.trim(); if (!q) return;
      const r = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=cs&name=" + encodeURIComponent(q));
      const g = (await r.json()).results?.[0];
      if (!g) { toast("Takové město jsem nenašla."); return; }
      localStorage.setItem("stickies:satnik:misto", JSON.stringify({ name: g.name, lat: g.latitude, lon: g.longitude }));
      ideas = null; await loadWeather();
    }, "Uložit");
    input.select();
  }
  const forecast = (day) => weather[day] ? `${weather[day].temp} °C${weather[day].rain ? ", déšť" : ""}` : "";

  /* ---------- zápis do plánu ---------- */
  async function setPlan(day, ids, worn = false) {
    await rest("wardrobe_plan?on_conflict=user_id,day", { method: "POST", body: { user_id: uid(), day, item_ids: ids, worn }, headers: { Prefer: "resolution=merge-duplicates" } });
    plan = plan.filter((p) => p.day !== day).concat({ day, item_ids: ids, worn });
  }
  async function dropPlan(day) {
    await rest("wardrobe_plan?day=eq." + day, { method: "DELETE" });
    plan = plan.filter((p) => p.day !== day);
  }
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  const savedOutfit = (ids) => outfits.find((o) => sameSet(o.item_ids, ids));
  async function removeOutfit(o) {
    await rest("wardrobe_outfits?id=eq." + o.id, { method: "DELETE" });
    outfits = outfits.filter((x) => x.id !== o.id);
  }
  async function addOutfit(name, ids) {
    const [row] = await rest("wardrobe_outfits", { method: "POST", body: { name, item_ids: ids }, headers: { Prefer: "return=representation" } });
    outfits.unshift(row); return row;
  }
  async function toggleSaved(ids) {
    const had = savedOutfit(ids);
    if (had) { await removeOutfit(had); toast("Odebráno z outfitů.", () => addOutfit(had.name, had.item_ids)); }
    else {
      const row = await addOutfit(byId(ids).slice(0, 2).map((i) => i.name).join(" + ").slice(0, 80), ids);
      toast("Uloženo mezi outfity.", () => removeOutfit(row));
    }
    render();
  }
  /* Změna dne s možností vrátit ji zpátky. */
  async function change(day, ids, worn, message) {
    const before = plan.find((p) => p.day === day);
    if (ids.length) await setPlan(day, ids, worn); else await dropPlan(day);
    if (message) toast(message, () => before ? setPlan(day, before.item_ids, before.worn) : dropPlan(day));
    render();
  }

  /* ---------- Dnes: jeden návrh, hlavní akce pod palcem ---------- */
  function think(day) {
    const w = weather[day] || {};
    return L.suggest(items, { temp: w.temp ?? null, rain: !!w.rain, occasion, day, plan, locked, count: 5 });
  }
  function heart(ids) {
    const on = !!savedOutfit(ids);
    return el("button", { type: "button", class: "sq" + (on ? " on" : ""), "aria-pressed": String(on), "aria-label": "Uložit mezi outfity", on: () => run(() => toggleSaved(ids)) }, icon("i-heart"));
  }
  function weatherLine(day) {
    return el("p", { class: "meta" }, el("b", {}, forecast(day) || "počasí nedostupné"), " · ", el("button", { type: "button", class: "link", on: changePlace }, place.name));
  }
  function onboarding() {
    const need = [["top", "Svršek"], ["bottom", "Spodek"], ["shoes", "Boty"]];
    const have = need.filter(([k]) => items.some((i) => i.category === k)).length;
    return [el("div", { class: "card onboard" },
      el("h2", {}, "Tři kusy a máš první outfit"),
      el("p", { class: "meta" }, `${have} ze 3 hotovo`),
      ...need.map(([k, t]) => {
        const done = items.some((i) => i.category === k);
        return el("button", { type: "button", class: "slot" + (done ? " done" : ""), on: () => openItem(null, k) },
          el("span", {}, done ? "✓" : "+"), t);
      }))];
  }
  function viewToday() {
    const day = addDays(0), planned = plan.find((p) => p.day === day), list = planned ? byId(planned.item_ids) : [];
    if (list.length) {
      return {
        body: [weatherLine(day), el("h2", {}, planned.worn ? "Dnes máš vybráno ✓" : "Na dnes máš připraveno"), flatlay(list)],
        actions: [btn("Změnit", () => run(async () => { ideas = null; await change(day, [], false, "Outfit na dnes zrušený."); }), "btn sec"),
          !planned.worn && btn("Beru si to", () => run(() => change(day, planned.item_ids, true, "Zapsáno na dnes.")), "btn grow"), heart(planned.item_ids)],
      };
    }
    if (!["top", "bottom", "dress"].some((c) => items.some((i) => i.category === c)) || items.length < 3) return { body: onboarding() };
    const occ = chips(el("div", { class: "chips scroll", role: "group", "aria-label": "Kam jdeš" }), OCC, (k) => occasion === k,
      (k) => { occasion = occasion === k ? "" : k; ideas = null; render(); });
    if (!ideas) { ideas = think(day); idea = 0; }
    const o = ideas.outfits[idea % (ideas.outfits.length || 1)];
    if (!o) return { body: [weatherLine(day), occ, el("div", { class: "empty" }, el("p", {}, ideas.missing))] };
    const ids = o.items.map((i) => i.id);
    return {
      body: [weatherLine(day), occ,
        flatlay(o.items, {
          isLocked: (id) => locked.includes(id),
          onPiece: (i) => { locked = locked.includes(i.id) ? locked.filter((x) => x !== i.id) : [...locked, i.id]; render(); },
        }),
        el("p", { class: "hint" }, locked.length ? "Zamčené kusy zůstanou. Zbytek vyměníš tlačítkem Jiný." : "Líbí se ti jeden kus? Klepni na něj a zůstane."),
        ideas.missing ? el("p", { class: "hint" }, ideas.missing) : null],
      actions: [
        el("button", { type: "button", class: "btn sec", on: () => { idea++; if (idea >= ideas.outfits.length || locked.length) { ideas = think(day); idea = 0; } render(); } }, icon("i-next"), "Jiný"),
        btn("Beru si to", () => run(async () => { locked = []; await change(day, ids, true, "Zapsáno na dnes."); }), "btn grow"),
        heart(ids)],
    };
  }

  /* ---------- Týden: řádek na den, klepnutím upravíš ---------- */
  function suggestDay(day, soon) {
    const w = weather[day] || {};
    const r = L.suggest(items, { temp: w.temp ?? null, rain: !!w.rain, occasion, day, plan: soon, count: 1 });
    return r.outfits.length ? r.outfits[0].items.map((i) => i.id) : null;
  }
  async function fillWeek() {
    const added = [];
    for (let n = 0; n < 7; n++) {
      const day = addDays(n); if (plan.some((p) => p.day === day)) continue;
      const ids = suggestDay(day, plan.filter((x) => x.day < day).map((x) => ({ ...x, worn: true }))); // naplánované dny se počítají do střídání
      if (ids) { await setPlan(day, ids); added.push(day); }
    }
    toast(added.length ? `Doplněno dní: ${added.length}.` : "Nebylo co doplnit.", added.length ? async () => { for (const d of added) await dropPlan(d); } : null);
    render();
  }
  function viewWeek() {
    const rows = [...Array(7).keys()].map((n) => {
      const day = addDays(n), p = plan.find((x) => x.day === day), list = p ? byId(p.item_ids) : [];
      const date = new Date(day + "T12:00");
      const name = n === 0 ? "Dnes" : n === 1 ? "Zítra" : date.toLocaleDateString("cs-CZ", { weekday: "long" });
      return el("button", { type: "button", class: "day", on: () => pickItems(name, list.map((i) => i.id), (ids) => change(day, ids, p?.worn, "Upraveno.")) },
        el("span", { class: "when" }, el("b", {}, name), el("small", {}, `${date.getDate()}. ${date.getMonth() + 1}.`), el("small", {}, weather[day] ? `${weather[day].temp} °C${weather[day].rain ? " ☂" : ""}` : "")),
        list.length ? el("span", { class: "strip" }, ...list.slice(0, 4).map(picture), list.length > 4 ? el("small", {}, "+" + (list.length - 4)) : null)
          : el("span", { class: "strip blank" }, "Vybrat"));
    });
    return { body: rows, actions: [btn("Sbalit", packing, "btn sec"), btn("Doplnit prázdné dny", () => run(fillWeek), "btn grow")] };
  }

  /* Seznam na sbalení z naplánovaných dnů. Zaškrtnutí drží tohle zařízení. */
  function packing() {
    let n = 3;
    const out = el("div", {}), pickDays = el("div", { class: "chips", role: "group", "aria-label": "Počet dní" });
    let done = [];
    try { done = JSON.parse(localStorage.getItem("stickies:satnik:baleni")) || []; } catch { /* nic */ }
    const paint = () => {
      chips(pickDays, [[2, "2 dny"], [3, "3 dny"], [5, "5 dní"], [7, "Týden"]], (k) => n === k, (k) => { n = k; paint(); });
      const from = addDays(0), to = addDays(n - 1);
      const list = byId([...new Set(plan.filter((p) => p.day >= from && p.day <= to).flatMap((p) => p.item_ids))]);
      out.replaceChildren(...(list.length ? list.map((i) => {
        const box = el("input", { type: "checkbox" }); box.checked = done.includes(i.id);
        box.addEventListener("change", () => {
          done = box.checked ? [...done, i.id] : done.filter((x) => x !== i.id);
          try { localStorage.setItem("stickies:satnik:baleni", JSON.stringify(done)); } catch { /* plné úložiště */ }
        });
        return el("label", { class: "pack" }, box, picture(i), el("span", {}, i.name));
      }) : [el("p", { class: "meta" }, "Na tyhle dny nemáš nic naplánovaného.")]));
    };
    paint();
    openSheet("Na sbalení", [pickDays, out], null);
  }

  /* ---------- Oblečení ---------- */
  const brands = () => [...new Set(items.map((i) => i.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "cs"));
  function viewItems() {
    const counts = L.wearCounts(plan);
    const used = CATS.filter(([k]) => items.some((i) => i.category === k));
    const known = brands();
    if (brandFilter && !known.includes(brandFilter)) brandFilter = "";
    const list = items.filter((i) => (!filter || i.category === filter) && (!brandFilter || i.brand === brandFilter));
    if (!items.length) return { body: onboarding() };
    const f = chips(el("div", { class: "chips scroll", role: "group", "aria-label": "Typ" }), [["", `Vše ${items.length}`], ...used], (k) => filter === k, (k) => { filter = k; render(); });
    const b = known.length ? chips(el("div", { class: "chips scroll", role: "group", "aria-label": "Značka" }), known.map((x) => [x, x]), (k) => brandFilter === k, (k) => { brandFilter = brandFilter === k ? "" : k; render(); }) : null;
    return { body: [f, b, el("div", { class: "grid" }, ...list.map((i) => tile(i, { note: i.status !== "ok" ? label(STATUS, i.status) : i.brand || "" }))),
      list.length ? null : el("p", { class: "hint" }, "V téhle kombinaci nic není."), filter || brandFilter ? null : stats(counts)] };
  }
  function stats(counts) {
    if (!counts.size) return null; // bez nošení není co počítat
    const worn = items.filter((i) => counts.get(i.id));
    const top = [...worn].sort((a, b) => counts.get(b.id) - counts.get(a.id)).slice(0, 3);
    const idle = items.filter((i) => !counts.get(i.id) && i.status === "ok");
    const perWear = worn.filter((i) => i.price > 0).map((i) => [i, Math.round(i.price / counts.get(i.id))]).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const line = (t, v) => el("p", { class: "meta" }, el("b", {}, t + ": "), v);
    return el("details", { class: "card" }, el("summary", {}, `Nosíš ${Math.round((worn.length / items.length) * 100)} % šatníku`),
      line("Nejčastěji", top.map((i) => `${i.name} (${counts.get(i.id)}×)`).join(", ")),
      idle.length ? line("Ještě nenošené", idle.slice(0, 8).map((i) => i.name).join(", ") + (idle.length > 8 ? ` a další (${idle.length - 8})` : "")) : null,
      perWear.length ? line("Nejdražší obléknutí", perWear.map(([i, c]) => `${i.name} ${c} Kč`).join(", ")) : null);
  }

  /* ---------- Outfity ---------- */
  function viewOutfits() {
    const add = () => pickItems("Nový outfit", [], async (ids) => { if (ids.length) await addOutfit(byId(ids).slice(0, 2).map((i) => i.name).join(" + ").slice(0, 80), ids); });
    if (!outfits.length) return { body: [el("div", { class: "empty" }, el("p", {}, "Outfit, který se ti povede, si ulož srdíčkem. Najdeš ho tady.")), items.length ? btn("Složit vlastní", add, "btn wide sec") : null] };
    return {
      body: [el("div", { class: "looks" }, ...outfits.map((o) => el("button", { type: "button", class: "lookcard", on: () => openOutfit(o) },
        el("span", { class: "mosaic" }, ...byId(o.item_ids).slice(0, 4).map(picture)), el("span", {}, o.name))))],
      actions: [btn("Složit vlastní", add, "btn grow sec")],
    };
  }
  function openOutfit(o) {
    const name = el("input", { "aria-label": "Název outfitu", value: o.name, maxlength: "80" });
    openSheet("Outfit", [flatlay(byId(o.item_ids), { onPiece: () => {} }), name,
      btn("Smazat outfit", () => run(async () => { $("sheet").close(); await removeOutfit(o); toast("Outfit smazaný.", () => addOutfit(o.name, o.item_ids)); render(); }), "btn danger")],
    async () => {
      const t = name.value.trim();
      if (t && t !== o.name) { await rest("wardrobe_outfits?id=eq." + o.id, { method: "PATCH", body: { name: t } }); o.name = t; }
      await change(addDays(0), o.item_ids, true, "Zapsáno na dnes."); tab = "today";
    }, "Vzít si dnes");
  }

  function render() {
    for (const b of $("tabs").querySelectorAll("[data-tab]")) b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false");
    const views = { today: viewToday, week: viewWeek, items: viewItems, outfits: viewOutfits };
    const v = views[tab]();
    $("title").textContent = { today: "Dnes", week: "Týden", items: "Oblečení", outfits: "Outfity" }[tab];
    $("view").replaceChildren(...v.body.filter(Boolean));
    const acts = (v.actions || []).filter(Boolean);
    $("actions").replaceChildren(...acts); $("actions").hidden = !acts.length;
    document.body.classList.toggle("has-dock", !!acts.length);
  }

  /* ---------- výběr kusů ---------- */
  function pickItems(title, start, done) {
    let sel = [...start];
    const host = el("div", {});
    const paint = () => host.replaceChildren(...CATS.map(([k, t]) => {
      const list = items.filter((i) => i.category === k);
      if (!list.length) return "";
      return el("div", {}, el("label", {}, t), el("div", { class: "grid" }, ...list.map((i) => tile(i, {
        pressed: sel.includes(i.id), note: i.status !== "ok" ? label(STATUS, i.status) : "",
        on: () => { sel = sel.includes(i.id) ? sel.filter((x) => x !== i.id) : [...sel, i.id]; paint(); },
      }))));
    }));
    paint();
    openSheet(title, items.length ? [host] : [el("p", { class: "meta" }, "Nejdřív přidej oblečení.")], () => done(sel));
  }

  /* ---------- formulář kusu ---------- */
  let form = null, source = null;
  /* Výběr typu nastaví i sezonu a příležitosti. U už uloženého kusu jen typ, ať nepřepíše tvoje volby. */
  function setKind(k) {
    const x = KINDS.find((y) => y[0] === k); if (!x) return;
    form.kind = k; form.category = x[2];
    if (!form.id) { form.occasions = [...x[3]]; form.warmth = x[4] || "all"; }
  }
  function paintForm() {
    chips($("fCat"), CATS, (k) => form.category === k, (k) => { if (form.category !== k) setKind(KINDS.find((x) => x[2] === k)[0]); paintForm(); });
    chips($("fKind"), KINDS.filter((x) => x[2] === form.category), (k) => form.kind === k, (k) => { setKind(k); paintForm(); });
    chips($("fWarm"), WARM, (k) => form.warmth === k, (k) => { form.warmth = k; paintForm(); });
    chips($("fOcc"), OCC, (k) => form.occasions.includes(k), (k) => { form.occasions = form.occasions.includes(k) ? form.occasions.filter((x) => x !== k) : [...form.occasions, k]; paintForm(); });
    chips($("fStatus"), STATUS, (k) => form.status === k, (k) => { form.status = k; paintForm(); });
  }
  let queue = [], total = 0;
  function showPhoto(url) {
    $("photoBtn").classList.toggle("has", !!url);
    $("photoBtn").replaceChildren(url ? el("img", { src: url, alt: "Fotka kusu" }) : el("span", {}, el("b", {}, "Vyfotit nebo vybrat"), el("small", {}, "Můžeš označit víc fotek najednou")));
  }
  function fill(item, preset) {
    form = item ? { ...item, occasions: [...item.occasions] } : { name: "", category: preset || "top", kind: null, brand: null, warmth: "all", occasions: [], status: "ok", color: "#888888", photo_path: null };
    if (!item) setKind(KINDS.find((x) => x[2] === form.category)[0]);
    source = null; photoBlob = null;
    $("itemTitle").textContent = item ? "Upravit kus" : total > 1 ? `Kus ${total - queue.length} z ${total}` : "Nový kus";
    $("fName").value = form.name; $("fBrand").value = form.brand || "";
    $("brands").replaceChildren(...brands().map((b) => el("option", { value: b }))); $("fColor").value = form.color; $("fPrice").value = form.price ?? ""; $("err").textContent = ""; $("save").disabled = false;
    $("save").textContent = queue.length ? "Uložit a další" : "Uložit";
    $("del").hidden = !item; $("statusLabel").hidden = !item; $("fStatus").hidden = !item; $("skip").hidden = !queue.length; $("cutRow").hidden = true;
    showPhoto(null); paintForm();
  }
  function openItem(item, preset) {
    queue = []; total = 0; $("cut").checked = false; $("more").open = false;
    fill(item, preset || (filter || "top"));
    if (item?.photo_path) photoUrl(item.photo_path).then((u) => { if (form.id === item.id && !source) showPhoto(u); }).catch(() => {});
    $("itemDlg").showModal();
  }
  /* Další fotka z dávky: typ a sezona zůstávají z předchozí, kusy se obvykle fotí po hromádkách. */
  function nextInQueue() {
    const keep = { category: form.category, kind: form.kind, warmth: form.warmth, occasions: [...form.occasions] };
    const file = queue.shift();
    fill(null, keep.category); Object.assign(form, keep); paintForm();
    source = file; onPhoto();
    $("itemForm").querySelector(".sbody").scrollTop = 0;
  }
  $("skip").addEventListener("click", nextInQueue);
  const colorName = (hex) => {
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn < 28) return mx < 70 ? "černá" : mn > 200 ? "bílá" : "šedá";
    const d = mx - mn, h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    if (h < 15 || h >= 345) return "červená";
    if (h < 45) return mx < 160 ? "hnědá" : d < 90 ? "béžová" : "oranžová";
    return h < 70 ? "žlutá" : h < 170 ? "zelená" : h < 255 ? (mx < 120 ? "tmavě modrá" : "modrá") : h < 295 ? "fialová" : "růžová";
  };

  /* Pozadí: od okrajů vybarví průhledností vše, co se podobá barvě rohů. Stačí na zeď nebo prostěradlo. */
  function cutBackground(ctx, w, h) {
    const img = ctx.getImageData(0, 0, w, h), d = img.data, seen = new Uint8Array(w * h), stack = [];
    const corners = [0, w - 1, (h - 1) * w, h * w - 1];
    const bg = [0, 1, 2].map((c) => corners.map((p) => d[p * 4 + c]).sort((a, b) => a - b)[1]);
    const push = (p) => {
      if (seen[p]) return;
      seen[p] = 1;
      if (Math.hypot(d[p * 4] - bg[0], d[p * 4 + 1] - bg[1], d[p * 4 + 2] - bg[2]) < 32) { d[p * 4 + 3] = 0; stack.push(p); }
    };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (stack.length) {
      const p = stack.pop(), x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < w * (h - 1)) push(p + w);
    }
    ctx.putImageData(img, 0, 0);
  }
  /* Barva kusu = medián neprůhledných bodů ze středu fotky. */
  function mainColor(ctx, w, h) {
    const d = ctx.getImageData(Math.floor(w * 0.3), Math.floor(h * 0.3), Math.ceil(w * 0.4), Math.ceil(h * 0.4)).data, ch = [[], [], []];
    for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 128) for (let c = 0; c < 3; c++) ch[c].push(d[i + c]);
    if (!ch[0].length) return null;
    return "#" + ch.map((a) => a.sort((x, y) => x - y)[a.length >> 1].toString(16).padStart(2, "0")).join("");
  }
  let photoBlob = null;
  async function processPhoto() {
    const url = URL.createObjectURL(source);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      if ($("cut").checked) cutBackground(ctx, cv.width, cv.height);
      let color = mainColor(ctx, cv.width, cv.height);
      $("err").textContent = "";
      if (!color) { // výřez smazal i samotnou věc: vrátit původní fotku
        ctx.drawImage(img, 0, 0, cv.width, cv.height); color = mainColor(ctx, cv.width, cv.height);
        $("cut").checked = false; $("err").textContent = "Věc splývá s pozadím, nechávám fotku celou. Foť na kontrastním podkladu.";
      }
      if (color) $("fColor").value = color;
      // Safari neumí zapsat WebP a vrátí PNG, to úložiště taky bere
      photoBlob = await new Promise((r) => cv.toBlob(r, "image/webp", 0.82));
      $("cutRow").hidden = false;
      showPhoto(cv.toDataURL("image/png"));
    } finally { URL.revokeObjectURL(url); }
  }
  $("photoBtn").addEventListener("click", () => $("file").click());
  const onPhoto = () => source && processPhoto().catch(() => { source = null; $("err").textContent = "Fotku se nepodařilo načíst."; });
  $("file").addEventListener("change", () => {
    const files = [...$("file").files]; $("file").value = "";
    if (!files.length) return;
    source = files[0];
    if (!form.id && files.length > 1) {
      queue = files.slice(1); total = files.length;
      $("itemTitle").textContent = `Kus 1 z ${total}`; $("save").textContent = "Uložit a další"; $("skip").hidden = false;
    }
    onPhoto();
  });
  $("cut").addEventListener("change", onPhoto);

  $("itemForm").addEventListener("submit", async (e) => {
    e.preventDefault(); $("err").textContent = "";
    const name = $("fName").value.trim() || `${typeName(form)} (${colorName($("fColor").value)})`;
    const brand = $("fBrand").value.trim().slice(0, 40) || null;
    $("save").disabled = true;
    try {
      const row = { name, kind: form.kind, brand, category: form.category, warmth: form.warmth, occasions: form.occasions, status: form.status, color: $("fColor").value, photo_path: form.photo_path, price: $("fPrice").value === "" ? null : Math.max(0, Number($("fPrice").value)) };
      const old = form.photo_path;
      if (source && photoBlob) {
        const ext = photoBlob.type.split("/")[1];
        row.photo_path = `${uid()}/${crypto.randomUUID()}.${ext}`;
        await StickiesCloud.storage("wardrobe/" + row.photo_path, { method: "POST", blob: photoBlob });
      }
      const [saved] = await rest("wardrobe_items" + (form.id ? "?id=eq." + form.id : ""), { method: form.id ? "PATCH" : "POST", body: row, headers: { Prefer: "return=representation" } });
      if (old && old !== saved.photo_path) StickiesCloud.storage("wardrobe/" + old, { method: "DELETE" }).catch(() => {});
      items = form.id ? items.map((i) => (i.id === saved.id ? saved : i)) : [saved, ...items];
      ideas = null; render();
      if (queue.length) nextInQueue(); else { $("itemDlg").close(); toast(total > 1 ? "Všechny kusy uložené." : "Uloženo."); }
      return;
    } catch (err) { $("err").textContent = "Nepovedlo se uložit: " + err.message; }
    $("save").disabled = false;
  });
  $("del").addEventListener("click", async () => {
    if (!confirm(`Smazat „${form.name}“?`)) return;
    try {
      await rest("wardrobe_items?id=eq." + form.id, { method: "DELETE" });
      if (form.photo_path) StickiesCloud.storage("wardrobe/" + form.photo_path, { method: "DELETE" }).catch(() => {});
      items = items.filter((i) => i.id !== form.id);
      locked = locked.filter((x) => x !== form.id); ideas = null;
      $("itemDlg").close(); render();
    } catch (err) { $("err").textContent = err.message; }
  });
  for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => b.closest("dialog").close());

  /* ---------- start ---------- */
  $("tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; filter = ""; brandFilter = ""; $("toast").hidden = true; render(); scrollTo(0, 0); } });
  $("add").addEventListener("click", () => openItem());
  if (!StickiesCloud.session()) { $("login").hidden = false; return; }
  (async () => {
    $("status").textContent = "načítám…";
    try {
      [items, outfits, plan] = await Promise.all([
        rest("wardrobe_items?select=*&order=created_at.desc"),
        rest("wardrobe_outfits?select=*&order=created_at.desc"),
        rest("wardrobe_plan?select=day,item_ids,worn&order=day.desc&limit=400"),
        loadWeather(),
      ]);
    } catch (e) {
      if (e.status === 401) { $("status").textContent = ""; $("login").hidden = false; } else fail(e);
      return;
    }
    $("status").textContent = ""; $("tabs").hidden = false;
    render();
  })();
})();
