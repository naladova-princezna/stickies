/* Šatník: databáze oblečení, návrhy outfitů a plán po dnech.
   Data: tabulky wardrobe_* a soukromý bucket "wardrobe" v Supabase (RLS: každý vidí jen své).
   Počasí: open-meteo.com (zdarma, bez klíče). Návrhy počítá satnik-logic.js v prohlížeči. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.SatnikLogic;
  const CATS = [["top", "Svršek"], ["bottom", "Spodek"], ["dress", "Šaty"], ["layer", "Vrstva"], ["outer", "Bunda, kabát"], ["shoes", "Boty"], ["accessory", "Doplněk"]];
  const WARM = [["all", "Celoročně"], ["warm", "Teplé dny"], ["cold", "Zima"]];
  const OCC = [["work", "Práce"], ["school", "Škola"], ["free", "Volno"], ["formal", "Společnost"], ["sport", "Sport"]];
  const STATUS = [["ok", "Ve skříni"], ["wash", "V prádle"], ["stored", "Uklizeno"]];
  const label = (list, k) => (list.find((x) => x[0] === k) || [k, k])[1];

  let items = [], outfits = [], plan = [], weather = {}, place = null;
  let tab = "today", occasion = "", filter = "", locked = [], ideas = null, idea = 0;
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
  function picture(item) {
    const box = el("span", { class: "pic" });
    const dot = el("i", { style: "background:" + item.color });
    box.append(dot);
    if (item.photo_path) photoUrl(item.photo_path).then((u) => box.replaceChildren(el("img", { src: u, alt: "" }))).catch(() => {});
    return box;
  }
  function piece(item, { on, pressed, note } = {}) {
    return el("button", {
      type: "button", class: "piece" + (item.status === "ok" ? "" : " off"), "aria-label": item.name,
      "aria-pressed": pressed == null ? null : String(pressed), on: on || (() => openItem(item)),
    }, picture(item), el("b", {}, item.name), el("small", {}, note || ""));
  }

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
  async function changePlace() {
    const q = prompt("Pro které město ukazovat počasí?", place.name);
    if (!q || !q.trim()) return;
    try {
      const r = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=cs&name=" + encodeURIComponent(q.trim()));
      const g = (await r.json()).results?.[0];
      if (!g) { alert("Takové město jsem nenašla."); return; }
      localStorage.setItem("stickies:satnik:misto", JSON.stringify({ name: g.name, lat: g.latitude, lon: g.longitude }));
      ideas = null; await loadWeather(); render();
    } catch { alert("Počasí se teď nepodařilo načíst."); }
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
  async function saveOutfit(ids) {
    const name = prompt("Jak se má outfit jmenovat?", byId(ids).slice(0, 2).map((i) => i.name).join(" + "));
    if (!name || !name.trim()) return;
    const [row] = await rest("wardrobe_outfits", { method: "POST", body: { name: name.trim().slice(0, 80), item_ids: ids }, headers: { Prefer: "return=representation" } });
    outfits.unshift(row); render();
  }

  /* ---------- Dnes: jeden návrh najednou ---------- */
  function think(day) {
    const w = weather[day] || {};
    return L.suggest(items, { temp: w.temp ?? null, rain: !!w.rain, occasion, day, plan, locked, count: 5 });
  }
  function viewToday() {
    const day = addDays(0), planned = plan.find((p) => p.day === day);
    const head = el("p", { class: "meta" }, (forecast(day) || "počasí nedostupné") + " · ", el("button", { type: "button", on: changePlace }, place.name));
    if (planned && byId(planned.item_ids).length) {
      return [head, el("div", { class: "look" },
        el("h2", {}, planned.worn ? "Dnes máš na sobě" : "Na dnes máš připraveno"),
        el("div", { class: "pieces" }, ...byId(planned.item_ids).map((i) => piece(i))),
        el("div", { class: "row" },
          !planned.worn && btn("Obléct", () => run(async () => { await setPlan(day, planned.item_ids, true); render(); })),
          btn("Změnit", () => run(async () => { await dropPlan(day); ideas = null; render(); }), "btn sec")))];
    }
    const occ = chips(el("div", { class: "chips", role: "group", "aria-label": "Příležitost" }), OCC, (k) => occasion === k,
      (k) => { occasion = occasion === k ? "" : k; ideas = null; render(); });
    if (!ideas) { ideas = think(day); idea = 0; }
    const o = ideas.outfits[idea % (ideas.outfits.length || 1)];
    if (!o) return [head, occ, el("div", { class: "empty" }, el("p", {}, items.length ? ideas.missing : "Šatník je prázdný. Začni třemi kusy: svršek, spodek a boty."), btn("Přidat kus", () => openItem()))];
    const ids = o.items.map((i) => i.id);
    return [head, occ, el("div", { class: "look", style: "margin-top:12px" },
      el("h2", {}, "Zkus tohle"),
      el("div", { class: "pieces" }, ...o.items.map((i) => piece(i, {
        pressed: locked.includes(i.id), note: locked.includes(i.id) ? "zůstává" : "",
        on: () => { locked = locked.includes(i.id) ? locked.filter((x) => x !== i.id) : [...locked, i.id]; render(); },
      }))),
      el("p", { class: "meta" }, "Klepni na kus, který chceš nechat, a dej Jiný." + (ideas.missing ? " " + ideas.missing : "")),
      el("div", { class: "row" },
        btn("Obléct", () => run(async () => { await setPlan(day, ids, true); locked = []; render(); })),
        btn("Jiný", () => { idea++; if (idea >= ideas.outfits.length || locked.length) { ideas = think(day); idea = 0; } render(); }, "btn sec"),
        btn("Uložit", () => run(() => saveOutfit(ids)), "btn sec")))];
  }

  /* ---------- Týden ---------- */
  function viewWeek() {
    const days = [...Array(7).keys()].map((n) => {
      const day = addDays(n), p = plan.find((x) => x.day === day), list = p ? byId(p.item_ids) : [];
      const name = n === 0 ? "Dnes" : n === 1 ? "Zítra" : new Date(day + "T12:00").toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "numeric" });
      return el("div", { class: "day" },
        el("header", {}, el("b", {}, name), el("span", {}, forecast(day))),
        list.length ? el("div", { class: "pieces" }, ...list.map((i) => piece(i))) : null,
        el("div", { class: "row" },
          btn(list.length ? "Upravit" : "Vybrat", () => pickItems(name, list.map((i) => i.id), (ids) => ids.length ? setPlan(day, ids, p?.worn) : dropPlan(day)), "btn sec"),
          !list.length && btn("Navrhnout", () => run(async () => {
            const w = weather[day] || {};
            const soon = plan.filter((x) => x.day < day).map((x) => ({ ...x, worn: true })); // už naplánované dny se taky počítají do střídání
            const r = L.suggest(items, { temp: w.temp ?? null, rain: !!w.rain, occasion, day, plan: soon, count: 1 });
            if (!r.outfits.length) { alert(r.missing); return; }
            await setPlan(day, r.outfits[0].items.map((i) => i.id)); render();
          }), "btn sec")));
    });
    return [...days, el("div", { class: "row" }, btn("Sbalit na cestu", packing, "btn sec"))];
  }

  /* Seznam na sbalení: všechny kusy z naplánovaných dnů ve zvoleném počtu dní od dneška. Zaškrtnutí drží tohle zařízení. */
  function packing() {
    const n = Math.floor(Number(prompt("Na kolik dní od dneška balíš? (1 až 14)", "3")));
    if (!(n >= 1)) return;
    const from = addDays(0), to = addDays(Math.min(n, 14) - 1);
    const list = byId([...new Set(plan.filter((p) => p.day >= from && p.day <= to).flatMap((p) => p.item_ids))]);
    let done = [];
    try { done = JSON.parse(localStorage.getItem("stickies:satnik:baleni")) || []; } catch { /* nic */ }
    $("pickTitle").textContent = "Na sbalení";
    $("pickBody").replaceChildren(...(list.length ? list.map((i) => {
      const box = el("input", { type: "checkbox" }); box.checked = done.includes(i.id);
      box.addEventListener("change", () => {
        done = box.checked ? [...done, i.id] : done.filter((x) => x !== i.id);
        try { localStorage.setItem("stickies:satnik:baleni", JSON.stringify(done)); } catch { /* plné úložiště */ }
      });
      return el("label", { class: "check" }, box, i.name);
    }) : [el("p", { class: "meta" }, "Na tyhle dny nemáš nic naplánovaného.")]));
    pickDone = () => {};
    $("pickDlg").showModal();
  }

  /* ---------- Oblečení ---------- */
  function viewItems() {
    const counts = L.wearCounts(plan);
    const list = items.filter((i) => !filter || i.category === filter);
    const f = chips(el("div", { class: "chips", role: "group", "aria-label": "Typ" }), CATS, (k) => filter === k, (k) => { filter = filter === k ? "" : k; render(); });
    if (!list.length) return [f, el("div", { class: "empty" }, el("p", {}, "Tady zatím nic není."), btn("Přidat kus", () => openItem()))];
    return [f, filter ? null : stats(counts), el("p", { class: "meta" }, `Kusů: ${list.length}`),
      el("div", { class: "pieces" }, ...list.map((i) => piece(i, { note: i.status !== "ok" ? label(STATUS, i.status) : counts.get(i.id) ? `nošeno ${counts.get(i.id)}×` : "" })))];
  }

  function stats(counts) {
    if (!counts.size) return null; // bez nošení není co počítat
    const worn = items.filter((i) => counts.get(i.id));
    const top = [...worn].sort((a, b) => counts.get(b.id) - counts.get(a.id)).slice(0, 3);
    const idle = items.filter((i) => !counts.get(i.id) && i.status === "ok");
    const perWear = worn.filter((i) => i.price > 0).map((i) => [i, Math.round(i.price / counts.get(i.id))]).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const line = (t, v) => el("p", { class: "meta" }, el("b", {}, t + ": "), v);
    return el("details", { class: "look" }, el("summary", {}, `Nošení: ${Math.round((worn.length / items.length) * 100)} % šatníku`),
      line("Nejčastěji", top.map((i) => `${i.name} (${counts.get(i.id)}×)`).join(", ")),
      idle.length ? line("Ještě nenošené", idle.slice(0, 8).map((i) => i.name).join(", ") + (idle.length > 8 ? ` a další (${idle.length - 8})` : "")) : null,
      perWear.length ? line("Nejdražší obléknutí", perWear.map(([i, c]) => `${i.name} ${c} Kč`).join(", ")) : null);
  }

  /* ---------- Outfity ---------- */
  function viewOutfits() {
    const add = btn("Složit vlastní", () => pickItems("Nový outfit", [], (ids) => ids.length ? saveOutfit(ids) : null), "btn sec");
    if (!outfits.length) return [el("div", { class: "empty" }, el("p", {}, "Uložené outfity se ukážou tady."), add)];
    return [el("div", { class: "row", style: "margin:0 0 12px" }, add), ...outfits.map((o) => el("div", { class: "look" },
      el("h2", {}, o.name),
      el("div", { class: "pieces" }, ...byId(o.item_ids).map((i) => piece(i))),
      el("div", { class: "row" },
        btn("Obléct dnes", () => run(async () => { await setPlan(addDays(0), o.item_ids, true); tab = "today"; render(); })),
        btn("Smazat", () => run(async () => {
          if (!confirm(`Smazat outfit „${o.name}“?`)) return;
          await rest("wardrobe_outfits?id=eq." + o.id, { method: "DELETE" });
          outfits = outfits.filter((x) => x.id !== o.id); render();
        }), "btn sec"))))];
  }

  function render() {
    for (const b of $("tabs").children) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    const views = { today: viewToday, week: viewWeek, items: viewItems, outfits: viewOutfits };
    $("view").replaceChildren(...views[tab]());
  }

  /* ---------- výběr kusů ---------- */
  let pickDone = null;
  function pickItems(title, start, done) {
    let sel = [...start];
    const paint = () => $("pickBody").replaceChildren(...CATS.map(([k, t]) => {
      const list = items.filter((i) => i.category === k);
      if (!list.length) return "";
      return el("div", {}, el("label", {}, t), el("div", { class: "pieces" }, ...list.map((i) => piece(i, {
        pressed: sel.includes(i.id),
        on: () => { sel = sel.includes(i.id) ? sel.filter((x) => x !== i.id) : [...sel, i.id]; paint(); },
      }))));
    }));
    $("pickTitle").textContent = title; paint();
    pickDone = () => done(sel);
    $("pickDlg").showModal();
  }
  $("pickOk").addEventListener("click", () => run(async () => { $("pickDlg").close(); await pickDone(); render(); }));

  /* ---------- formulář kusu ---------- */
  let form = null, source = null;
  function paintForm() {
    chips($("fCat"), CATS, (k) => form.category === k, (k) => { form.category = k; paintForm(); });
    chips($("fWarm"), WARM, (k) => form.warmth === k, (k) => { form.warmth = k; paintForm(); });
    chips($("fOcc"), OCC, (k) => form.occasions.includes(k), (k) => { form.occasions = form.occasions.includes(k) ? form.occasions.filter((x) => x !== k) : [...form.occasions, k]; paintForm(); });
    chips($("fStatus"), STATUS, (k) => form.status === k, (k) => { form.status = k; paintForm(); });
  }
  function showPhoto(url) {
    $("photoBtn").classList.toggle("has", !!url);
    $("photoBtn").replaceChildren(url ? el("img", { src: url, alt: "Fotka kusu" }) : el("span", {}, "Vyfotit nebo vybrat fotku"));
  }
  function openItem(item) {
    form = item ? { ...item, occasions: [...item.occasions] } : { name: "", category: filter || "top", warmth: "all", occasions: [], status: "ok", color: "#888888", photo_path: null };
    source = null;
    $("itemTitle").textContent = item ? "Upravit kus" : "Nový kus";
    $("fName").value = form.name; $("fPrice").value = form.price ?? ""; $("fColor").value = form.color; $("cut").checked = false; $("err").textContent = ""; $("save").disabled = false;
    $("del").hidden = !item; $("statusLabel").hidden = !item; $("fStatus").hidden = !item;
    showPhoto(null); paintForm();
    if (item?.photo_path) photoUrl(item.photo_path).then((u) => { if (form.id === item.id && !source) showPhoto(u); }).catch(() => {});
    $("itemDlg").showModal();
  }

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
      showPhoto(cv.toDataURL("image/png"));
    } finally { URL.revokeObjectURL(url); }
  }
  $("photoBtn").addEventListener("click", () => $("file").click());
  const onPhoto = () => source && processPhoto().catch(() => { source = null; $("err").textContent = "Fotku se nepodařilo načíst."; });
  $("file").addEventListener("change", () => { source = $("file").files[0] || null; $("file").value = ""; onPhoto(); });
  $("cut").addEventListener("change", onPhoto);

  $("itemForm").addEventListener("submit", async (e) => {
    e.preventDefault(); $("err").textContent = "";
    const name = $("fName").value.trim() || label(CATS, form.category);
    $("save").disabled = true;
    try {
      const row = { name, category: form.category, warmth: form.warmth, occasions: form.occasions, status: form.status, color: $("fColor").value, photo_path: form.photo_path, price: $("fPrice").value === "" ? null : Math.max(0, Number($("fPrice").value)) };
      const old = form.photo_path;
      if (source && photoBlob) {
        const ext = photoBlob.type.split("/")[1];
        row.photo_path = `${uid()}/${crypto.randomUUID()}.${ext}`;
        await StickiesCloud.storage("wardrobe/" + row.photo_path, { method: "POST", blob: photoBlob });
      }
      const [saved] = await rest("wardrobe_items" + (form.id ? "?id=eq." + form.id : ""), { method: form.id ? "PATCH" : "POST", body: row, headers: { Prefer: "return=representation" } });
      if (old && old !== saved.photo_path) StickiesCloud.storage("wardrobe/" + old, { method: "DELETE" }).catch(() => {});
      items = form.id ? items.map((i) => (i.id === saved.id ? saved : i)) : [saved, ...items];
      ideas = null; $("itemDlg").close(); render();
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
  $("tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { tab = b.dataset.tab; render(); } });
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
    $("status").textContent = ""; $("tabs").hidden = false; $("add").hidden = false;
    render();
  })();
})();
