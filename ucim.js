/* Učení: z materiálů myšlenková mapa „co umět“, kterou postupně odškrtáváš.
   Data: tabulka public.learn_maps (RLS: každý vidí jen své). Ukládá se jen strom, ne soubory. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.UcimLogic;
  const PROMPT = "V příloze je studijní materiál. Udělej z něj osnovu toho, co musím umět ke zkoušce. Napiš jen osnovu, bez úvodu a závěru: kapitoly jako nadpisy „## název“, pod nimi témata jako odrážky „- “, podrobnosti jako odsazené odrážky (dvě mezery). Každá nejnižší odrážka je jedna konkrétní věc, kterou jde odškrtnout (např. „umím definovat…“, „umím dokázat…“, „umím sestrojit…“), nejvýš 12 slov. Nic nevynechej a nic si nevymýšlej.";

  let maps = [], cur = null, view = "map";
  const closed = new WeakSet();
  try { view = localStorage.getItem("stickies:ucim:view2") || "map"; } catch { /* bez úložiště */ }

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
        maps = maps.filter((m) => m !== map); const kept = learned([map]); if (village) { village.bank += kept; saveVillage(); } $("dlg").close(); location.hash = ""; render();
        toast("Mapa smazána.", async () => {
          const rows = await rest("", { method: "POST", body: { id: map.id, title: map.title, tree: map.tree }, headers: { Prefer: "return=representation" } });
          maps.unshift(rows[0]); if (village) { village.bank -= kept; saveVillage(); } open(map.id);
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
  function toggle(node, from) {
    const before = L.leaves(node).map((x) => [x, x.d]);
    const c = L.count([node]), val = c.done !== c.all;
    const fullBefore = fullCount(cur.tree);
    const at = from && from.getBoundingClientRect();
    L.mark(node, val); save(cur); render();
    const got = L.count([node]).done - before.filter(([, d]) => d).length;
    if (village && got > 0 && before.length === 1) toast(`+1 kámen do vesničky (máš ${stones()}).`);
    if (val) burst(at && { getBoundingClientRect: () => at }, fullCount(cur.tree) > fullBefore);
    if (before.length > 1) toast(val ? `Odškrtnuto ${before.length} položek${village && got > 0 ? `, +${got} ${stoneWord(got)}` : ""}.` : "Odškrtnutí zrušeno.", () => { before.forEach(([x, d]) => { if (d) x.d = true; else delete x.d; }); save(cur); });
  }
  const fullCount = (nodes) => nodes.reduce((s, n) => s + (n.c.length ? fullCount(n.c) + (L.count([n]).done === L.count([n]).all ? 1 : 0) : 0), 0);
  function check(node, key) {
    const c = L.count([node]), state = c.done === c.all ? "true" : c.done ? "mixed" : "false";
    return el("button", { type: "button", class: "check", role: "checkbox", "aria-checked": state, "aria-label": "Umím: " + node.t, "data-k": key, on: (e) => toggle(node, e.currentTarget) });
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

  /* ---------- kytka: okvětní lístek = kapitola, vybarvuje se podle toho, co umíš ---------- */
  const HUES = [174, 262, 338, 28, 210, 130, 48, 300];
  const hue = (i) => HUES[i % HUES.length];
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, ...kids) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    e.append(...kids); return e;
  }
  function flower(tree, size) {
    const list = tree.slice(0, 12), n = Math.max(list.length, 1), c = L.count(tree);
    const petal = "M0 -9C13 -18 15 -40 0 -46C-15 -40 -13 -18 0 -9Z";
    const root = svg("svg", { viewBox: "-50 -50 100 100", width: size, height: size, class: "flower", "aria-hidden": "true" });
    list.forEach((node, i) => {
      const k = L.count([node]), share = k.all ? k.done / k.all : 0;
      const g = svg("g", { transform: `rotate(${(360 / Math.max(n, 5)) * i})`, style: `--h:${hue(i)}` });
      g.append(svg("path", { d: petal, class: "petal" }));
      if (share) g.append(svg("path", { d: petal, class: "petal full", transform: `translate(0 -9) scale(${0.35 + 0.65 * share}) translate(0 9)` }));
      root.append(g);
    });
    root.append(svg("circle", { r: "12", class: "core" + (c.all && c.done === c.all ? " bloom" : "") }));
    return root;
  }

  /* ---------- vesnička: 1 naučená věc = 1 kámen ---------- */
  const V = window.UcimVillage;
  let village = null, scene = null, chosen = null, thumbs = null, preview = "", previewKey = "";
  const price = (k) => (V.SHOP.find((x) => x[0] === k) || [0, 0, 0])[2];
  const learned = (list) => list.reduce((s, m) => s + L.count(m.tree).done, 0);
  const stones = () => learned(maps) + (village.bank || 0) - village.built.reduce((s, b) => s + price(b.k), 0);
  const stoneWord = (n) => (Math.abs(n) === 1 ? "kámen" : Math.abs(n) >= 2 && Math.abs(n) <= 4 ? "kameny" : "kamenů");
  let villageQueue = Promise.resolve();
  function saveVillage() {
    const data = JSON.parse(JSON.stringify(village));
    villageQueue = villageQueue.then(() => StickiesCloud.rest("/rest/v1/learn_village?on_conflict=user_id", { method: "POST", body: { user_id: StickiesCloud.session().user.id, data, updated_at: new Date().toISOString() }, headers: { Prefer: "resolution=merge-duplicates" } })).catch(fail);
  }
  async function loadVillage() {
    const rows = await StickiesCloud.rest("/rest/v1/learn_village?select=data");
    const d = (rows[0] && rows[0].data) || {};
    village = { built: Array.isArray(d.built) ? d.built : [], bank: d.bank || 0 };
  }
  function goal() {
    const have = stones(), next = V.SHOP.find((x) => x[2] > have);
    return have > 0 && !next ? "Můžeš postavit cokoliv." : next ? `Ještě ${next[2] - have} ${stoneWord(next[2] - have)} na: ${next[1]}` : "";
  }
  function villageCard() {
    if (!village) return null;
    const img = el("img", { alt: "", src: preview || "data:image/gif;base64,R0lGODlhAQABAAAAACw=" });
    const key = JSON.stringify(village.built);
    if (key !== previewKey) { previewKey = key; V.snapshot(village.built).then((u) => { preview = u; const i = document.querySelector(".vcard img"); if (i) i.src = u; }).catch(() => { previewKey = ""; }); }
    return el("a", { class: "vcard", href: "#vesnice" },
      el("span", { class: "vtext" }, el("strong", {}, "Moje vesnička"), el("span", { class: "pill" }, `◆ ${stones()} ${stoneWord(stones())}`), el("small", {}, goal())),
      img, el("span", { class: "go-round", "aria-hidden": "true" }, "→"));
  }
  /* Obrazovka vesničky se staví jednou, potom se jen aktualizuje, aby 3D neblikalo. */
  function renderVillage() {
    if (!village) return [el("p", { class: "empty" }, "Vesničku se nepodařilo načíst. Zkus stránku obnovit.")];
    const root = el("div", { class: "village" },
      el("div", { class: "sky" }, el("div", { class: "stage3d" }, el("p", {}, "Stavím ostrov…"))),
      el("div", { class: "vtop" },
        el("a", { class: "round", href: "#", "aria-label": "Zpět na Učení" }, "←"),
        el("span", { class: "glass", id: "vcount", role: "status" }),
        el("span", { class: "turns" }, el("button", { type: "button", class: "round", "aria-label": "Otočit doleva", on: () => scene?.turn(-1) }, "↺"), el("button", { type: "button", class: "round", "aria-label": "Otočit doprava", on: () => scene?.turn(1) }, "↻"))),
      el("div", { class: "shop" }, el("p", { id: "vhint", role: "status" }), el("div", { id: "vshop" }), el("div", { id: "vact", class: "row" })));
    const host = root.querySelector(".stage3d");
    queueMicrotask(async () => {
      updateVillage();
      try {
        thumbs = thumbs || (await V.thumbs()); updateVillage();
        const s = await V.mount(host, () => village.built, tapped);
        if (!host.isConnected) s.destroy(); else scene = s;
      } catch { host.replaceChildren(el("p", {}, "Tenhle prohlížeč neumí 3D zobrazení. Kameny ti zůstávají.")); }
    });
    return [root];
  }
  function updateVillage(hint) {
    const count = $("vcount"); if (!count) return;
    const have = stones();
    count.textContent = `◆ ${have} ${stoneWord(have)}`;
    $("vhint").textContent = hint || (chosen ? "Klepni na svítící políčko." : have < 0 ? "Odškrtnutí ubylo, stavby zůstávají." : goal() || "Za každou naučenou věc dostaneš kámen.");
    $("vshop").replaceChildren(...V.SHOP.map(([k, name, cost]) => el("button", {
      type: "button", class: "item", "aria-pressed": String(chosen === k), disabled: cost > have, "data-k": "shop:" + k,
      "aria-label": `${name}, ${cost} ${stoneWord(cost)}`,
      on: () => { chosen = chosen === k ? null : k; scene?.pick(!!chosen); updateVillage(); },
    }, thumbs ? el("img", { src: thumbs[k], alt: "" }) : el("span", { class: "ph" }), el("b", {}, name), el("small", {}, "◆ " + cost))));
    $("vact").replaceChildren(...(chosen ? [btn("Postavit na volné místo", () => { const f = V.freeTiles(village.built)[0]; if (f) place(f); }, "btn primary"), btn("Zrušit", () => { chosen = null; scene?.pick(false); updateVillage(); })] : []));
  }
  function place(tile) {
    if (!chosen || price(chosen) > stones()) return;
    const b = { k: chosen, x: tile.x, y: tile.y };
    village.built.push(b); chosen = null; saveVillage(); scene?.pick(false); scene?.refresh(b); updateVillage("Postaveno.");
  }
  function tapped(tile, picking) {
    if (picking) { if (tile) place(tile); return; }
    const b = tile && village.built[tile.index]; if (!b) return updateVillage();
    const name = V.SHOP.find((x) => x[0] === b.k)[1];
    updateVillage(name);
    $("vact").replaceChildren(btn(`Zbořit (vrátí ◆ ${price(b.k)})`, () => { village.built.splice(village.built.indexOf(b), 1); saveVillage(); scene?.refresh(); updateVillage("Zbořeno, kameny máš zpátky."); }), btn("Nechat", () => updateVillage()));
  }

  /* ---------- obrazovky ---------- */
  function renderHome() {
    $("title").textContent = "Tvůj pokrok"; $("back").textContent = "‹ Aplikace"; document.body.classList.remove("wide");
    const actions = el("div", { class: "row" }, btn("Nahrát materiál", () => pick(null), "btn primary"), btn("Přes Claude", () => viaClaude(null)));
    const help = el("p", { class: "hint" }, "Nahrát vytáhne kapitoly z PDF, Wordu, PowerPointu nebo textu. Přes Claude udělá chytřejší osnovu „co umět“, i ze skenů a fotek.");
    return [villageCard(), ...(maps.length ? [el("div", { class: "garden" }, ...maps.map((m, i) => {
      const c = L.count(m.tree);
      return el("a", { class: "plot tint" + (i % 4), href: "#" + m.id },
        el("span", { class: "ptext" }, el("small", {}, `${c.done} z ${c.all} umíš`), el("strong", {}, m.title)),
        flower(m.tree, 108),
        el("span", { class: "go-round ring-p", style: `--p:${pct(c)}`, "aria-hidden": "true" }, el("i", {}, "→")));
    }))] : [el("h2", { class: "start" }, "Přidej první předmět")]), actions, help].filter(Boolean);
  }

  /* ---------- bubliny: vždy jen jedna úroveň, do větve se zanoříš ---------- */
  let spot = [], entered = "";
  function walk(map, path) {
    let nodes = map.tree, node = null;
    const trail = [];
    for (const i of path) { const n = nodes[i]; if (!n || !n.c.length) break; node = n; trail.push(n); nodes = n.c; }
    return { node, nodes, trail };
  }
  function bubble(node, i, color, map) {
    const c = L.count([node]), kids = node.c.length, full = c.done === c.all;
    const b = el("button", {
      type: "button", class: "bubble" + (kids ? " branch" : " leaf") + (full ? " full" : ""), style: `--h:${color};--p:${pct(c)};--i:${i}`, "data-k": "b" + i,
      role: kids ? null : "checkbox", "aria-checked": kids ? null : String(full),
      "aria-label": kids ? `Otevřít: ${node.t}, umíš ${c.done} z ${c.all}` : "Umím: " + node.t,
      on: () => { if (kids) location.hash = map.id + "/" + spot.concat(i).join("."); else toggle(node, b); },
    }, el("span", { class: "ring" }, el("b", {}, full ? "✓" : kids ? `${c.done}/${c.all}` : "")), el("span", { class: "label" }, node.t), kids ? el("span", { class: "go" }, "›") : null);
    return b;
  }
  function bubbles(map) {
    const { node, nodes, trail } = walk(map, spot);
    const color = (i) => (spot.length ? hue(spot[0]) : hue(i));
    const here = node || { t: map.title, c: map.tree };
    const c = L.count(here.c);
    const crumbs = trail.length ? el("nav", { class: "crumbs", "aria-label": "Kde jsi" },
      el("a", { href: "#" + map.id }, map.title),
      ...trail.slice(0, -1).map((n, i) => el("a", { href: "#" + map.id + "/" + spot.slice(0, i + 1).join(".") }, n.t))) : null;
    const center = el("div", { class: "hub", style: spot.length ? `--h:${hue(spot[0])}` : "--h:174" },
      spot.length ? null : flower(map.tree, 76), el("strong", {}, here.t), el("small", {}, `${c.done} z ${c.all}`));
    const stage = el("div", { class: "stage" + (nodes.length <= 8 ? " few n" + nodes.length : "") },
      svg("svg", { class: "wires", "aria-hidden": "true" }), center, ...nodes.map((n, i) => bubble(n, i, color(i), map)));
    const key = map.id + "/" + spot.join(".");
    if (key !== entered) { stage.classList.add("enter"); entered = key; }
    return [crumbs, stage];
  }
  /* Rozmístí bubliny kolem středu (na šířku, do 8 kusů), jinak do cesty / mřížky, a natáhne spojnice. */
  function layout() {
    const stage = document.querySelector(".stage"); if (!stage) return;
    const hub = stage.querySelector(".hub"), kids = [...stage.querySelectorAll(".bubble")], wires = stage.querySelector(".wires");
    const orbit = stage.classList.contains("few") && stage.clientWidth >= 720 && kids.length > 1;
    stage.classList.toggle("orbit", orbit);
    stage.style.height = "";
    kids.forEach((k) => { k.style.left = k.style.top = ""; });
    if (orbit) {
      const tall = Math.max(...kids.map((k) => k.offsetHeight));
      const H = Math.max(440, kids.length > 4 ? (tall + 22) * 4 : 440), W = stage.clientWidth;
      stage.style.height = H + "px";
      const rx = Math.min(W / 2 - 130, 400), ry = H / 2 - tall / 2 - 6;
      kids.forEach((k, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / kids.length + (kids.length % 4 === 0 ? Math.PI / kids.length : kids.length === 2 ? Math.PI / 2 : 0);
        k.style.left = W / 2 + rx * Math.cos(a) - k.offsetWidth / 2 + "px";
        k.style.top = H / 2 + ry * Math.sin(a) - k.offsetHeight / 2 + "px";
      });
    }
    // spojnice (offset*, aby je nerozhodila nástupní animace)
    const mid = (e) => [e.offsetLeft + e.offsetWidth / 2, e.offsetTop + e.offsetHeight / 2];
    const [hx, hy] = orbit ? [stage.clientWidth / 2, stage.clientHeight / 2] : mid(hub);
    wires.replaceChildren(...kids.map((k) => {
      const [x, y] = mid(k);
      const d = orbit ? `M${hx} ${hy}Q${(hx + x) / 2} ${y} ${x} ${y}` : `M${hx} ${hy}C${hx} ${(hy + y) / 2} ${hx} ${y} ${x} ${y}`;
      return svg("path", { d, style: k.getAttribute("style"), class: k.classList.contains("full") ? "full" : "" });
    }));
  }
  addEventListener("resize", layout);

  /* ---------- oslava: lístečky z místa, kam jsi klepla ---------- */
  function burst(from, many) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !from) return;
    const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    for (let i = 0; i < (many ? 36 : 10); i++) {
      const s = el("i", { class: "bit", "aria-hidden": "true" });
      const a = Math.random() * Math.PI * 2, d = (many ? 90 : 40) + Math.random() * (many ? 150 : 40);
      s.style.cssText = `left:${x}px;top:${y}px;--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px;--h:${HUES[i % HUES.length]};--r:${Math.random() * 540}deg`;
      s.addEventListener("animationend", () => s.remove());
      document.body.append(s);
    }
  }

  /* ---------- zkoušení: krátké kolo, pět otázek ---------- */
  let quiz = null;
  function unknown(nodes, path = []) {
    return nodes.flatMap((n) => (n.c.length ? unknown(n.c, path.concat(n.t)) : n.d ? [] : [{ node: n, path }]));
  }
  function startQuiz(map) {
    const pool = unknown(walk(map, spot).nodes, walk(map, spot).trail.map((n) => n.t));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    quiz = { map, cards: pool.slice(0, 5), at: 0, ok: 0 }; render(); scrollTo(0, 0);
  }
  function renderQuiz() {
    const { cards, at, ok } = quiz, card = cards[at];
    const stop = () => { quiz = null; render(); };
    const dots = el("div", { class: "dots", "aria-label": `Otázka ${Math.min(at + 1, cards.length)} z ${cards.length}` }, ...cards.map((_, i) => el("i", { class: i < at ? "past" : i === at ? "now" : "" })));
    if (!card) {
      return [el("div", { class: "hero" }, flower(quiz.map.tree, 180), el("h2", {}, ok === cards.length ? "Celé kolo máš." : `Umíš ${ok} z ${cards.length}.`),
        el("p", { class: "hint" }, ok === cards.length ? `Kytka povyrostla a máš ${village ? stones() : 0} ${stoneWord(village ? stones() : 0)} na stavění.` : "Co ještě nejde, se ti vrátí v dalším kole."),
        el("div", { class: "row" }, unknown(walk(quiz.map, spot).nodes).length ? btn("Další kolo", () => startQuiz(quiz.map), "btn primary") : null, btn("Zpět na mapu", stop), village ? el("a", { class: "btn", href: "#vesnice" }, "Do vesničky") : null))];
    }
    const answer = (good, from) => {
      if (good) { card.node.d = true; quiz.ok++; save(quiz.map); burst(from, false); }
      quiz.at++; render();
    };
    return [dots, el("div", { class: "flash", style: "--h:" + hue(at) },
        el("small", {}, card.path.join(" › ")), el("strong", {}, card.node.t), el("p", {}, "Vysvětli to nahlas, jako bys to říkala u tabule.")),
      el("div", { class: "answers" }, el("button", { type: "button", class: "btn", "data-k": "no", on: () => answer(false) }, "Ještě ne"),
        el("button", { type: "button", class: "btn primary", "data-k": "yes", on: (e) => answer(true, e.currentTarget) }, "Umím")),
      el("button", { type: "button", class: "link center", on: stop }, "Ukončit kolo")];
  }

  function renderMap(map) {
    const c = L.count(map.tree);
    $("title").textContent = map.title; $("back").textContent = "‹ Učení"; document.body.classList.toggle("wide", view === "map");
    const seg = (val, text) => el("button", { type: "button", "aria-pressed": String(view === val), on: () => { view = val; entered = ""; try { localStorage.setItem("stickies:ucim:view2", val); } catch { /* nic */ } render(); } }, text);
    const left = unknown(view === "map" ? walk(map, spot).nodes : map.tree).length;
    return [
      el("p", { class: "meta" }, `${c.done} z ${c.all} umíš · ${pct(c)} %`), bar(c),
      el("div", { class: "row tools" }, left ? btn(`Vyzkoušej mě (${Math.min(5, left)})`, () => startQuiz(map), "btn primary") : null,
        el("div", { class: "seg", role: "group", "aria-label": "Zobrazení" }, seg("map", "Mapa"), seg("list", "Seznam"))),
      ...(view === "map" ? bubbles(map) : [el("div", { class: "list" }, el("ul", {}, ...map.tree.map((n, i) => branch(n, "n" + i, 0))))]),
      el("div", { class: "row tools foot" }, btn("+ Materiál", () => pick(map)), btn("+ Přes Claude", () => viaClaude(map)), btn("Upravit", () => editText(map))),
    ].filter(Boolean);
  }
  function render() {
    const focus = document.activeElement?.getAttribute?.("data-k");
    const [id, at] = location.hash.slice(1).split("/");
    cur = maps.find((m) => m.id === id) || null;
    spot = cur && at ? walk(cur, at.split(".").map(Number)).trail.length ? at.split(".").map(Number).slice(0, walk(cur, at.split(".").map(Number)).trail.length) : [] : [];
    if (quiz && quiz.map !== cur) quiz = null;
    const inVillage = id === "vesnice";
    document.body.classList.toggle("in-village", inVillage);
    if (inVillage && document.querySelector(".village")) return updateVillage();
    if (!inVillage && scene) { scene.destroy(); scene = null; }
    chosen = null;
    $("view").replaceChildren(...(inVillage ? renderVillage() : quiz ? renderQuiz() : cur ? renderMap(cur) : renderHome()));
    layout();
    if (focus) document.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }
  function open(id) { if (location.hash === "#" + id) render(); else location.hash = id; }
  $("back").addEventListener("click", (e) => {
    if (!cur) return;
    e.preventDefault();
    if (quiz) { quiz = null; render(); } else location.hash = spot.length ? cur.id + (spot.length > 1 ? "/" + spot.slice(0, -1).join(".") : "") : "";
  });

  if (!StickiesCloud.session()) { $("login").hidden = false; return; }
  addEventListener("hashchange", () => { $("toast").hidden = true; render(); scrollTo(0, 0); });
  (async () => {
    $("status").textContent = "načítám…";
    try { maps = await rest("?select=*&order=created_at.desc"); }
    catch (e) { if (e.status === 401) { $("status").textContent = ""; $("login").hidden = false; } else fail(e); return; }
    try { await loadVillage(); } catch (e) { fail(e); village = null; }
    if (village) $("status").textContent = "";
    render();
  })();
})();
