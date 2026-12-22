/* Šatník: návrhy outfitů. Čistá logika bez DOM, jde spustit v Node.
   Žádná AI ani placené API: pravidla pro počasí, příležitost, barvy a střídání kusů. */
(function (root) {
  "use strict";

  function hsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
  }

  /** Neutrální barvy jdou ke všemu: černá, bílá, šedá, béžová, tmavě modrá, džínová. */
  function isNeutral(hex) {
    const { h, s, l } = hsl(hex);
    if (l < 0.2 || l > 0.85 || s < 0.18) return true;
    if (h >= 200 && h <= 240 && (l < 0.4 || s < 0.45)) return true;   // námořnická a džínová
    return h >= 20 && h <= 50 && s < 0.55;                              // béžová, khaki, hnědá
  }

  /** 0 = barvy se perou, 3 = ladí. Nejvýš dva výrazné odstíny, a to buď blízké, nebo protilehlé. */
  function colorScore(items) {
    const hues = items.filter((i) => !isNeutral(i.color)).map((i) => hsl(i.color).h);
    if (hues.length === 0) return 2.4;
    if (hues.length === 1) return 3;
    let worst = 0;
    for (let a = 0; a < hues.length; a++) for (let b = a + 1; b < hues.length; b++) {
      const d = Math.abs(hues[a] - hues[b]), diff = Math.min(d, 360 - d);
      worst = Math.max(worst, diff <= 35 ? 0.6 : diff >= 150 ? 1.2 : 3);
    }
    return Math.max(0, 3 - worst - (hues.length - 2) * 1.2);
  }

  /** Co se hodí k teplotě (°C, denní maximum). Bez teploty platí cokoli. */
  function fitsTemp(item, temp) {
    if (temp == null) return true;
    if (item.warmth === "warm") return temp >= 17;
    if (item.warmth === "cold") return temp <= 14;
    return true;
  }

  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }

  /** Poslední den nošení každého kusu z plánu (jen potvrzené „měla jsem na sobě“). */
  function lastWorn(plan) {
    const m = new Map();
    for (const p of plan) if (p.worn) for (const id of p.item_ids) if (!m.has(id) || m.get(id) < p.day) m.set(id, p.day);
    return m;
  }

  function wearCounts(plan) {
    const m = new Map();
    for (const p of plan) if (p.worn) for (const id of p.item_ids) m.set(id, (m.get(id) || 0) + 1);
    return m;
  }

  /**
   * opts: { temp, rain, occasion, day, plan, locked: [id], count, random }
   * Vrací { outfits: [{ items, score }], missing: "co chybí" | null }
   */
  function suggest(all, opts = {}) {
    const { temp = null, rain = false, occasion = "", day, plan = [], locked = [], count = 3, random = Math.random } = opts;
    const worn = lastWorn(plan);
    const lock = all.filter((i) => locked.includes(i.id));
    const usable = all.filter((i) => i.status === "ok" && fitsTemp(i, temp) &&
      (!occasion || !i.occasions.length || i.occasions.includes(occasion)));
    const by = (c) => { const l = lock.filter((i) => i.category === c); return l.length ? l : usable.filter((i) => i.category === c); };
    const tops = by("top"), bottoms = by("bottom"), dresses = by("dress"), shoes = by("shoes");
    const has = (c) => lock.some((i) => i.category === c);

    let bases = [];
    if (!has("dress")) for (const t of tops) for (const b of bottoms) bases.push([t, b]);
    if (!has("top") && !has("bottom")) for (const d of dresses) bases.push([d]);
    if (!bases.length) return { outfits: [], missing: "Přidej aspoň jeden svršek a spodek, nebo šaty, které se hodí na tenhle den." };

    const pick = (list, have) => list.length
      ? list.map((i) => ({ i, s: rate([...have, i]) + random() * 0.8 })).sort((a, b) => b.s - a.s)[0].i : null;

    function rate(items) {
      let s = colorScore(items);
      for (const i of items) {
        const w = worn.get(i.id);
        const ago = w && day ? daysBetween(w, day) : 99;
        if (i.category !== "shoes" && i.category !== "outer" && ago >= 0 && ago < 4) s -= (4 - ago) * 0.7; // ať se to netočí dokola
        if (occasion && i.occasions.includes(occasion)) s += 0.25;
        if (occasion === "work" && i.kind === "sako") s += 0.6;              // sako je základ business casual
      }
      return s;
    }

    const made = bases.map((base) => {
      const items = [...base];
      const add = (c, when) => { const l = by(c); if (has(c) || when) { const x = pick(l, items); if (x) items.push(x); } };
      // business casual: vrstva i v mírném počasí, k tričku pokud možno vždy
      const smart = occasion === "work", tee = base.some((i) => i.kind === "tricko");
      add("layer", (temp != null && temp < 18) || (smart && (tee || temp == null || temp < 24)));
      add("outer", (temp != null && temp < 13) || (rain && temp != null && temp < 20));
      if (shoes.length) items.push(pick(shoes, items));
      add("accessory", random() < 0.35);
      return { items, score: rate(items) + random() * 1.2 };
    }).sort((a, b) => b.score - a.score);

    const out = [], used = new Map();
    for (const o of made) {                       // návrhy se mají lišit v základu
      const base = o.items.filter((i) => ["top", "bottom", "dress"].includes(i.category) && !locked.includes(i.id));
      if (base.some((i) => used.has(i.id))) continue;
      base.forEach((i) => used.set(i.id, 1)); out.push(o);
      if (out.length === count) break;
    }
    for (const o of made) { if (out.length >= count) break; if (!out.includes(o)) out.push(o); }
    return { outfits: out, missing: shoes.length ? null : "Boty zatím v šatníku nemáš, návrhy jsou bez nich." };
  }

  const api = { suggest, colorScore, isNeutral, fitsTemp, lastWorn, wearCounts };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SatnikLogic = api;
})(this);
