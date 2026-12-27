/* Učení: z materiálů myšlenková mapa „co umět“, kterou postupně odškrtáváš.
   Data: tabulka public.learn_maps (RLS: každý vidí jen své). Ukládá se jen strom, ne soubory. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.UcimLogic;
  const PROMPT = "V příloze je studijní materiál. Udělej z něj osnovu toho, co musím umět ke zkoušce. Napiš jen osnovu, bez úvodu a závěru: kapitoly jako nadpisy „## název“, pod nimi témata jako odrážky „- “, podrobnosti jako odsazené odrážky (dvě mezery). Každá nejnižší odrážka je jedna konkrétní věc, kterou jde odškrtnout (např. „umím definovat…“, „umím dokázat…“, „umím sestrojit…“), nejvýš 12 slov. Nic nevynechej a nic si nevymýšlej.";

  let maps = [], cur = null, view = "map";
  const closed = new WeakSet();
  try { view = localStorage.getItem("stickies:ucim:view") || (matchMedia("(max-width:700px)").matches ? "list" : "map"); } catch { /* bez úložiště */ }

  const rest = (path, opts) => StickiesCloud.rest("/rest/v1/learn_maps" + path, opts);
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
  const fail = (e) => { $("status").textContent = e.status === 0 ? "offline, neuloženo" : "chyba: " + e.message; };
  const pct = (c) => (c.all ? Math.round((c.done / c.all) * 100) : 0);
  const bar = (c) => el("span", { class: "bar", role: "img", "aria-label": `Umíš ${c.done} z ${c.all}` }, el("i", { style: `width:${pct(c)}%` }));

  /* ---------- ukládání: po 800 ms, a hned při odchodu ze stránky ---------- */
  const dirty = new Set();
  let timer = 0, saving = Promise.resolve();
  function save(map) { dirty.add(map); $("status").textContent = "ukládám…"; clearTimeout(timer); timer = setTimeout(flush, 800); }
  function flush() {
    clearTimeout(timer);
    saving = saving.then(async () => {
      for (const m of [...dirty]) {
        dirty.delete(m);
        try { await rest("?id=eq." + m.id, { method: "PATCH", body: { title: m.title, tree: m.tree, updated_at: new Date().toISOString() } }); }
        catch (e) { dirty.add(m); fail(e); return; }
      }
      $("status").textContent = "uloženo";
    });
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && dirty.size) flush(); });
  addEventListener("online", () => { if (dirty.size) flush(); });
  addEventListener("beforeunload", (e) => { if (dirty.size) e.preventDefault(); });

  /* ---------- hláška se Zpět, dialog ---------- */
  let toastTimer = 0, undoFn = null;
  function toast(text, undo) {
    clearTimeout(toastTimer); undoFn = undo || null;
    $("toast").firstElementChild.textContent = text; $("toast").lastElementChild.hidden = !undo; $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 7000);
  }
  $("toast").lastElementChild.addEventListener("click", async () => { $("toast").hidden = true; try { if (undoFn) await undoFn(); render(); } catch (e) { fail(e); } });
  let dlgDone = null;
  function dialog(title, content, okText, done) {
    $("dlgTitle").textContent = title; $("dlgBody").replaceChildren(...content); $("dlgOk").textContent = okText; $("dlgErr").textContent = ""; dlgDone = done; $("dlg").showModal();
  }
  $("dlgClose").addEventListener("click", () => $("dlg").close());
  $("dlgForm").addEventListener("submit", async (e) => {
    e.preventDefault(); $("dlgOk").disabled = true; $("dlgErr").textContent = "";
    try { await dlgDone(); $("dlg").close(); render(); } catch (err) { $("dlgErr").textContent = err.message; }
    $("dlgOk").disabled = false;
  });

  /* ---------- nová mapa a přidání materiálu ---------- */
  async function create(title, tree) {
    const rows = await rest("", { method: "POST", body: { title: title.slice(0, 120) || "Předmět", tree }, headers: { Prefer: "return=representation" } });
    maps.unshift(rows[0]); open(rows[0].id);
  }
  /* Nové kapitoly se přidají k mapě; kapitola se stejným názvem se doplní, odškrtnuté zůstane. */
  function merge(into, add) {
    for (const n of add) {
      const same = into.find((x) => x.t.toLowerCase() === n.t.toLowerCase());
      if (!same) into.push(n); else if (n.c.length) merge(same.c, n.c);
    }
  }
  let target = null;
  function pick(map) { target = map; $("file").value = ""; $("file").click(); }
  $("file").addEventListener("change", async () => {
    const files = [...$("file").files]; if (!files.length) return;
    const tree = [], bad = [];
    let name = "";
    for (const f of files) {
      $("status").textContent = "čtu " + f.name + "…";
      try {
        const part = await UcimRead(f);
        if (!part.length) throw new Error("Nenašla jsem v něm kapitoly. Zkus „Přes Claude“.");
        const base = f.name.replace(/\.[^.]+$/, "").slice(0, 160);
        name = name || base;
        merge(tree, files.length > 1 ? [{ t: base, c: part }] : part);
      } catch (e) { bad.push(f.name + ": " + e.message); }
    }
    $("status").textContent = "";
    try {
      if (tree.length) {
        if (target) { merge(target.tree, tree); save(target); render(); toast("Materiál přidán."); }
        else await create(name, tree);
      }
    } catch (e) { fail(e); }
    if (bad.length) dialog("Tohle nešlo přečíst", bad.map((t) => el("p", {}, t)), "Rozumím", async () => {});
  });

  function viaClaude(map) {
    const out = el("textarea", { rows: "9", id: "paste", placeholder: "## Kapitola\n- téma\n  - co mám umět", "aria-label": "Osnova od Claude" });
    const name = el("input", { id: "newName", maxlength: "120", placeholder: "např. Teorie grafů", value: map ? map.title : "" });
    const copy = btn("Zkopírovat zadání", async () => {
      try { await navigator.clipboard.writeText(PROMPT); copy.textContent = "Zkopírováno ✓"; }
      catch { out.value = PROMPT; out.select(); copy.textContent = "Zkopíruj text z pole"; }
    });
    dialog("Přes Claude", [
      el("ol", {}, el("li", {}, "Zkopíruj zadání."), el("li", {}, "V Claude ho vlož do chatu a přilož materiál (PDF, fotky, skripta)."), el("li", {}, "Odpověď zkopíruj sem.")),
      el("div", { class: "row" }, copy, el("a", { class: "btn", href: "https://claude.ai/new", target: "_blank", rel: "noopener" }, "Otevřít Claude")),
      map ? null : el("label", { for: "newName" }, "Předmět"), map ? null : name,
      el("label", { for: "paste" }, "Osnova od Claude"), out,
    ].filter(Boolean), map ? "Přidat do mapy" : "Vytvořit mapu", async () => {
      const tree = L.fromText(out.value);
      if (!tree.length || out.value.startsWith(PROMPT.slice(0, 30))) throw new Error("V textu nevidím osnovu.");
      if (map) { merge(map.tree, tree); save(map); } else await create(name.value.trim() || tree[0].t, tree);
    });
  }

  function editText(map) {
    const name = el("input", { id: "eName", maxlength: "120", value: map.title });
    const area = el("textarea", { rows: "14", id: "eText" }); area.value = L.toText(map.tree);
    const del = btn("Smazat mapu", async () => {
      try {
        dirty.delete(map); await saving; await rest("?id=eq." + map.id, { method: "DELETE" });
        maps = maps.filter((m) => m !== map); $("dlg").close(); location.hash = ""; render();
        toast("Mapa smazána.", async () => {
          const rows = await rest("", { method: "POST", body: { id: map.id, title: map.title, tree: map.tree }, headers: { Prefer: "return=representation" } });
          maps.unshift(rows[0]); open(map.id);
        });
      } catch (e) { $("dlgErr").textContent = e.message; }
    }, "btn danger");
    dialog("Upravit", [el("label", { for: "eName" }, "Název"), name, el("label", { for: "eText" }, "Osnova (odsazení = úroveň)"), area, del], "Uložit", async () => {
      const tree = L.keepDone(map.tree, L.fromText(area.value));
      if (!tree.length && area.value.trim()) throw new Error("Každý řádek začni pomlčkou.");
      map.title = name.value.trim() || map.title; map.tree = tree; save(map);
    });
  }

  /* ---------- odškrtávání ---------- */
  function toggle(node) {
    const before = L.leaves(node).map((x) => [x, x.d]);
    const c = L.count([node]), val = c.done !== c.all;
    L.mark(node, val); save(cur); render();
    if (before.length > 1) toast(val ? `Odškrtnuto ${before.length} položek.` : "Odškrtnutí zrušeno.", () => { before.forEach(([x, d]) => { if (d) x.d = true; else delete x.d; }); save(cur); });
  }
  function check(node, key) {
    const c = L.count([node]), state = c.done === c.all ? "true" : c.done ? "mixed" : "false";
    return el("button", { type: "button", class: "check", role: "checkbox", "aria-checked": state, "aria-label": "Umím: " + node.t, "data-k": key, on: () => toggle(node) });
  }
  function branch(node, key, depth) {
    const kids = node.c || [], c = L.count([node]);
    // v mapě i seznamu jsou hlubší a hotové větve sbalené, dokud je neotevřeš
    if (!node._seen) { Object.defineProperty(node, "_seen", { value: true, writable: true }); if (kids.length && (depth >= 1 || c.done === c.all)) closed.add(node); }
    const shut = closed.has(node);
    return el("li", { class: c.done === c.all ? "done" : "" },
      el("div", { class: "node d" + Math.min(depth, 2) },
        check(node, key),
        kids.length
          ? el("button", { type: "button", class: "name", "aria-expanded": String(!shut), "data-k": key + "o", on: () => { if (shut) closed.delete(node); else closed.add(node); render(); } },
              el("span", {}, node.t), el("small", {}, `${c.done}/${c.all} ${shut ? "▸" : "▾"}`))
          : el("button", { type: "button", class: "name", tabindex: "-1", on: () => toggle(node) }, el("span", {}, node.t))),
      kids.length && !shut ? el("ul", {}, ...kids.map((k, i) => branch(k, key + "." + i, depth + 1))) : null);
  }

  /* ---------- obrazovky ---------- */
  function renderHome() {
    $("title").textContent = "Učení"; $("back").textContent = "‹ Aplikace"; document.body.classList.remove("wide");
    return [
      el("div", { class: "row" }, btn("Nahrát materiál", () => pick(null), "btn primary"), btn("Přes Claude", () => viaClaude(null))),
      el("p", { class: "hint" }, "Nahrát: appka sama vytáhne kapitoly, definice a věty z PDF, DOCX, PPTX nebo textu. Přes Claude: chytřejší osnova „co umět“, i ze skenů a fotek."),
      ...maps.map((m) => {
        const c = L.count(m.tree);
        return el("a", { class: "card", href: "#" + m.id }, el("strong", {}, m.title), el("small", {}, `${c.done} z ${c.all} · ${pct(c)} %`), bar(c));
      }),
    ];
  }
  function nextUp(map) {
    const find = (nodes, path) => {
      for (const n of nodes) {
        if (L.count([n]).done === L.count([n]).all) continue;
        return n.c.length ? find(n.c, path.concat(n.t)) : { node: n, path };
      }
      return null;
    };
    const next = find(map.tree, []);
    if (!next) return el("div", { class: "next" }, el("strong", {}, map.tree.length ? "Všechno umíš." : "Mapa je prázdná. Přidej materiál."));
    return el("div", { class: "next" },
      el("div", {}, el("small", {}, next.path.join(" › ") || "Na řadě"), el("strong", {}, next.node.t)),
      btn("Umím", () => toggle(next.node), "btn primary"));
  }
  function renderMap(map) {
    const c = L.count(map.tree);
    $("title").textContent = map.title; $("back").textContent = "‹ Učení"; document.body.classList.toggle("wide", view === "map");
    const seg = (val, text) => el("button", { type: "button", "aria-pressed": String(view === val), on: () => { view = val; try { localStorage.setItem("stickies:ucim:view", val); } catch { /* nic */ } render(); } }, text);
    return [
      el("p", { class: "meta" }, `${c.done} z ${c.all} umíš · ${pct(c)} %`), bar(c), nextUp(map),
      el("div", { class: "row tools" }, el("div", { class: "seg", role: "group", "aria-label": "Zobrazení" }, seg("map", "Mapa"), seg("list", "Seznam")),
        btn("+ Materiál", () => pick(map)), btn("+ Přes Claude", () => viaClaude(map)), btn("Upravit", () => editText(map))),
      el("div", { class: view === "map" ? "mind" : "list" },
        view === "map"
          ? el("ul", { class: "root" }, el("li", {}, el("div", { class: "node center" }, map.title), el("ul", {}, ...map.tree.map((n, i) => branch(n, "n" + i, 0)))))
          : el("ul", {}, ...map.tree.map((n, i) => branch(n, "n" + i, 0)))),
    ];
  }
  function render() {
    const focus = document.activeElement?.getAttribute?.("data-k"), scroll = document.querySelector(".mind")?.scrollLeft || 0;
    cur = maps.find((m) => m.id === location.hash.slice(1)) || null;
    $("view").replaceChildren(...(cur ? renderMap(cur) : renderHome()));
    const mind = document.querySelector(".mind"); if (mind) mind.scrollLeft = scroll;
    if (focus) document.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }
  function open(id) { if (location.hash === "#" + id) render(); else location.hash = id; }
  $("back").addEventListener("click", (e) => { if (cur) { e.preventDefault(); location.hash = ""; } });

  if (!StickiesCloud.session()) { $("login").hidden = false; return; }
  addEventListener("hashchange", () => { $("toast").hidden = true; render(); scrollTo(0, 0); });
  (async () => {
    $("status").textContent = "načítám…";
    try { maps = await rest("?select=*&order=created_at.desc"); }
    catch (e) { if (e.status === 401) { $("status").textContent = ""; $("login").hidden = false; } else fail(e); return; }
    $("status").textContent = ""; render();
  })();
})();
