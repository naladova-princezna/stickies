/* Karty a obchody: seznam řetězců, poznání obchodu podle názvu karty a hledání prodejen v okolí (OpenStreetMap). */
(function (root) {
  "use strict";
  // [název, barva karty, další podoby názvu]
  const SHOPS = [
    ["Albert", "#1d4ed8"], ["Billa", "#b45309"], ["Kaufland", "#dc2626"], ["Lidl", "#1e40af", "lidl plus"], ["Tesco", "#00539f", "tesco clubcard"],
    ["Penny", "#b91c1c", "penny market"], ["Globus", "#c2410c"], ["dm", "#475569", "dm drogerie", "dm drogerie markt"], ["Teta", "#be185d", "teta drogerie"],
    ["Rossmann", "#c8102e"], ["Dr. Max", "#15803d", "dr max", "drmax"], ["Benu", "#0e7490"], ["IKEA", "#0051ba", "ikea family"],
    ["Decathlon", "#0369a1"], ["Sportisimo", "#c2410c"],
  ].map(([name, color, ...alias]) => ({ name, color, keys: [name, ...alias].map(norm) }));

  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  const hasWords = (text, key) => key.length > 1 && (" " + text + " ").includes(" " + key + " ");
  const shopOf = (name) => { const n = norm(name); return SHOPS.find((s) => s.keys.some((k) => hasWords(n, k))) || null; };

  function metres(a, b, c, d) {
    const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) * r / 2), y = (c - a) * r;
    return Math.round(Math.sqrt(x * x + y * y) * 6371000);
  }
  /** Z prodejen v okolí vybere ty, ke kterým máš kartu. Nejbližší první. */
  function matchNearby(cards, elements, lat, lon) {
    const best = new Map();
    for (const el of elements || []) {
      const t = el.tags || {}, p = el.center || el;
      const places = [norm(t.name), norm(t.brand)].filter(Boolean);
      if (!places.length || p.lat == null) continue;
      const dist = metres(lat, lon, p.lat, p.lon);
      for (const c of cards) {
        const shop = shopOf(c.name), keys = shop ? shop.keys : [norm(c.name)];
        if (!keys.some((k) => places.some((pl) => hasWords(pl, k)))) continue;
        const old = best.get(c.id);
        if (!old || dist < old.dist) best.set(c.id, { card: c, dist, place: t.name || t.brand });
      }
    }
    return [...best.values()].sort((a, b) => a.dist - b.dist);
  }
  const query = (lat, lon, r) => `[out:json][timeout:10];(nwr(around:${r},${lat},${lon})[shop];nwr(around:${r},${lat},${lon})[amenity=pharmacy];);out tags center 200;`;
  const mapUrl = (name) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(name);
  const leafletUrl = (name) => "https://www.google.com/search?q=" + encodeURIComponent(name + " akční leták");

  const api = { SHOPS, norm, shopOf, matchNearby, query, mapUrl, leafletUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.KartyObchody = api;
})(this);
