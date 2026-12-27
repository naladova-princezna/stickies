/* Učení: z textu udělá strom „co umět“. Bez DOM, jde spustit v Node (ucim-logic.js).
   Uzel: { t: název, c: [děti], d: true = umím }. Jen listy se odškrtávají, rodiče se počítají z nich. */
(function (root) {
  "use strict";
  const MAX_NODES = 1500;
  const KEY = /^(definice|věta|lemma|důsledek|tvrzení|algoritmus|konstrukce|postulát|axiom|zákon|princip|definition|theorem)(?![\p{L}])/iu;
  const NUM = /^((?:\d{1,2}\.){1,4}\d{0,2}|[IVX]{1,5}\.|[A-H]\))\s+(\p{Lu}.{1,90})$/u;
  const CHAP = /^(kapitola|chapter|přednáška|téma|část|lekce)\s+([\dIVX]+)/iu;
  const clean = (s) => String(s).replace(/\s+/g, " ").replace(/[\s.·…]{4,}\d*$/, "").trim().slice(0, 160);

  /** items: [{ level: 1.., text }] -> strom */
  function build(items) {
    const top = [], stack = [];
    let n = 0;
    for (const it of items) {
      const t = clean(it.text);
      if (!t || n >= MAX_NODES) continue;
      while (stack.length && stack[stack.length - 1].level >= it.level) stack.pop();
      const list = stack.length ? stack[stack.length - 1].node.c : top;
      let node = list.find((x) => x.t.toLowerCase() === t.toLowerCase()); // opakovaný nadpis slidu se sloučí
      if (!node) { node = { t, c: [] }; list.push(node); n++; }
      stack.push({ level: it.level, node });
    }
    return top;
  }

  /** Osnova z chatu nebo textový soubor: # nadpisy, odrážky, odsazení, číslování. */
  function fromText(text) {
    const lines = String(text).split(/\r?\n/);
    const marked = lines.filter((l) => /^\s*(#{1,6}\s|[-*+•–]\s|\[[ x]\]\s)/i.test(l)).length;
    const outline = marked >= 3 || lines.filter((l) => /^(\t| {2,})\S/.test(l)).length >= 3;
    const items = [];
    let head = 0;
    const indents = [];
    for (const raw of lines) {
      if (!raw.trim() || /^\s*(```|---)/.test(raw)) continue;
      let m;
      if ((m = raw.match(/^\s*(#{1,6})\s+(.*)/))) { head = m[1].length; indents.length = 0; items.push({ level: head, text: strip(m[2]) }); continue; }
      const indent = raw.match(/^\s*/)[0].replace(/\t/g, "    ").length;
      const line = raw.trim();
      if (outline) {
        while (indents.length && indents[indents.length - 1] > indent) indents.pop();
        if (!indents.length || indents[indents.length - 1] < indent) indents.push(indent);
        items.push({ level: head + indents.length, text: strip(line.replace(/^([-*+•–]|\d{1,3}[.)])\s+/, "").replace(/^\[[ x]\]\s+/i, "")) });
      } else if (CHAP.test(line)) items.push({ level: 1, text: line });
      else if ((m = line.match(NUM))) items.push({ level: m[1].split(".").filter(Boolean).length, text: line });
      else if (KEY.test(line)) items.push({ level: 6, text: line });
    }
    return build(items);
  }
  const strip = (s) => s.replace(/\*\*|__|`/g, "");

  /** lines: [{ text, size, page }] z PDF. Nadpis = větší písmo než běžný text, nebo číslovaný řádek. */
  function fromLines(lines, pages) {
    const round = (s) => Math.round(s * 2) / 2;
    const chars = new Map(), seen = new Map();
    for (const l of lines) {
      l.text = clean(l.text);
      chars.set(round(l.size), (chars.get(round(l.size)) || 0) + l.text.length);
      const k = l.text.replace(/\d+/g, "#");
      (seen.get(k) || seen.set(k, new Set()).get(k)).add(l.page);
    }
    const body = [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
    // záhlaví a zápatí: stejný řádek na velké části stran
    const good = lines.filter((l) => l.text.length > 1 && !/^[\d\s./|-]+$/.test(l.text) && !(pages > 3 && !CHAP.test(l.text) && !NUM.test(l.text) && !KEY.test(l.text) && seen.get(l.text.replace(/\d+/g, "#")).size > Math.max(3, pages * 0.4)));
    const big = [...new Set(good.filter((l) => round(l.size) >= body * 1.12 && l.text.length <= 100).map((l) => round(l.size)))].sort((a, b) => b - a).slice(0, 4);
    const items = [];
    let last = null;
    for (const l of good) {
      const size = round(l.size), num = l.text.match(NUM);
      let level = 0;
      if (big.includes(size) && l.text.length <= 100 && /\p{L}{2}/u.test(l.text)) level = big.indexOf(size) + 1;
      else if (CHAP.test(l.text) && l.text.length <= 90) level = 1;
      else if (num && num[1].includes(".") && l.text.length <= 80 && !/[,;:]$/.test(l.text)) level = Math.min(5, num[1].split(".").filter(Boolean).length + 1);
      else if (KEY.test(l.text)) level = 6;
      if (!level) { last = null; continue; }
      // nadpis zalomený na dva řádky
      if (last && level < 6 && last.level === level && last.size === size && last.page === l.page && !num && big.includes(size)) { last.text += " " + l.text; continue; }
      last = { level, text: l.text, size, page: l.page };
      items.push(last);
    }
    return build(items);
  }

  const leaves = (n) => (n.c && n.c.length ? n.c.flatMap(leaves) : [n]);
  const count = (nodes) => { const all = nodes.flatMap(leaves); return { done: all.filter((x) => x.d).length, all: all.length }; };
  const mark = (node, val) => leaves(node).forEach((x) => { if (val) x.d = true; else delete x.d; });

  function toText(nodes, depth = 0) {
    return nodes.map((n) => "  ".repeat(depth) + "- " + n.t + "\n" + toText(n.c || [], depth + 1)).join("");
  }
  /** Po úpravě osnovy přenese odškrtnutí podle cesty názvů. */
  function keepDone(oldNodes, newNodes) {
    const paths = (nodes, p, out) => { for (const n of nodes) { const k = p + "/" + n.t.toLowerCase(); if (n.c.length) paths(n.c, k, out); else out.push([k, n]); } return out; };
    const done = new Set(paths(oldNodes, "", []).filter(([, n]) => n.d).map(([k]) => k));
    for (const [k, n] of paths(newNodes, "", [])) if (done.has(k)) n.d = true;
    return newNodes;
  }

  const api = { build, fromText, fromLines, leaves, count, mark, toText, keepDone };
  if (typeof module !== "undefined") module.exports = api; else root.UcimLogic = api;
})(this);
