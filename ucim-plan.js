/* Učení: plán do zkoušky. Bez DOM, jde spustit v Node.
   plan = { exam: "RRRR-MM-DD", start, reserve: dny na nanečisto, off: [dny volna], log: { den: kolik se odškrtlo },
            today: { date, before: hotových na začátku dne, q: dávka, keys: [úlohy na dnešek] } }
   Nic se nekumuluje jako dluh: každý den se zbytek znovu rozdělí mezi zbývající dny.
   Druh kapitoly podle názvu: „… nanečisto …“ patří na poslední dny, „Navíc …“ přijde až po všem ostatním. */
(function (root) {
  "use strict";
  const kind = (t) => (/nanečisto/i.test(t) ? "final" : /^navíc/i.test(t) ? "extra" : "core");
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const next = (s) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + 1); return iso(d); };

  function items(tree) {
    const out = [];
    const walk = (n, path, sec) => {
      const key = path + ">" + n.t;
      if (n.c && n.c.length) n.c.forEach((x) => walk(x, key, sec));
      else out.push({ node: n, key, sec, kind: kind(tree[sec].t), group: path.split(">").pop() || n.t });
    };
    tree.forEach((n, i) => walk(n, "", i));
    return out;
  }
  /* Kapitoly se střídají: bere se z té, které poměrně zbývá nejvíc. */
  function mix(list, all) {
    const bySec = new Map();
    for (const x of list) (bySec.get(x.sec) || bySec.set(x.sec, []).get(x.sec)).push(x);
    const size = new Map();
    for (const x of all) size.set(x.sec, (size.get(x.sec) || 0) + 1);
    const out = [];
    while (out.length < list.length) {
      let best = null, score = 0;
      for (const [s, q] of bySec) if (q.length / size.get(s) > score) { best = q; score = q.length / size.get(s); }
      out.push(best.shift());
    }
    return out;
  }
  /* Studijní dny od `from` do dne před zkouškou a kolik z nich patří na konec nanečisto. */
  function calendar(plan, from, hasFinal) {
    const off = new Set(plan.off || []), days = [];
    for (let d = from, i = 0; d < plan.exam && i < 400; d = next(d), i++) if (!off.has(d)) days.push(d);
    const want = hasFinal ? Math.max(0, plan.reserve ?? 3) : 0;
    const all = [];
    for (let d = plan.start && plan.start < from ? plan.start : from, i = 0; d < plan.exam && i < 400; d = next(d), i++) if (!off.has(d)) all.push(d);
    const n = Math.min(want, Math.floor(all.length / 2));
    return { days, finals: new Set(all.slice(all.length - n)) };
  }
  /* Kolik z čeho na den `date`, když zbývá `left` úloh a studijní dny jsou `days`. */
  function share(left, days, finals) {
    const date = days[0], q = { core: 0, final: 0, extra: 0 };
    if (!date) return q;
    const coreDays = days.filter((d) => !finals.has(d)).length;
    if (finals.has(date) || !coreDays) {
      q.core = Math.ceil(left.core / days.length); q.final = Math.ceil(left.final / days.length);
    } else if (left.core) q.core = Math.ceil(left.core / coreDays);
    else q.final = Math.ceil(left.final / days.length);
    if (!left.core && !left.final) q.extra = Math.ceil(left.extra / days.length);
    return q;
  }
  const tally = (list) => list.reduce((s, x) => (s[x.kind]++, s), { core: 0, final: 0, extra: 0 });

  function pick(all, q, skip) {
    const open = all.filter((x) => !x.node.d && !skip.has(x.key));
    const of = (k) => open.filter((x) => x.kind === k);
    return [...mix(of("core"), all).slice(0, q.core), ...of("final").slice(0, q.final), ...of("extra").slice(0, q.extra)];
  }

  /** Stav na dnešek. Doplní plan.today a plan.log; `changed` říká, že je co uložit. */
  function view(tree, plan, date) {
    const was = JSON.stringify(plan);
    const all = items(tree), byKey = new Map(all.map((x) => [x.key, x]));
    const done = all.filter((x) => x.node.d).length;
    plan.start = plan.start && plan.start < date ? plan.start : date;
    plan.log = plan.log || {};
    if (!plan.today || plan.today.date !== date) plan.today = { date, before: done, keys: null };
    const t = plan.today;
    t.seen = (t.seen || []).concat(t.keys || []);
    t.seen = [...new Set(t.seen)];
    const doneToday = Math.max(0, done - t.before);
    const open = all.filter((x) => !x.node.d);
    const hasFinal = all.some((x) => x.kind === "final");
    const { days, finals } = calendar(plan, date, hasFinal);
    const off = date < plan.exam && days[0] !== date;
    if (t.keys === null) {
      // dávka se počítá z toho, co zbývalo ráno (včetně dnes už hotových)
      const kept = t.seen.filter((k) => byKey.get(k)?.node.d).slice(0, doneToday);
      const morning = open.concat(kept.map((k) => byKey.get(k)));
      const q = off ? { core: 0, final: 0, extra: 0 } : share(tally(morning), days, finals);
      const want = q.core + q.final + q.extra;
      let rest = Math.max(0, want - doneToday);
      const fresh = pick(all, q, new Set(kept)).filter(() => rest-- > 0);
      t.q = Math.max(want ? Math.min(want, doneToday) : 0, kept.length) + fresh.length;
      t.keys = kept.concat(fresh.map((x) => x.key));
    }
    if (doneToday) plan.log[date] = doneToday; else delete plan.log[date];
    const list = t.keys.map((k) => byKey.get(k)).filter(Boolean);
    const quota = off ? 0 : t.q;
    // zítřek: když dnešní dávku dokončím × když už dnes nic dalšího neudělám
    const later = days.filter((d) => d > date);
    const amount = (left) => { const q = share(left, later, finals); return q.core + q.final + q.extra; };
    const after = tally(open.filter((x) => !t.keys.includes(x.key)));
    return {
      list, quota, done: doneToday, off, over: date >= plan.exam,
      days: Math.round((new Date(plan.exam + "T12:00:00") - new Date(date + "T12:00:00")) / 864e5),
      finalFrom: [...finals].sort()[0] || null,
      ifDone: later.length ? amount(after) : 0, ifNot: later.length ? amount(tally(open)) : 0,
      changed: JSON.stringify(plan) !== was,
    };
  }
  /** Přidá na dnešek další úlohy nad dávku. */
  function more(tree, plan, n) {
    const all = items(tree), have = new Set(plan.today.keys);
    let add = pick(all, { core: n, final: 0, extra: 0 }, have);
    for (const k of ["final", "extra"]) if (add.length < n) add = add.concat(pick(all, { core: 0, final: 0, extra: 0, [k]: n - add.length }, have));
    plan.today.keys.push(...add.map((x) => x.key));
    plan.today.q += add.length;
    return add.length;
  }
  /* Po změně data, volna nebo materiálu se dnešní výběr sestaví znovu (počítadlo dne zůstane). */
  const reset = (plan) => { if (plan && plan.today) plan.today.keys = null; };
  /** Kalendář od začátku plánu do zkoušky. */
  function strip(plan, from) {
    const out = [], off = new Set(plan.off || []);
    for (let d = plan.start && plan.start < from ? plan.start : from, i = 0; d <= plan.exam && i < 400; d = next(d), i++)
      out.push({ date: d, off: off.has(d), past: d < from, today: d === from, exam: d === plan.exam, done: (plan.log || {})[d] || 0 });
    return out;
  }

  const api = { items, view, more, reset, strip, kind, iso, next };
  if (typeof module !== "undefined") module.exports = api; else root.UcimPlan = api;
})(this);
