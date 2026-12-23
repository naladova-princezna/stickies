/* Věrnostní karty: stránka ve Stickies. Přihlášení a REST volání řeší cloud.js (StickiesCloud),
   data jsou v tabulce public.loyalty_cards (RLS: každý vidí jen své karty). Bez síťových knihoven,
   čárové kódy kreslí vendor/jsbarcode.min.js a vendor/qrcode.js, takže vše běží i offline. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const API = "/rest/v1/loyalty_cards";
  const O = window.KartyObchody;
  const COLORS = ["#2563eb", "#0e7490", "#dc2626", "#b45309", "#7e22ce", "#be185d", "#3d6b59", "#475569"];
  const CK = "stickies:karty";
  let logo = null, cards = [], editing = null, color = COLORS[0], wake = null, stream = null, scanTimer = null, lastFocus = null;

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const looksQr = (c) => /^https?:\/\//i.test(c) || c.length > 48 || /[^\x20-\x7e]/.test(c);
  const guessFormat = (c) => /^\d{13}$/.test(c) ? "EAN13" : /^\d{8}$/.test(c) ? "EAN8" : /^\d{12}$/.test(c) ? "UPCA" : "CODE128";
  const fmtCode = (c) => /^\d{9,}$/.test(c) ? c.replace(/(\d{4})(?=\d)/g, "$1 ") : c;
  function eanOk(code) {
    const d = code.split("").map(Number), chk = d.pop();
    let s = 0; d.reverse().forEach((n, i) => { s += n * (i % 2 === 0 ? 3 : 1); });
    return (10 - (s % 10)) % 10 === chk;
  }
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (k === "class") e.className = v; else e.setAttribute(k, v); }
    for (const k of kids) e.append(k);
    return e;
  }
  function setLogo(node, c) {
    node.replaceChildren(); node.hidden = false;
    if (c && c.logo) { const im = document.createElement("img"); im.src = c.logo; im.alt = ""; node.append(im); node.classList.add("has-img"); }
    else { node.classList.remove("has-img"); node.hidden = true; return; }
    node.hidden = false;
  }
  /* logo: zmenšit, uložit jako PNG a z dominantní barvy odvodit barvu karty */
  function readLogo(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        try {
          let out = "";
          for (const max of [192, 128, 96]) {
            const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
            const cv = document.createElement("canvas");
            cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
            cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
            out = cv.toDataURL("image/png");
            if (out.length <= 150000) break;
          }
          const col = dominant(img);
          URL.revokeObjectURL(url); resolve({ data: out, color: col });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad")); };
      img.src = url;
    });
  }
  function dominant(img) {
    const s = 48, cv = document.createElement("canvas"); cv.width = cv.height = s;
    const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, s, s);
    const d = g.getImageData(0, 0, s, s).data, bins = new Map();
    let n = 0, mr = 0, mg = 0, mb = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      if (mn > 228) continue;                                  // skoro bílá = pozadí loga
      n++; mr += r; mg += gg; mb += b;
      const sat = mx ? (mx - mn) / mx : 0;
      if (sat < 0.28 || mx < 40) continue;                     // šedé a černé nezajímá
      const key = (r >> 5) << 6 | (gg >> 5) << 3 | (b >> 5), w = 1 + sat * 3;
      const e = bins.get(key) || { w: 0, r: 0, g: 0, b: 0 };
      e.w += w; e.r += r * w; e.g += gg * w; e.b += b * w; bins.set(key, e);
    }
    let r, g2, b2;
    if (bins.size) { const e = [...bins.values()].sort((a, c) => c.w - a.w)[0]; r = e.r / e.w; g2 = e.g / e.w; b2 = e.b / e.w; }
    else if (n) { r = mr / n; g2 = mg / n; b2 = mb / n; }
    else return null;
    for (let k = 0; k < 8 && (0.2126 * r + 0.7152 * g2 + 0.0722 * b2) / 255 > 0.5; k++) { r *= 0.88; g2 *= 0.88; b2 *= 0.88; }   // bílý text musí být čitelný
    const hx = (v) => Math.round(v).toString(16).padStart(2, "0");
    return "#" + hx(r) + hx(g2) + hx(b2);
  }
  const uid = () => { const s = StickiesCloud.session(); return s && s.user && s.user.id; };
  function cacheSave() { try { localStorage.setItem(CK, JSON.stringify({ u: uid(), cards })); } catch { /* plné úložiště */ } }
  function cacheLoad() { try { const c = JSON.parse(localStorage.getItem(CK)); return c && c.u === uid() ? c.cards : null; } catch { return null; } }
  const setStatus = (t) => { $("status").textContent = t || ""; };

  /* ---------- seznam ---------- */
  function sorted() {
    const q = $("q").value.trim().toLowerCase();
    return cards.filter((c) => !q || c.name.toLowerCase().includes(q))
      .sort((a, b) => (b.favorite - a.favorite) || (b.last_used_at || "").localeCompare(a.last_used_at || "") || a.name.localeCompare(b.name, "cs"));
  }
  function render() {
    const grid = $("grid"); grid.replaceChildren();
    const list = sorted();
    for (const [i, c] of list.entries()) {
      const logo = el("span", { class: "logo", "aria-hidden": "true" }); setLogo(logo, c);
      const strip = el("span", { class: "strip" }, logo, el("b", {}, c.name), el("em", {}, c.favorite ? "★" : ""));
      // První (oblíbená nebo naposledy použitá) je celá karta, ostatní jsou proužky v balíčku.
      const top = i === 0;
      const b = el("button", { class: top ? "card top" : "card", type: "button", "data-id": c.id, style: "--c:" + c.color, "aria-label": c.name }, strip);
      if (top) b.append(el("small", {}, "Klepni a ukaž u pokladny"));
      grid.append(b);
    }
    $("empty").hidden = cards.length > 0;
    $("here").hidden = !cards.length || !navigator.geolocation;
    $("dock").hidden = !uid() || !cards.length;
    $("goSearch").hidden = cards.length <= 5 && $("q").hidden;
  }
  async function load() {
    try {
      cards = await StickiesCloud.rest(API + "?select=*&order=created_at");
      cacheSave(); setStatus("");
    } catch (e) {
      if (e.status === 401) { showLogin(); return; }
      setStatus("offline");
    }
    render();
  }
  function showLogin() { $("login").hidden = false; $("list").hidden = true; $("dock").hidden = true; }
  $("q").addEventListener("input", render);
  $("goSearch").addEventListener("click", () => {
    const q = $("q"); q.hidden = !q.hidden;
    if (q.hidden) { q.value = ""; render(); } else q.focus();
  });
  $("grid").addEventListener("click", (e) => { const b = e.target.closest(".card"); if (b) openShow(b.dataset.id, b); });

  /* typ zobrazení: AUTO = čárový kód (počet číslic se pozná sám), QR, NONE = jen číslo */
  const kind = (c) => c.format === "QR" ? "QR" : c.format === "NONE" ? "NONE" : "BAR";
  function paintCode(c) {
    for (const b of document.querySelectorAll("#fmtSeg button")) b.setAttribute("aria-pressed", String(b.dataset.k === kind(c)));
    const bc = $("bc"); bc.replaceChildren();
    const fmt = c.format === "AUTO" ? guessFormat(c.code) : c.format;
    try {
      if (fmt === "QR") {
        const qr = qrcode(0, "M"); qr.addData(c.code); qr.make();
        bc.innerHTML = qr.createSvgTag({ scalable: true, margin: 2 });
        const s = bc.querySelector("svg"); s.setAttribute("role", "img"); s.setAttribute("aria-label", "QR kód karty " + c.name);
        s.style.width = "100%"; s.style.height = "100%";
      } else if (fmt !== "NONE") {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Čárový kód karty " + c.name);
        bc.append(svg);
        const base = { displayValue: false, margin: 10, width: 3, height: 140, background: "#ffffff" };
        const map = { EAN13: "EAN13", EAN8: "EAN8", UPCA: "UPC", CODE39: "CODE39", ITF: "ITF", CODE128: "CODE128" };
        try {
          if ((fmt === "EAN13" || fmt === "EAN8" || fmt === "UPCA") && !eanOk(c.code)) throw new Error("kontrolní číslice");
          JsBarcode(svg, c.code, { ...base, format: map[fmt] || "CODE128" });
        } catch {
          svg.replaceChildren(); JsBarcode(svg, c.code, { ...base, format: "CODE128" }); // záloha, kód zůstane čitelný
        }
        svg.style.width = "100%";
      }
    } catch { bc.textContent = ""; }
  }
  $("fmtSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || !editing) return;
    const c = editing; c.format = b.dataset.k === "QR" ? "QR" : b.dataset.k === "NONE" ? "NONE" : guessFormat(c.code);
    paintCode(c); cacheSave(); render();
    StickiesCloud.rest(API + "?id=eq." + encodeURIComponent(c.id), { method: "PATCH", body: { format: c.format } }).catch(() => {});
  });

  /* ---------- karta u pokladny ---------- */
  function paintFav(c) {
    $("showFav").textContent = c.favorite ? "★" : "☆";
    $("showFav").setAttribute("aria-pressed", String(Boolean(c.favorite)));
  }
  $("showFav").addEventListener("click", () => {
    const c = editing; if (!c) return;
    const set = (v) => { const x = cards.find((y) => y.id === c.id) || c; x.favorite = c.favorite = v; paintFav(c); cacheSave(); render(); };
    const was = Boolean(c.favorite); set(!was);
    StickiesCloud.rest(API + "?id=eq." + encodeURIComponent(c.id), { method: "PATCH", body: { favorite: !was } }).catch(() => set(was));
  });
  async function openShow(id, from) {
    const c = cards.find((x) => x.id === id); if (!c) return;
    editing = c; lastFocus = from || null;
    $("showTitle").textContent = c.name; paintFav(c);
    const shop = O.shopOf(c.name);
    paintLeafLink(c);
    $("linkMap").href = O.mapUrl(shop ? shop.name : c.name);
    $("passCard").style.setProperty("--c", c.color);
    $("showName").textContent = c.name; setLogo($("showLogo"), c);
    $("showNum").textContent = fmtCode(c.code); $("showNumF").textContent = fmtCode(c.code);
    $("showPlate").hidden = !c.logo; if (c.logo) $("showBig").src = c.logo;
    $("passCard").classList.remove("is-back");
    $("showNote").textContent = c.note || "";
    paintCode(c);
    const reveal = () => { if (from) from.style.viewTransitionName = ""; $("passCard").style.viewTransitionName = "pass"; $("show").hidden = false; $("show").scrollTop = 0; setTimeout(() => $("passCard").classList.add("is-back"), reduceMotion ? 0 : 120); };
    if (from && document.startViewTransition) { from.style.viewTransitionName = "pass"; document.startViewTransition(reveal); } else reveal();
    $("showClose").focus();
    try { wake = await navigator.wakeLock?.request("screen"); } catch { /* bez zámku displeje */ }
    const now = new Date().toISOString(); c.last_used_at = now; cacheSave(); render();
    StickiesCloud.rest(API + "?id=eq." + encodeURIComponent(id), { method: "PATCH", body: { last_used_at: now } }).catch(() => {});
  }
  function closeShow() {
    const b = lastFocus && document.querySelector(`[data-id="${lastFocus.dataset.id}"]`);
    try { wake && wake.release(); } catch { /* nic */ } wake = null;
    const hide = () => { $("passCard").style.viewTransitionName = ""; $("show").hidden = true; if (b) b.style.viewTransitionName = "pass"; };
    if (b && document.startViewTransition) {
      document.startViewTransition(hide).finished.finally(() => { b.style.viewTransitionName = ""; b.focus(); });
    } else { hide(); if (b) { b.style.viewTransitionName = ""; b.focus(); } }
  }
  /* tažení dolů zavře kartu, jako ve Walletu */
  (function () {
    let y0 = null;
    const sh = $("show");
    sh.addEventListener("touchstart", (e) => { y0 = sh.scrollTop === 0 ? e.touches[0].clientY : null; }, { passive: true });
    sh.addEventListener("touchend", (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 110) closeShow(); y0 = null; }, { passive: true });
  })();
  $("passCard").addEventListener("click", () => $("passCard").classList.toggle("is-back"));
  $("passCard").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("passCard").classList.toggle("is-back"); } });
  $("showClose").addEventListener("click", closeShow);
  $("showEdit").addEventListener("click", () => { const c = editing; closeShow(); openForm(c); });
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && !$("show").hidden) { try { wake = await navigator.wakeLock?.request("screen"); } catch { /* nic */ } }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("leafSheet").hidden) closeLink(); else if (!$("show").hidden) closeShow(); else if (!$("sheet").hidden) closeForm();
  });

  /* ---------- jsem v obchodě ---------- */
  const RADIUS = 250;
  const position = () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }));
  async function findHere() {
    const btn = $("hereBtn"), msg = $("hereMsg"), list = $("hereList");
    btn.disabled = true; list.replaceChildren(); msg.textContent = "Zjišťuju, kde jsi…";
    try {
      const p = (await position()).coords, lat = +p.latitude.toFixed(4), lon = +p.longitude.toFixed(4);
      msg.textContent = "Hledám obchody v okolí…";
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
      let data;
      try {
        const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: O.query(lat, lon, RADIUS) }), signal: ctl.signal });
        if (!res.ok) throw new Error("server");
        data = await res.json();
      } finally { clearTimeout(t); }
      const found = O.matchNearby(cards, data.elements, lat, lon);
      if (!found.length) { msg.textContent = `Do ${RADIUS} m jsem nenašel obchod, ke kterému máš kartu. Vyber ji ze seznamu.`; return; }
      msg.textContent = found.length === 1 ? `${found[0].place}, asi ${found[0].dist} m` : "Víc obchodů poblíž:";
      if (found.length === 1) openShow(found[0].card.id, null);
      else for (const f of found.slice(0, 4)) {
        const b = el("button", { type: "button", class: "btn sec" }, `${f.card.name} · ${f.dist} m`);
        b.addEventListener("click", () => openShow(f.card.id, null));
        list.append(b);
      }
    } catch (e) {
      msg.textContent = e && e.code === 1 ? "Poloha je zakázaná. Povol ji v nastavení prohlížeče."
        : e && (e.code === 2 || e.code === 3) ? "Polohu se nepodařilo zjistit." : "Mapa teď neodpovídá. Vyber kartu ze seznamu.";
    } finally { btn.disabled = false; }
  }
  $("hereBtn").addEventListener("click", findHere);

  /* ---------- výběr obchodu u nové karty ---------- */
  function paintShops(on) {
    const box = $("shops"); box.replaceChildren(); box.hidden = !on;
    if (!on) return;
    const have = new Set(cards.map((c) => O.shopOf(c.name)).filter(Boolean));
    const q = O.norm($("fName").value);
    for (const s of O.SHOPS.filter((x) => !have.has(x) && (!q || x.keys.some((k) => k.includes(q))))) {
      const b = el("button", { type: "button", style: "--c:" + s.color }, s.name);
      b.addEventListener("click", () => { $("fName").value = s.name; color = s.color; swatches(); $("fCode").focus(); });
      box.append(b);
    }
  }

  /* ---------- formulář ---------- */
  $("fName").addEventListener("input", () => { if (!editing) paintShops(true); });
  function swatches() {
    const sw = $("sw"); sw.replaceChildren();
    for (const c of COLORS) sw.append(el("button", { type: "button", "data-c": c, style: "background:" + c, "aria-label": "Barva " + c, "aria-pressed": String(c === color) }));
  }
  $("sw").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { color = b.dataset.c; swatches(); } });
  function openForm(c) {
    editing = c || null; stopScan();
    $("sheetTitle").textContent = c ? "Upravit kartu" : "Nová karta";
    $("fName").value = c ? c.name : ""; $("fCode").value = c ? c.code : "";
    logo = c && c.logo ? c.logo : null; paintLogoPrev(); $("fFormat").value = c ? c.format : "AUTO"; $("fNote").value = c && c.note ? c.note : "";
    color = c ? c.color : COLORS[cards.length % COLORS.length]; swatches();
    $("more").open = false;
    paintShops(!c);
    $("formErr").textContent = ""; $("btnDel").hidden = !c;
    $("sheet").hidden = false; if (c) $("sheetTitle").setAttribute("tabindex", "-1"), $("sheetTitle").focus(); else $("sheetTitle").setAttribute("tabindex", "-1"), $("sheetTitle").focus();
  }
  function paintLogoPrev() {
    const p = $("logoPrev"); p.replaceChildren();
    if (logo) { const im = document.createElement("img"); im.src = logo; im.alt = ""; p.append(im); p.classList.add("has-img"); } else p.classList.remove("has-img");
    $("btnLogoX").hidden = !logo; $("btnLogo").textContent = logo ? "Změnit logo" : "Nahrát logo";
  }
  $("btnLogo").addEventListener("click", () => $("fLogo").click());
  $("btnLogoX").addEventListener("click", () => { logo = null; paintLogoPrev(); });
  $("fLogo").addEventListener("change", async () => {
    const f = $("fLogo").files[0]; $("fLogo").value = ""; if (!f) return;
    try { const r = await readLogo(f); logo = r.data; if (r.color) { color = r.color; swatches(); } paintLogoPrev(); $("formErr").textContent = ""; }
    catch { $("formErr").textContent = "Obrázek se nepodařilo načíst."; }
  });
  function closeForm() { stopScan(); $("sheet").hidden = true; editing = null; $("fab").focus(); }
  $("fab").addEventListener("click", () => openForm());
  $("emptyAdd").addEventListener("click", () => openForm());
  $("btnCancel").addEventListener("click", closeForm);
  $("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) closeForm(); });
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault(); $("formErr").textContent = "";
    const row = { name: $("fName").value.trim(), code: $("fCode").value.trim(), format: $("fFormat").value, logo, color, note: $("fNote").value.trim() || null };
    if (!row.name || !row.code) { $("formErr").textContent = "Vyplň název i číslo karty."; return; }
    if (row.format === "AUTO") row.format = looksQr(row.code) ? "QR" : guessFormat(row.code);
    $("btnSave").disabled = true;
    try {
      if (editing) await StickiesCloud.rest(API + "?id=eq." + encodeURIComponent(editing.id), { method: "PATCH", body: row });
      else await StickiesCloud.rest(API, { method: "POST", body: row });
      closeForm(); await load();
    } catch (err) { $("formErr").textContent = "Nepovedlo se uložit: " + err.message; }
    $("btnSave").disabled = false;
  });
  $("btnDel").addEventListener("click", async () => {
    if (!editing || !confirm(`Smazat kartu „${editing.name}“?`)) return;
    try { await StickiesCloud.rest(API + "?id=eq." + encodeURIComponent(editing.id), { method: "DELETE" }); closeForm(); await load(); }
    catch (err) { $("formErr").textContent = err.message; }
  });

  /* ---------- čtení kódu z kamery nebo z fotky (ZXing, funguje i na iPhonu a offline) ---------- */
  const reader = () => { const r = new ZXing.MultiFormatReader(); r.setHints(new Map([[ZXing.DecodeHintType.TRY_HARDER, true]])); return r; };
  const frame = document.createElement("canvas");
  function decode(source, w, h, turn) {
    const k = Math.min(1, 1400 / Math.max(w, h)), sw = Math.round(w * k), sh = Math.round(h * k);
    frame.width = turn ? sh : sw; frame.height = turn ? sw : sh;
    const g = frame.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, frame.width, frame.height);
    if (turn) { g.translate(sh, 0); g.rotate(Math.PI / 2); }
    g.drawImage(source, 0, 0, sw, sh);
    try {
      const res = reader().decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(frame))));
      return { text: res.getText(), format: ZXing.BarcodeFormat[res.getBarcodeFormat()] };
    } catch { return null; }
  }
  function useCode(r) {
    $("fCode").value = r.text;
    $("fFormat").value = r.format === "QR_CODE" ? "QR" : "AUTO";
    $("formErr").textContent = "";
  }
  async function startScan() {
    stopScan();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
      const v = $("vid"); v.srcObject = stream; await v.play(); $("scanBox").hidden = false; $("scanBox").scrollIntoView({ block: "nearest" });
      let turn = false;
      scanTimer = setInterval(() => {
        if (!v.videoWidth) return;
        const r = decode(v, v.videoWidth, v.videoHeight, (turn = !turn));
        if (r) { useCode(r); stopScan(); }
      }, 250);
    } catch { $("formErr").textContent = "Kamera není dostupná. Povol ji, nebo použij „Z fotky“."; }
  }
  function stopScan() {
    clearInterval(scanTimer); scanTimer = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; $("scanBox").hidden = true;
  }
  $("btnScan").addEventListener("click", startScan);
  $("scanStop").addEventListener("click", stopScan);
  $("btnPhoto").addEventListener("click", () => $("fPhoto").click());
  $("fPhoto").addEventListener("change", () => {
    const f = $("fPhoto").files[0]; $("fPhoto").value = ""; if (!f) return;
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      const r = decode(img, img.naturalWidth, img.naturalHeight, false) || decode(img, img.naturalWidth, img.naturalHeight, true);
      URL.revokeObjectURL(url);
      if (r) useCode(r); else $("formErr").textContent = "Na fotce jsem kód nenašel. Vyfoť ho zblízka a rovně.";
    };
    img.onerror = () => { URL.revokeObjectURL(url); $("formErr").textContent = "Obrázek se nepodařilo načíst."; };
    img.src = url;
  });

  /* ---------- poslat kartu jako obrázek (druhý si ji načte přes „Z fotky“) ---------- */
  async function cardImage(c) {
    const cv = document.createElement("canvas"); cv.width = 1000; cv.height = 700;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 1000, 700);
    g.fillStyle = c.color; g.fillRect(0, 0, 1000, 130);
    g.fillStyle = "#fff"; g.font = "700 52px system-ui, sans-serif"; g.textBaseline = "middle"; g.fillText(c.name, 50, 68, 900);
    const src = $("bc").querySelector("svg");
    if (src) {
      const svg = src.cloneNode(true), box = src.viewBox.baseVal, qr = c.format === "QR";
      const h = 420, w = qr ? h : Math.min(900, box && box.height ? h * box.width / box.height : 900);
      svg.removeAttribute("style"); svg.setAttribute("width", w); svg.setAttribute("height", h);
      svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      await img.decode();
      g.drawImage(img, (1000 - w) / 2, 165, w, h);
    }
    g.fillStyle = "#111"; g.textAlign = "center"; g.font = "600 44px ui-monospace, monospace";
    g.fillText(fmtCode(c.code), 500, src ? 645 : 400, 940);
    return new Promise((ok) => cv.toBlob(ok, "image/png"));
  }
  $("btnShare").addEventListener("click", async () => {
    const c = editing; if (!c) return;
    try {
      const file = new File([await cardImage(c)], "karta.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: c.name });
      else {
        const a = el("a", { href: URL.createObjectURL(file), download: "karta.png" });
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      }
    } catch (e) { if (e.name !== "AbortError") $("showNote").textContent = "Obrázek se nepodařilo poslat."; }
  });

  /* ---------- letáky (vlastní odkazy v tabulce public.leaflet_links, klíč = obchod) ---------- */
  const LINKS = "/rest/v1/leaflet_links", LK = "stickies:letaky";
  let links = {}, off = new Set(), linkShop = null, linkFrom = null;
  function linksSave() { try { localStorage.setItem(LK, JSON.stringify({ u: uid(), links, off: [...off] })); } catch { /* plné úložiště */ } }
  function linksCache() { try { const c = JSON.parse(localStorage.getItem(LK)); return c && c.u === uid() ? c : {}; } catch { return {}; } }
  async function loadLinks() {
    try {
      const rows = await StickiesCloud.rest(LINKS + "?select=shop,url,hidden");
      links = Object.fromEntries(rows.filter((r) => r.url).map((r) => [r.shop, r.url]));
      off = new Set(rows.filter((r) => r.hidden).map((r) => r.shop)); linksSave();
      if (!$("leaflets").hidden) paintLeaflets();
      if (!$("show").hidden && editing) paintLeafLink(editing);
    } catch { /* offline: zůstane poslední uložená podoba */ }
  }
  const shopName = (c) => { const s = O.shopOf(c.name); return s ? s.name : c.name; };
  const leafHref = (name) => links[O.norm(name)] || O.leafletUrl(name);
  function paintLeafLink(c) {
    $("linkLeaf").href = leafHref(shopName(c));
    $("linkLeaf").hidden = off.has(O.norm(shopName(c)));
  }
  function paintLeaflets() {
    const mine = new Set(cards.map((c) => O.norm(shopName(c))));
    const all = new Map(O.SHOPS.filter((s) => s.leaflet || mine.has(O.norm(s.name)) || links[O.norm(s.name)]).map((s) => [O.norm(s.name), s]));
    for (const c of cards) { const n = shopName(c), k = O.norm(n); if (k && !all.has(k)) all.set(k, { name: n, color: c.color }); }
    const sorted = [...all].sort((a, b) => mine.has(b[0]) - mine.has(a[0]));
    const list = sorted.filter(([k]) => !off.has(k)), gone = sorted.filter(([k]) => off.has(k));
    $("leaflets").replaceChildren(...list.map(([k, s]) => {
      const edit = el("button", { type: "button", "aria-label": "Upravit odkaz na leták " + s.name }, "✎");
      edit.addEventListener("click", () => openLink(s.name, edit));
      const note = [mine.has(k) ? "Máš kartu" : "", links[k] ? "vlastní odkaz" : ""].filter(Boolean).join(" · ");
      return el("div", { class: "leaf", style: "--c:" + s.color },
        el("a", { href: leafHref(s.name), target: "_blank", rel: "noopener" }, el("b", {}, s.name), el("small", {}, note)), edit);
    }));
    if (!gone.length) return;
    const box = el("details", { class: "leafgone" }, el("summary", {}, `Odebrané (${gone.length})`));
    for (const [, s] of gone) {
      const back = el("button", { type: "button", class: "btn sec", "aria-label": "Vrátit leták " + s.name }, "Vrátit " + s.name);
      back.addEventListener("click", () => { linkShop = s.name; linkFrom = null; saveLink(links[O.norm(s.name)] || "", false); });
      box.append(back);
    }
    $("leaflets").append(box);
  }
  function openLink(name, from) {
    linkShop = name; linkFrom = from;
    $("leafTitle").textContent = "Leták " + name;
    $("fLink").value = links[O.norm(name)] || "";
    $("leafErr").textContent = ""; $("leafReset").hidden = !links[O.norm(name)];
    $("leafHide").textContent = off.has(O.norm(name)) ? "Vrátit do Letáků" : "Odebrat z Letáků";
    $("leafSheet").hidden = false; $("fLink").focus();
  }
  function closeLink() { $("leafSheet").hidden = true; if (linkFrom && linkFrom.isConnected) linkFrom.focus(); }
  async function saveLink(url, hide = off.has(O.norm(linkShop))) {
    const k = O.norm(linkShop);
    $("leafErr").textContent = ""; $("leafSave").disabled = $("leafReset").disabled = $("leafHide").disabled = true;
    try {
      if (url || hide) await StickiesCloud.rest(LINKS + "?on_conflict=user_id,shop", { method: "POST", body: { shop: k, url: url || null, hidden: hide }, headers: { Prefer: "resolution=merge-duplicates" } });
      else await StickiesCloud.rest(LINKS + "?shop=eq." + encodeURIComponent(k), { method: "DELETE" });
      if (url) links[k] = url; else delete links[k];
      if (hide) off.add(k); else off.delete(k);
      linksSave();
      if (!$("leaflets").hidden) { paintLeaflets(); linkFrom = $("leaflets").querySelector(`[aria-label="${CSS.escape("Upravit odkaz na leták " + linkShop)}"]`); }
      if (!$("show").hidden && editing) paintLeafLink(editing);
      closeLink();
    } catch (e) {
      $("leafErr").textContent = "Nepovedlo se uložit: " + e.message;
      if ($("leafSheet").hidden) setStatus("Nepovedlo se uložit");
    }
    $("leafSave").disabled = $("leafReset").disabled = $("leafHide").disabled = false;
  }
  $("leafForm").addEventListener("submit", (e) => {
    e.preventDefault();
    let url = $("fLink").value.trim();
    if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = "https://" + url;
    if (url && (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) || url.length > 1000)) { $("leafErr").textContent = "Tohle nevypadá jako webová adresa."; return; }
    saveLink(url);
  });
  $("leafReset").addEventListener("click", () => saveLink(""));
  $("leafHide").addEventListener("click", () => saveLink(links[O.norm(linkShop)] || "", !off.has(O.norm(linkShop))));
  $("leafCancel").addEventListener("click", closeLink);
  $("leafSheet").addEventListener("click", (e) => { if (e.target === $("leafSheet")) closeLink(); });
  $("linkEdit").addEventListener("click", () => { if (editing) openLink(shopName(editing), $("linkEdit")); });
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const leaf = b.dataset.t === "leaf";
    for (const x of $("tabs").children) x.setAttribute("aria-pressed", String(x === b));
    $("leaflets").hidden = !leaf; $("cardsView").hidden = leaf;
    if (leaf) paintLeaflets();
  });

  /* ---------- start ---------- */
  addEventListener("online", () => { if (uid()) { load(); loadLinks(); } });
  addEventListener("offline", () => setStatus("offline"));
  if (!StickiesCloud.session()) { showLogin(); return; }
  $("list").hidden = false;
  const c = cacheLoad(); if (c) { cards = c; render(); }
  const lc = linksCache(); links = lc.links || {}; off = new Set(lc.off || []); paintLeafLink({ name: "" });
  load(); loadLinks();
})();
