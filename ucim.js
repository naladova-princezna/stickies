/* Učení: z materiálů myšlenková mapa „co umět“, kterou postupně odškrtáváš.
   Data: tabulka public.learn_maps (RLS: každý vidí jen své). Ukládá se jen strom, ne soubory. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const L = window.UcimLogic, P = window.UcimPlan, G = window.UcimGame;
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
        try { await rest("?id=eq." + m.id, { method: "PATCH", body: { title: m.title, tree: m.tree, village: built(m), plan: m.plan || null, updated_at: new Date().toISOString() } }); }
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
        if (target) { merge(target.tree, tree); P.reset(target.plan); save(target); render(); toast("Materiál přidán."); }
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
      if (map) { merge(map.tree, tree); P.reset(map.plan); save(map); } else await create(name.value.trim() || tree[0].t, tree);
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
          const rows = await rest("", { method: "POST", body: { id: map.id, title: map.title, tree: map.tree, village: built(map), plan: map.plan || null }, headers: { Prefer: "return=representation" } });
          maps.unshift(rows[0]); open(map.id);
        });
      } catch (e) { $("dlgErr").textContent = e.message; }
    }, "btn danger");
    dialog("Upravit", [el("label", { for: "eName" }, "Název"), name, el("label", { for: "eText" }, "Osnova (odsazení = úroveň)"), area, del], "Uložit", async () => {
      const tree = L.keepDone(map.tree, L.fromText(area.value));
      if (!tree.length && area.value.trim()) throw new Error("Každý řádek začni pomlčkou.");
      map.title = name.value.trim() || map.title; map.tree = tree; P.reset(map.plan); save(map);
    });
  }

  /* ---------- odškrtávání ---------- */
  function toggle(node, from) {
    const map = cur, before = L.leaves(node).map((x) => [x, x.d]);
    const c = L.count([node]), val = c.done !== c.all;
    const fullBefore = fullCount(map.tree), had = snapshotGame(map);
    const at = from && from.getBoundingClientRect();
    L.mark(node, val); save(map); render(); planState(map);
    const got = stones(map) - had.stones;
    if (got > 0 && before.length === 1) toast(`+${got} ${stoneWord(got)} do vesničky (máš ${stones(map)}).`);
    if (val) burst(at && { getBoundingClientRect: () => at }, fullCount(map.tree) > fullBefore);
    if (before.length > 1) toast(val ? `Odškrtnuto ${before.length} položek${got > 0 ? `, +${got} ${stoneWord(got)}` : ""}.` : "Odškrtnutí zrušeno.", () => { before.forEach(([x, d]) => { if (d) x.d = true; else delete x.d; }); save(map); });
    if (val) celebrate(map, had);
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

  /* ---------- vesnička: každý předmět má vlastní ostrov, 1 naučená věc v něm = 1 kámen ---------- */
  const V = window.UcimVillage;
  let scene = null, sceneMap = null, chosen = null, thumbs = null;
  const previews = new Map();
  const price = (k) => (V.SHOP.find((x) => x[0] === k) || [0, 0, 0])[2];
  const built = (map) => (Array.isArray(map.village) ? map.village : (map.village = []));
  const stones = (map) => { const done = L.count(map.tree).done; return done + G.bonus(done, map.plan) - built(map).reduce((s, b) => s + price(b.k), 0); };
  const stoneWord = (n) => (Math.abs(n) === 1 ? "kámen" : Math.abs(n) >= 2 && Math.abs(n) <= 4 ? "kameny" : "kamenů");
  /* Barva ostrova se odvodí z id, ať jde předměty rozeznat. */
  const theme = (map) => [...String(map.id)].reduce((s, ch) => s + ch.charCodeAt(0), 0) % V.THEMES;
  function goal(map) {
    const have = stones(map), next = V.SHOP.find((x) => x[2] > have);
    return have > 0 && !next ? "Můžeš postavit cokoliv." : next ? `Ještě ${next[2] - have} ${stoneWord(next[2] - have)} na: ${next[1]}` : "";
  }
  /* Obrázek ostrova: použije se na úvodní kartě i u vesničky v předmětu. */
  function villageImg(map) {
    const img = el("img", { alt: "", "data-map": map.id, src: previews.get(map.id)?.url || "data:image/gif;base64,R0lGODlhAQABAAAAACw=" });
    const key = JSON.stringify(built(map));
    if (previews.get(map.id)?.key !== key) {
      const entry = { key, url: previews.get(map.id)?.url || "" };
      previews.set(map.id, entry);
      V.snapshot(built(map), theme(map)).then((u) => { entry.url = u; document.querySelectorAll(`img[data-map="${map.id}"]`).forEach((i) => { i.src = u; }); })
        .catch(() => { previews.delete(map.id); document.querySelectorAll(`.plot img[data-map="${map.id}"]`).forEach((i) => i.replaceWith(flower(map.tree, 108))); }); // bez 3D zůstane kytka
    }
    return img;
  }
  function villageCard(map) {
    const img = villageImg(map);
    return el("a", { class: "vcard", href: "#" + map.id + "/vesnice" },
      el("span", { class: "vtext" }, el("strong", {}, G.rank(built(map).length).name), el("span", { class: "pill" }, `◆ ${stones(map)} ${stoneWord(stones(map))}`), el("small", {}, goal(map))),
      img, el("span", { class: "go-round", "aria-hidden": "true" }, "→"));
  }
  /* Obrazovka vesničky se staví jednou, potom se jen aktualizuje, aby 3D neblikalo. */
  function renderVillage() {
    const map = cur;
    const root = el("div", { class: "village" },
      el("div", { class: "sky" }, el("div", { class: "stage3d" }, el("p", {}, "Stavím ostrov…"))),
      el("div", { class: "vtop" },
        el("a", { class: "round", href: "#" + map.id, "aria-label": "Zpět na " + map.title }, "←"),
        el("span", { class: "glass", id: "vcount", role: "status" }),
        el("span", { class: "turns" }, el("button", { type: "button", class: "round", "aria-label": "Otočit doleva", on: () => scene?.turn(-1) }, "↺"), el("button", { type: "button", class: "round", "aria-label": "Otočit doprava", on: () => scene?.turn(1) }, "↻"))),
      el("div", { class: "shop" }, el("h2", {}, map.title), el("p", { id: "vhint", role: "status" }), el("div", { id: "vshop" }), el("div", { id: "vact", class: "row" })));
    const host = root.querySelector(".stage3d");
    queueMicrotask(async () => {
      updateVillage();
      try {
        thumbs = thumbs || (await V.thumbs()); updateVillage();
        const s = await V.mount(host, () => built(map), tapped, theme(map));
        if (!host.isConnected) s.destroy(); else scene = s;
      } catch { host.replaceChildren(el("p", {}, "Tenhle prohlížeč neumí 3D zobrazení. Kameny ti zůstávají.")); }
    });
    return [root];
  }
  function updateVillage(hint) {
    const count = $("vcount"); if (!count || !cur) return;
    const have = stones(cur);
    const r = G.rank(built(cur).length);
    count.textContent = `◆ ${have} · ${r.name}`;
    $("vhint").textContent = hint || (chosen ? "Klepni na svítící políčko." : have < 0 ? "Odškrtnutí ubylo, stavby zůstávají." : goal(cur) || "Za každou naučenou věc dostaneš kámen.") + (!hint && !chosen && r.next ? ` Do stupně ${r.next} chybí ${r.missing} ${r.missing === 1 ? "stavba" : r.missing < 5 ? "stavby" : "staveb"}.` : "");
    $("vshop").replaceChildren(...V.SHOP.map(([k, name, cost]) => el("button", {
      type: "button", class: "item", "aria-pressed": String(chosen === k), disabled: cost > have, "data-k": "shop:" + k,
      "aria-label": `${name}, ${cost} ${stoneWord(cost)}`,
      on: () => { chosen = chosen === k ? null : k; scene?.pick(!!chosen); updateVillage(); },
    }, thumbs ? el("img", { src: thumbs[k], alt: "" }) : el("span", { class: "ph" }), el("b", {}, name), el("small", {}, "◆ " + cost))));
    $("vact").replaceChildren(...(chosen ? [btn("Postavit na volné místo", () => { const f = V.freeTiles(built(cur))[0]; if (f) place(f); }, "btn primary"), btn("Zrušit", () => { chosen = null; scene?.pick(false); updateVillage(); })] : []));
  }
  function place(tile) {
    if (!chosen || price(chosen) > stones(cur)) return;
    const b = { k: chosen, x: tile.x, y: tile.y };
    const had = G.rank(built(cur).length).name;
    built(cur).push(b); chosen = null; save(cur); scene?.pick(false); scene?.refresh(b);
    const now = G.rank(built(cur).length).name;
    updateVillage(now !== had ? `Povýšeno: z tvého ostrova je ${now}.` : "Postaveno.");
    if (now !== had) burst($("vcount"), true);
  }
  function tapped(tile, picking) {
    if (picking) { if (tile) place(tile); return; }
    const map = cur, b = tile && built(map)[tile.index]; if (!b) return updateVillage();
    const name = V.SHOP.find((x) => x[0] === b.k)[1];
    updateVillage(name);
    $("vact").replaceChildren(btn(`Zbořit (vrátí ◆ ${price(b.k)})`, () => { built(map).splice(built(map).indexOf(b), 1); save(map); scene?.refresh(); updateVillage("Zbořeno, kameny máš zpátky."); }), btn("Nechat", () => updateVillage()));
  }

  /* ---------- hra: kruh dne, ocenění, oslava ---------- */
  const snapshotGame = (map) => ({ stones: stones(map), medals: new Set(G.medals(map).filter((m) => m.got).map((m) => m.id)), hit: !!map.plan?.hit?.[today()] });
  const medal = (m, size) => el("span", { class: "medal" + (m.got ? "" : " locked") + (size ? " big" : ""), style: `--h:${m.hue};--p:${Math.round((m.have / m.need) * 100)}`, "aria-hidden": "true" }, el("b", {}, m.sign));
  function celebrate(map, had) {
    const fresh = G.medals(map).filter((m) => m.got && !had.medals.has(m.id));
    const day = !had.hit && !!map.plan?.hit?.[today()];
    if (!fresh.length && !day) return;
    const main = day ? { sign: "✓", hue: 130, got: true, have: 1, need: 1 } : fresh[0];
    const gain = stones(map) - had.stones;
    const box = $("party");
    box.replaceChildren(
      medal(main, true),
      el("h2", {}, day ? "Denní kruh uzavřený" : fresh[0].name),
      el("p", {}, day ? "Dnešní dávka je celá. +3 bonusové kameny." : fresh[0].how + ". Splněno."),
      ...fresh.filter((m) => day || m !== main).map((m) => el("p", { class: "also" }, medal(m), el("span", {}, "Nové ocenění: " + m.name))),
      gain > 0 ? el("p", { class: "gain" }, `◆ +${gain} ${stoneWord(gain)}`) : null,
      el("div", { class: "row" }, el("a", { class: "btn", href: "#" + map.id + "/vesnice", on: () => box.close() }, "Postavit ve vesničce"), btn("Pokračovat", () => box.close(), "btn primary")));
    if (!box.open) box.showModal();
    burst(box.firstElementChild, true, box); // konfety musí být uvnitř dialogu, jinak je překryje
  }
  function ring(done, quota, label) {
    const share = quota ? Math.min(1, done / quota) : 1;
    const root = svg("svg", { viewBox: "0 0 120 120", class: "dayring" + (share >= 1 ? " closed" : ""), role: "img", "aria-label": label });
    const grad = svg("linearGradient", { id: "rg", x1: "0", y1: "0", x2: "1", y2: "1" }, svg("stop", { offset: "0", "stop-color": "#30d5c8" }), svg("stop", { offset: "1", "stop-color": "#34c759" }));
    const big = svg("text", { x: "60", y: "62", class: "big" }); big.textContent = quota ? `${done}/${quota}` : "☾";
    const small = svg("text", { x: "60", y: "82", class: "small" }); small.textContent = quota ? "dnes" : "volno";
    root.append(svg("defs", {}, grad), svg("circle", { cx: "60", cy: "60", r: "50", class: "track" }),
      svg("circle", { cx: "60", cy: "60", r: "50", class: "arc", pathLength: "100", "stroke-dasharray": `${share * 100} 100`, visibility: share ? "visible" : "hidden", transform: "rotate(-90 60 60)" }), big, small);
    return root;
  }
  function stats(map, v) {
    const chip = (value, label) => el("span", { class: "chip" }, el("b", {}, value), el("small", {}, label));
    const n = Object.keys(map.plan.log || {}).length;
    return el("div", { class: "chips" },
      chip(String(v.days), v.days === 1 ? "den do zkoušky" : v.days >= 2 && v.days <= 4 ? "dny do zkoušky" : "dní do zkoušky"),
      chip("◆ " + stones(map), stoneWord(stones(map))),
      chip(String(n), n === 1 ? "den u stolu" : n >= 2 && n <= 4 ? "dny u stolu" : "dní u stolu"));
  }
  function shelf(map) {
    const list = G.medals(map), got = list.filter((m) => m.got).length;
    return el("section", { class: "shelf", "aria-label": "Ocenění" },
      el("div", { class: "phead" }, el("h2", {}, "Ocenění"), el("small", {}, `${got} z ${list.length}`)),
      el("div", { class: "medals" }, ...list.sort((a, b) => b.got - a.got || b.have / b.need - a.have / a.need).map((m, i) =>
        el("button", { type: "button", class: "award", "data-k": "m" + i, "aria-label": `${m.name}: ${m.how}, ${m.got ? "získáno" : `${m.have} z ${m.need}`}`, on: () => toast(`${m.name}: ${m.how}. ${m.got ? "Máš." : `Zatím ${m.have} z ${m.need}.`}`) },
          medal(m), el("small", {}, m.name)))));
  }

  /* ---------- plán do zkoušky ---------- */
  const today = () => P.iso(new Date());
  const day = (s) => { const d = new Date(s + "T12:00:00"); return d.getDate() + ". " + (d.getMonth() + 1) + "."; };
  const tasks = (n) => (n === 1 ? "úloha" : n >= 2 && n <= 4 ? "úlohy" : "úloh");
  let shownDay = today();
  function planState(map) {
    if (!map.plan?.exam) return null;
    const v = P.view(map.tree, map.plan, today());
    if (G.mark(map.plan, v, today()) || v.changed) save(map);
    return v;
  }
  function editPlan(map) {
    const hasFinal = map.tree.some((n) => P.kind(n.t) === "final");
    const date = el("input", { id: "pDate", type: "date", min: P.next(today()), value: map.plan?.exam || "" });
    const keep = el("input", { id: "pKeep", type: "number", min: "0", max: "14", inputmode: "numeric", value: String(map.plan?.reserve ?? 3) });
    const drop = map.plan?.exam ? btn("Zrušit plán", () => { map.plan = null; save(map); $("dlg").close(); render(); }, "btn danger") : null;
    dialog("Plán do zkoušky", [el("label", { for: "pDate" }, "Kdy je zkouška"), date,
      hasFinal ? el("label", { for: "pKeep" }, "Kolik posledních dní nechat na zkoušky nanečisto") : null, hasFinal ? keep : null, drop].filter(Boolean), "Uložit", async () => {
      if (!date.value || date.value <= today()) throw new Error("Vyber datum po dnešku.");
      map.plan = { ...(map.plan || {}), exam: date.value, reserve: Number(keep.value) || 0 };
      P.reset(map.plan); save(map);
    });
  }
  function dayOff(map, date) {
    const off = new Set(map.plan.off || []);
    if (off.has(date)) off.delete(date); else off.add(date);
    map.plan.off = [...off]; P.reset(map.plan); save(map); render();
  }
  function planCard(map) {
    const v = planState(map);
    if (!v) return el("div", { class: "row tools" }, btn("Naplánovat do zkoušky", () => editPlan(map), "btn primary"));
    if (v.over) return el("section", { class: "plan" }, el("h2", {}, "Termín " + day(map.plan.exam) + " už proběhl."), el("div", { class: "row" }, btn("Nové datum", () => editPlan(map))));
    const complete = v.quota > 0 && v.done >= v.quota;
    const left = unknown(map.tree).length;
    const rows = v.list.map((x, i) => el("li", { class: x.node.d ? "done" : "" },
      el("button", { type: "button", class: "check", role: "checkbox", "aria-checked": String(!!x.node.d), "aria-label": "Umím: " + x.node.t, "data-k": "p" + i, on: (e) => toggle(x.node, e.currentTarget) }),
      el("span", {}, x.node.t, el("small", {}, map.tree[x.sec].t + (x.group && x.group !== x.node.t && x.group !== map.tree[x.sec].t ? " · " + x.group : "")))));
    const head = v.off ? "Dnes volno" : !left ? "Všechno máš spočítané" : complete ? "Na dnešek hotovo" : `Dnes ${v.done} z ${v.quota}`;
    const days = P.strip(map.plan, today());
    const strip = el("div", { class: "days" }, ...days.map((d) => el("button", {
      type: "button", "data-k": "d" + d.date, class: (d.past ? "past " : "") + (d.today ? "now " : "") + (d.off ? "off " : "") + (v.finalFrom && d.date >= v.finalFrom && !d.exam ? "final " : ""),
      disabled: d.past || d.exam, "aria-pressed": d.past || d.exam ? null : String(d.off),
      "aria-label": day(d.date) + (d.exam ? ", zkouška" : d.past ? `, spočítáno ${d.done}` : d.off ? ", volno" : ", studijní den"),
      on: () => dayOff(map, d.date),
    }, el("small", {}, day(d.date)), el("b", {}, d.exam ? "★" : d.done ? String(d.done) : d.off ? "–" : "·"))));
    return el("section", { class: "plan", "aria-label": "Plán do zkoušky" },
      el("div", { class: "today" }, ring(v.done, v.quota, head), el("div", {}, el("h2", {}, head), el("small", {}, `Zkouška ${day(map.plan.exam)}`),
        v.quota && !complete ? el("small", {}, `Ještě ${v.quota - v.done} a kruh se uzavře (+3 ◆)`) : null)),
      stats(map, v),
      rows.length ? el("ul", {}, ...rows) : null,
      left && v.ifNot ? el("p", { class: "hint" }, v.off || complete ? `Zítra vyjde ${v.ifNot} ${tasks(v.ifNot)}.` : `Zítra vyjde ${v.ifDone} ${tasks(v.ifDone)}, když dnešek dáš celý. Jinak ${v.ifNot}.`) : null,
      strip,
      el("p", { class: "hint" }, "Klepnutím na den z něj uděláš volno a plán se přepočítá." + (v.finalFrom ? ` Od ${day(v.finalFrom)} zkoušky nanečisto.` : "")),
      el("div", { class: "row" },
        left && (complete || v.off === false) ? btn("Chci ještě 3", () => { if (P.more(map.tree, map.plan, 3)) { save(map); render(); } }) : null,
        btn(v.off ? "Přece jen počítám" : "Dnes nepočítám", () => dayOff(map, today())),
        btn("Změnit plán", () => editPlan(map))));
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && shownDay !== today()) { shownDay = today(); render(); } });

  /* ---------- obrazovky ---------- */
  function renderHome() {
    $("title").textContent = "Tvůj pokrok"; $("back").textContent = "‹ Aplikace"; document.body.classList.remove("wide");
    const actions = el("div", { class: "row" }, btn("Nahrát materiál", () => pick(null), "btn primary"), btn("Přes Claude", () => viaClaude(null)));
    const help = el("p", { class: "hint" }, "Nahrát vytáhne kapitoly z PDF, Wordu, PowerPointu nebo textu. Přes Claude udělá chytřejší osnovu „co umět“, i ze skenů a fotek.");
    return [...(maps.length ? [el("div", { class: "garden" }, ...maps.map((m, i) => {
      const c = L.count(m.tree), p = planState(m);
      const now = !p || p.over ? "" : p.off ? " · dnes volno" : ` · dnes ${Math.min(p.done, p.quota)}/${p.quota}`;
      return el("a", { class: "plot tint" + (i % 4), href: "#" + m.id },
        el("span", { class: "ptext" }, el("small", {}, `${c.done} z ${c.all} umíš · ◆ ${stones(m)}${now}`), el("strong", {}, m.title)),
        villageImg(m),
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
  function burst(from, many, into = document.body) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !from) return;
    const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    for (let i = 0; i < (many ? 36 : 10); i++) {
      const s = el("i", { class: "bit", "aria-hidden": "true" });
      const a = Math.random() * Math.PI * 2, d = (many ? 90 : 40) + Math.random() * (many ? 150 : 40);
      s.style.cssText = `left:${x}px;top:${y}px;--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px;--h:${HUES[i % HUES.length]};--r:${Math.random() * 540}deg`;
      s.addEventListener("animationend", () => s.remove());
      into.append(s);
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
        el("p", { class: "hint" }, ok === cards.length ? `Kytka povyrostla a máš ${stones(quiz.map)} ${stoneWord(stones(quiz.map))} na stavění.` : "Co ještě nejde, se ti vrátí v dalším kole."),
        el("div", { class: "row" }, unknown(walk(quiz.map, spot).nodes).length ? btn("Další kolo", () => startQuiz(quiz.map), "btn primary") : null, btn("Zpět na mapu", stop), el("a", { class: "btn", href: "#" + quiz.map.id + "/vesnice" }, "Do vesničky")))];
    }
    const answer = (good, from) => {
      const had = good && snapshotGame(quiz.map);
      if (good) { card.node.d = true; quiz.ok++; save(quiz.map); burst(from, false); }
      const map = quiz.map; quiz.at++; render();
      if (good) { planState(map); celebrate(map, had); }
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
      el("p", { class: "meta" }, `${c.done} z ${c.all} umíš · ${pct(c)} %`), bar(c), spot.length ? null : planCard(map), spot.length ? null : villageCard(map), spot.length ? null : shelf(map),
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
    const inVillage = !!cur && at === "vesnice";
    spot = cur && at && !inVillage ? at.split(".").map(Number) : [];
    if (spot.length) spot = spot.slice(0, walk(cur, spot).trail.length);
    if (quiz && (quiz.map !== cur || inVillage)) quiz = null;
    document.body.classList.toggle("in-village", inVillage);
    if (inVillage && sceneMap === cur && document.querySelector(".village")) return updateVillage();
    if (scene) { scene.destroy(); scene = null; }
    sceneMap = inVillage ? cur : null; chosen = null;
    $("view").replaceChildren(...(inVillage ? renderVillage() : quiz ? renderQuiz() : cur ? renderMap(cur) : renderHome()));
    layout();
    const now = document.querySelector(".days .now");
    if (now) now.parentElement.scrollLeft = now.offsetLeft - now.parentElement.offsetLeft - 60;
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
    $("status").textContent = "";
    render();
  })();
})();
