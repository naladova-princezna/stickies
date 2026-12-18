/* Věrnostní karty: stránka ve Stickies. Přihlášení a REST volání řeší cloud.js (StickiesCloud),
   data jsou v tabulce public.loyalty_cards (RLS: každý vidí jen své karty). Bez síťových knihoven,
   čárové kódy kreslí vendor/jsbarcode.min.js a vendor/qrcode.js, takže vše běží i offline. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const API = "/rest/v1/loyalty_cards";
  const COLORS = ["#2563eb", "#0e7490", "#dc2626", "#b45309", "#7e22ce", "#be185d", "#3d6b59", "#475569"];
  const CK = "stickies:karty";
  let cards = [], editing = null, color = COLORS[0], wake = null, stream = null, scanTimer = null, lastFocus = null;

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
    for (const c of sorted()) {
      const logo = el("span", { class: "logo", "aria-hidden": "true" }, (c.name.trim()[0] || "?").toUpperCase());
      const strip = el("span", { class: "strip" }, logo, el("b", {}, c.name), el("em", {}, (c.favorite ? "★ " : "") + (/^\d{5,}$/.test(c.code) ? "•••• " + c.code.slice(-4) : "")));
      const b = el("button", { class: "card", type: "button", "data-id": c.id, style: "--c:" + c.color, "aria-label": c.name },
        strip, el("small", {}, fmtCode(c.code)));
      grid.append(b);
    }
    $("empty").hidden = cards.length > 0;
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
        s.style.width = "min(80vw, 50dvh)";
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
  async function openShow(id, from) {
    const c = cards.find((x) => x.id === id); if (!c) return;
    editing = c; lastFocus = from || null;
    $("passCard").style.setProperty("--c", c.color);
    $("showName").textContent = c.name; $("showLogo").textContent = (c.name.trim()[0] || "?").toUpperCase();
    $("showNum").textContent = fmtCode(c.code);
    $("showNote").textContent = c.note || "";
    paintCode(c);
    const reveal = () => { if (from) from.style.viewTransitionName = ""; $("passCard").style.viewTransitionName = "pass"; $("show").hidden = false; $("show").scrollTop = 0; };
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
  $("showClose").addEventListener("click", closeShow);
  $("showEdit").addEventListener("click", () => { const c = editing; closeShow(); openForm(c); });
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && !$("show").hidden) { try { wake = await navigator.wakeLock?.request("screen"); } catch { /* nic */ } }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("show").hidden) closeShow(); else if (!$("sheet").hidden) closeForm();
  });

  /* ---------- formulář ---------- */
  function swatches() {
    const sw = $("sw"); sw.replaceChildren();
    for (const c of COLORS) sw.append(el("button", { type: "button", "data-c": c, style: "background:" + c, "aria-label": "Barva " + c, "aria-pressed": String(c === color) }));
  }
  $("sw").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { color = b.dataset.c; swatches(); } });
  function openForm(c) {
    editing = c || null; stopScan();
    $("sheetTitle").textContent = c ? "Upravit kartu" : "Nová karta";
    $("fName").value = c ? c.name : ""; $("fCode").value = c ? c.code : "";
    $("fFormat").value = c ? c.format : "AUTO"; $("fNote").value = c && c.note ? c.note : "";
    color = c ? c.color : COLORS[cards.length % COLORS.length]; swatches();
    $("formErr").textContent = ""; $("btnDel").hidden = !c;
    $("sheet").hidden = false; $("fName").focus();
  }
  function closeForm() { stopScan(); $("sheet").hidden = true; editing = null; $("fab").focus(); }
  $("fab").addEventListener("click", () => openForm());
  $("btnCancel").addEventListener("click", closeForm);
  $("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) closeForm(); });
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault(); $("formErr").textContent = "";
    const row = { name: $("fName").value.trim(), code: $("fCode").value.trim(), format: $("fFormat").value, color, note: $("fNote").value.trim() || null };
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

  /* ---------- skenování kamerou (Chrome/Android, Safari 17+) ---------- */
  async function startScan() {
    if (!("BarcodeDetector" in window)) { $("formErr").textContent = "Tenhle prohlížeč skenovat neumí. Zadej číslo ručně."; return; }
    try {
      const det = new BarcodeDetector();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const v = $("vid"); v.srcObject = stream; await v.play(); $("scanBox").hidden = false;
      scanTimer = setInterval(async () => {
        try {
          const r = await det.detect(v);
          if (!r.length) return;
          $("fCode").value = r[0].rawValue;
          const m = { ean_13: "EAN13", ean_8: "EAN8", upc_a: "UPCA", code_128: "CODE128", code_39: "CODE39", itf: "ITF", qr_code: "QR" }[r[0].format];
          if (m) $("fFormat").value = m === "QR" ? "QR" : "AUTO";
          stopScan();
        } catch { /* další pokus */ }
      }, 350);
    } catch (err) { $("formErr").textContent = "Kamera není dostupná: " + err.message; }
  }
  function stopScan() {
    clearInterval(scanTimer); scanTimer = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; $("scanBox").hidden = true;
  }
  $("btnScan").addEventListener("click", startScan);
  $("scanStop").addEventListener("click", stopScan);

  /* ---------- start ---------- */
  addEventListener("online", () => { if (uid()) load(); });
  addEventListener("offline", () => setStatus("offline"));
  if (!StickiesCloud.session()) { showLogin(); return; }
  $("list").hidden = false; $("dock").hidden = false;
  const c = cacheLoad(); if (c) { cards = c; render(); }
  load();
})();
