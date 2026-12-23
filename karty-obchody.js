/* Karty a obchody: seznam řetězců, poznání obchodu podle názvu karty a hledání prodejen v okolí (OpenStreetMap). */
(function (root) {
  "use strict";
  // [název, barva karty, další podoby názvu]
  const MAIN = [
    ["Albert", "#1d4ed8"], ["Billa", "#b45309"], ["Kaufland", "#dc2626"], ["Lidl", "#1e40af", "lidl plus"], ["Tesco", "#00539f", "tesco clubcard"],
    ["Penny", "#b91c1c", "penny market"], ["Globus", "#c2410c"], ["dm", "#475569", "dm drogerie", "dm drogerie markt"], ["Teta", "#be185d", "teta drogerie"],
    ["Rossmann", "#c8102e"], ["Dr. Max", "#15803d", "dr max", "drmax"], ["Benu", "#0e7490"], ["IKEA", "#0051ba", "ikea family"],
    ["Decathlon", "#0369a1"], ["Sportisimo", "#c2410c"],
  ];
  // další řetězce pro výběr u nové karty
  const MORE = [
    ["Makro", "#1e3a8a"], ["COOP", "#c2410c"], ["Flop", "#b91c1c"], ["Žabka", "#15803d"], ["Hruška", "#166534"], ["Tamda Foods", "#b91c1c"],
    ["OBI", "#c2410c"], ["Hornbach", "#b45309"], ["Bauhaus", "#b91c1c"], ["JYSK", "#1e3a8a"], ["XXXLutz", "#b91c1c"], ["Möbelix", "#b91c1c"], ["Sconto", "#b91c1c"],
    ["Datart", "#b91c1c"], ["Alza", "#15803d"], ["Electro World", "#1e3a8a"], ["Action", "#1d4ed8"], ["Pepco", "#1e3a8a"], ["KiK", "#b91c1c"],
    ["C&A", "#1e3a8a"], ["H&M", "#b91c1c"], ["Reserved", "#334155"], ["Takko", "#b91c1c"], ["Deichmann", "#15803d"], ["CCC", "#c2410c"], ["Baťa", "#b91c1c"],
    ["Intersport", "#1d4ed8"], ["A3 Sport", "#334155"], ["Alpine Pro", "#334155"], ["Pilulka", "#b91c1c"], ["Notino", "#334155"], ["Marionnaud", "#7e22ce"],
    ["Fann", "#334155"], ["Sephora", "#1f2937"], ["Yves Rocher", "#166534"], ["Manufaktura", "#7c2d12"], ["Luxor", "#b91c1c"], ["Knihy Dobrovský", "#166534"],
    ["Pompo", "#c2410c"], ["Bambule", "#b91c1c"], ["Super zoo", "#15803d"], ["Pet Center", "#c2410c"], ["Shell", "#b45309"], ["Orlen", "#b91c1c", "benzina"],
    ["MOL", "#166534"], ["OMV", "#1e3a8a"], ["EuroOil", "#1d4ed8"], ["Cinema City", "#c2410c"], ["CineStar", "#1e3a8a"], ["Starbucks", "#166534"], ["Costa Coffee", "#7f1d1d"],
  ];
  const LEAFLETS = ["Makro", "COOP", "Flop", "OBI", "Hornbach", "Bauhaus", "JYSK", "Action", "Pepco", "Datart"];
  const make = (leaf) => ([name, color, ...alias]) => ({ name, color, leaflet: leaf || LEAFLETS.includes(name), keys: [name, ...alias].map(norm) });
  const ALL = [...MAIN.map(make(true)), ...MORE.map(make(false))];

  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  const hasWords = (text, key) => key.length > 1 && (" " + text + " ").includes(" " + key + " ");
  const shopOf = (name) => { const n = norm(name); return ALL.find((s) => s.keys.some((k) => hasWords(n, k))) || null; };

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

  const api = { SHOPS: ALL, norm, shopOf, matchNearby, query, mapUrl, leafletUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.KartyObchody = api;
})(this);
