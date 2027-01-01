/* Pleť: z počasí a z produktů, které máš doma, složí ranní a večerní rutinu. Bez DOM, dá se testovat v Node. */
(function (root) {
  "use strict";
  const TYPES = [
    ["cleanser", "Čištění"], ["toner", "Tonikum, esence"], ["vitc", "Sérum s vitaminem C"], ["hydra", "Hydratační sérum"], ["niacin", "Niacinamid"],
    ["acid", "Kyseliny (AHA, BHA)"], ["retinol", "Retinol, retinoid"], ["eye", "Oční krém"], ["light", "Lehký krém, gel"], ["rich", "Výživný krém"],
    ["oil", "Pleťový olej"], ["balm", "Ochranný balzám"], ["spf", "Opalovací krém (SPF)"], ["mask", "Maska"],
  ];
  const SKIN = [["normal", "Normální"], ["dry", "Suchá"], ["oily", "Mastná"], ["combo", "Smíšená"], ["sensitive", "Citlivá"]];

  /** Počasí → vlastnosti dne, na které pleť reaguje. */
  function conditions(w) {
    return { cold: w.tmax < 8, hot: w.tmax >= 24, dry: w.humidity < 45 || w.tmax < 3, humid: w.humidity >= 70 && w.tmax >= 20, windy: w.wind >= 35, uvHigh: w.uv >= 3 };
  }

  /** weekday: 0 = neděle. Vrací { am, pm, notes, missing }; krok = { type, name, why }. */
  function routine(products, w, skin, weekday) {
    const c = conditions(w);
    const harsh = c.windy || w.tmax < 0;
    const pick = (type) => products.filter((p) => p.type === type);
    const add = (list, type, why) => { const p = pick(type)[0]; if (p) list.push({ type, name: p.name, why: why || "" }); return Boolean(p); };
    const rich = (c.cold || c.dry || c.windy || skin === "dry") && !(skin === "oily" && !c.cold);
    const cream = (list) => {
      const why = rich ? (c.cold ? "Je zima, pleť potřebuje víc tuku." : c.windy ? "Fouká, krém chrání bariéru." : c.dry ? "Suchý vzduch bere vlhkost." : "Suchá pleť.")
        : (c.hot || c.humid ? "Teplo a vlhko, stačí lehká textura." : "Dnes stačí lehčí krém.");
      const [first, second] = rich ? ["rich", "light"] : ["light", "rich"];
      if (!add(list, first, why)) add(list, second, rich ? "Výživný nemáš, přidej silnější vrstvu." : "Lehký nemáš, nanes jen tenkou vrstvu.");
    };

    const am = [], pm = [], notes = [], missing = [];
    add(am, "cleanser", skin === "dry" || skin === "sensitive" ? "Ráno jen jemně, případně jen vodou." : "");
    add(am, "toner");
    add(am, "vitc", c.uvHigh ? "Antioxidant, který doplní SPF." : "");
    if (c.dry || skin === "dry") add(am, "hydra", "Nanes na vlhkou pleť a hned překryj krémem.");
    if (skin === "oily" || skin === "combo" || c.humid) add(am, "niacin", "Pomáhá s mazem.");
    add(am, "eye");
    cream(am);
    if (c.cold && c.windy) add(am, "balm", "Na tváře, nos a rty.");
    add(am, "spf", c.uvHigh ? `UV ${w.uv}: bez něj nevycházej. Venku po 2 hodinách obnov.` : `UV ${w.uv} je nízké. Jako poslední krok ho dej i tak, hlavně při kyselinách a retinolu.`);

    add(pm, "cleanser", "Smyj SPF a špínu z celého dne.");
    add(pm, "toner");
    // kyseliny a retinol nikdy ve stejný večer
    const plan = skin === "sensitive" ? { retinol: [2, 5], acid: [0] } : { retinol: [2, 5, 0], acid: [1, 4] };
    const active = plan.retinol.includes(weekday) ? "retinol" : plan.acid.includes(weekday) ? "acid" : "";
    let used = false;
    if (active && pick(active).length) {
      if (harsh || (skin === "sensitive" && (c.cold || c.dry))) notes.push("Dnes vynech kyseliny i retinol, počasí dráždí pleť dost samo.");
      else used = add(pm, active, active === "retinol" ? "Jen hrášek na suchou pleť. V těhotenství a při kojení ho nepoužívej." : "Tenká vrstva. Retinol dnes vynech.");
    }
    if (!used) add(pm, "hydra", "Večer bez aktivních látek, jen doplň vodu.");
    if (skin === "oily" || skin === "combo") add(pm, "niacin");
    add(pm, "eye");
    if (weekday === 6 && !used) add(pm, "mask", "Sobota, prostor na masku.");
    cream(pm);
    if (skin === "dry" || c.cold) add(pm, "oil", "Poslední vrstva, uzamkne vlhkost.");
    if (harsh) add(pm, "balm", "Na místa, která štípou.");

    if (!pick("spf").length) missing.push(c.uvHigh ? `SPF. Dnes je UV ${w.uv}, bez něj buď ve stínu a zakryj se.` : "SPF na každé ráno.");
    if (!pick("cleanser").length) missing.push("Čisticí přípravek.");
    if (!pick("light").length && !pick("rich").length) missing.push("Hydratační krém.");
    return { am, pm, notes, missing };
  }

  const api = { TYPES, SKIN, conditions, routine };
  if (typeof module !== "undefined") module.exports = api; else root.PletLogic = api;
})(this);
