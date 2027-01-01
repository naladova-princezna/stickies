/* Pleť: z počasí, profilu pleti a parametrů produktů složí ranní a večerní rutinu. Bez DOM, dá se testovat v Node. */
(function (root) {
  "use strict";
  const TYPES = [["cleanser", "Čištění"], ["toner", "Tonikum, esence"], ["serum", "Sérum"], ["eye", "Oční krém"], ["cream", "Krém, gel"], ["oil", "Pleťový olej"], ["balm", "Ochranný balzám"], ["spf", "Opalovací krém (SPF)"], ["mask", "Maska"]];
  const ACTIVES = [["vitc", "Vitamin C"], ["hyaluron", "Kyselina hyaluronová"], ["niacin", "Niacinamid"], ["ceramides", "Ceramidy"], ["peptides", "Peptidy"], ["panthenol", "Panthenol, cica"], ["retinol", "Retinol, retinoid"], ["aha", "AHA kyseliny"], ["bha", "BHA (salicylová)"]];
  const SKIN = [["normal", "Normální"], ["dry", "Suchá"], ["oily", "Mastná"], ["combo", "Smíšená"], ["sensitive", "Citlivá"]];
  const CONCERNS = [["acne", "Akné"], ["pigment", "Pigmentace"], ["wrinkles", "Vrásky"], ["redness", "Zarudnutí"], ["dryness", "Suchost"], ["pores", "Póry a lesk"]];
  const TEXTURES = [["light", "Lehká"], ["medium", "Střední"], ["rich", "Bohatá"]];
  /* Na co která látka obvykle míří. */
  const HELPS = { vitc: ["pigment"], niacin: ["pores", "redness", "acne", "pigment"], hyaluron: ["dryness"], ceramides: ["dryness", "redness"], panthenol: ["redness", "dryness"], peptides: ["wrinkles"], retinol: ["wrinkles", "acne", "pigment"], aha: ["pigment", "wrinkles"], bha: ["acne", "pores"] };
  const FREQ_DAYS = { 1: [2], 2: [2, 5], 3: [1, 3, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

  /* Starší záznamy (druh = látka nebo textura) převede na nový tvar. */
  function upgrade(p) {
    const q = Object.assign({ actives: [], skin: [], concerns: [] }, p);
    const active = { vitc: "vitc", hydra: "hyaluron", niacin: "niacin", acid: "aha", retinol: "retinol" }[q.type];
    if (active) { q.type = "serum"; q.actives = [active]; }
    if (q.type === "light" || q.type === "rich") { q.texture = q.type; q.type = "cream"; }
    return q;
  }

  /** Počasí → vlastnosti dne, na které pleť reaguje. */
  function conditions(w) {
    return { cold: w.tmax < 8, hot: w.tmax >= 24, dry: w.humidity < 45 || w.tmax < 3, humid: w.humidity >= 70 && w.tmax >= 20, windy: w.wind >= 35, uvHigh: w.uv >= 3 };
  }
  const has = (p, a) => p.actives.includes(a);
  const isRetinol = (p) => has(p, "retinol");
  const isAcid = (p) => p.type !== "cleanser" && (has(p, "aha") || has(p, "bha"));   // čištění se smývá
  const strong = (p) => isRetinol(p) || isAcid(p);

  /** Je produkt po době spotřeby? opened = "RRRR-MM", pao = měsíce. */
  function expired(p, date) {
    if (!p.opened || !p.pao) return false;
    const [y, m] = p.opened.split("-").map(Number), [ty, tm] = date.split("-").map(Number);
    return (ty - y) * 12 + (tm - m) >= Number(p.pao);
  }

  /** profile = { skin, concerns, noPerfume, pregnant }; date = "RRRR-MM-DD". Vrací { am, pm, notes, missing }. */
  function routine(products, w, profile, date) {
    const c = conditions(w), skin = profile.skin || "normal", goals = profile.concerns || [];
    const weekday = new Date(date + "T12:00:00").getDay();
    const harsh = c.windy || w.tmax < 0 || (skin === "sensitive" && (c.cold || c.dry));
    const rich = (c.cold || c.dry || c.windy || skin === "dry") && !(skin === "oily" && !c.cold);
    const all = products.map(upgrade);
    const usable = all.filter((p) => !p.paused && !(profile.pregnant && isRetinol(p)));
    const notes = [], missing = [];

    function score(p) {
      let s = 0;
      if (p.skin.length) s += p.skin.includes(skin) ? 3 : -3;
      s += 2 * goals.filter((g) => p.concerns.includes(g) || p.actives.some((a) => (HELPS[a] || []).includes(g))).length;
      if (p.texture) s += p.texture === (rich ? "rich" : "light") ? 3 : p.texture === "medium" ? 1 : -2;
      if (p.perfume && (profile.noPerfume || skin === "sensitive")) s -= 5;
      if (expired(p, date)) s -= 6;
      if (p.type === "spf" && c.uvHigh) s += Math.min(5, Number(p.spf || 0) / 10);
      return s;
    }
    const fits = (p, part) => !p.when || p.when === "both" || p.when === part;
    const ranked = (part, filter) => usable.filter((p) => fits(p, part) && filter(p)).sort((a, b) => score(b) - score(a));

    function why(p, extra) {
      const out = extra ? [extra] : [];
      const hit = CONCERNS.filter(([k]) => goals.includes(k) && (p.concerns.includes(k) || p.actives.some((a) => (HELPS[a] || []).includes(k)))).map(([, t]) => t.toLowerCase());
      if (hit.length) out.push(`Míří na to, co řešíš: ${hit.join(", ")}.`);
      if (p.skin.includes(skin)) out.push("Je určený pro tvůj typ pleti.");
      if (p.perfume && (profile.noPerfume || skin === "sensitive")) out.push("Pozor, je parfemovaný.");
      if (expired(p, date)) out.push("Po době spotřeby od otevření, zvaž výměnu.");
      return out.join(" ");
    }

    const build = (part, active) => {
      const list = [], used = new Set();
      const add = (p, extra) => { if (!p || used.has(p.id)) return false; used.add(p.id); list.push({ id: p.id, type: p.type, name: p.name, why: why(p, extra) }); return true; };
      const calm = (p) => !strong(p);
      const one = (type, extra) => add(ranked(part, (p) => p.type === type && calm(p))[0], extra);

      one("cleanser", part === "pm" ? "Smyj SPF a špínu z celého dne." : skin === "dry" || skin === "sensitive" ? "Ráno jen jemně." : "");
      one("toner");
      if (part === "am") {
        add(ranked("am", (p) => p.type === "serum" && calm(p) && has(p, "vitc"))[0], "Antioxidant před SPF.");
        add(ranked("am", (p) => p.type === "serum" && calm(p) && !has(p, "vitc"))[0], c.dry || skin === "dry" ? "Nanes na vlhkou pleť a hned překryj krémem." : "");
      } else if (active) {
        add(active, isRetinol(active) ? "Jen trochu na suchou pleť. V těhotenství a při kojení ho nepoužívej." : "Tenká vrstva. Retinol dnes vynech.");
      } else {
        add(ranked("pm", (p) => p.type === "serum" && calm(p))[0], "Večer bez silných látek.");
      }
      one("eye");
      if (part === "pm" && !active && weekday === 6) one("mask", "Sobota, prostor na masku.");
      if (!(active && active.type === "cream")) {
        one("cream", rich ? (c.cold ? "Je zima, pleť potřebuje víc tuku." : c.windy ? "Fouká, chraň bariéru." : c.dry ? "Suchý vzduch bere vlhkost." : "Suchá pleť.") : c.hot || c.humid ? "Teplo, stačí lehká vrstva." : "");
      }
      if (part === "pm" && (skin === "dry" || c.cold) && skin !== "oily") one("oil", "Poslední vrstva, uzamkne vlhkost.");
      if ((part === "am" && c.cold && c.windy) || (part === "pm" && harsh)) one("balm", "Na místa, která štípou.");
      if (part === "am") one("spf", c.uvHigh ? `UV ${w.uv}: bez něj nevycházej. Venku po 2 hodinách obnov.` : `UV ${w.uv} je nízké, i tak ho dej jako poslední krok.`);
      return list;
    };

    // silná látka na večer: retinol má přednost, kyseliny dostanou jiné dny; nikdy obojí naráz
    const due = (filter, auto) => ranked("pm", filter).find((p) => (FREQ_DAYS[p.freq] || auto).includes(weekday));
    const retinol = due(isRetinol, skin === "sensitive" ? [2, 5] : [2, 5, 0]);
    const acid = due((p) => isAcid(p) && !isRetinol(p), skin === "sensitive" ? [0] : [1, 4]);
    let active = retinol || acid || null;
    if (active && harsh) { notes.push("Dnes vynech kyseliny i retinol, počasí dráždí pleť dost samo."); active = null; }
    if (profile.pregnant && all.some((p) => isRetinol(p) && !p.paused)) notes.push("Retinol jsem vyřadila. Ostatní aktivní látky si ověř u lékaře nebo lékárníka.");
    const old = all.filter((p) => !p.paused && expired(p, date)).map((p) => p.name);
    if (old.length) notes.push(`Po době spotřeby od otevření: ${old.join(", ")}.`);

    const am = build("am", null), pm = build("pm", active);
    const owns = (type) => usable.some((p) => p.type === type);
    if (!owns("spf")) missing.push(c.uvHigh ? `SPF. Dnes je UV ${w.uv}, bez něj buď ve stínu a zakryj se.` : "SPF na každé ráno.");
    if (!owns("cleanser")) missing.push("Čisticí přípravek.");
    if (!owns("cream")) missing.push("Hydratační krém.");
    return { am, pm, notes, missing };
  }

  const api = { TYPES, ACTIVES, SKIN, CONCERNS, TEXTURES, conditions, upgrade, routine };
  if (typeof module !== "undefined") module.exports = api; else root.PletLogic = api;
})(this);
