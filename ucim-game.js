/* Učení: hra nad tím, co už víme. Bez DOM, jde spustit v Node.
   Nic se neukládá kromě plan.hit (dny se splněnou dávkou); zbytek se spočítá ze stromu a plánu.
   Schválně tu není série, která by se po vynechaném dni shodila na nulu. */
(function (root) {
  "use strict";
  const RANKS = [[0, "Tábořiště"], [3, "Osada"], [8, "Vesnice"], [16, "Městečko"], [28, "Město"]];
  const leaves = (n) => (n.c && n.c.length ? n.c.flatMap(leaves) : [n]);
  const full = (n) => leaves(n).every((x) => x.d);

  const bonus = (done, plan) => Math.floor(done / 5) + 3 * Object.keys((plan && plan.hit) || {}).length;
  function rank(buildings) {
    let i = 0;
    while (i + 1 < RANKS.length && buildings >= RANKS[i + 1][0]) i++;
    const next = RANKS[i + 1];
    return { level: i + 1, name: RANKS[i][1], next: next ? next[1] : null, missing: next ? next[0] - buildings : 0 };
  }
  function medals(map) {
    const all = map.tree.flatMap(leaves), done = all.filter((x) => x.d).length, plan = map.plan || {};
    const log = plan.log || {}, hit = plan.hit || {}, days = Object.keys(log).sort();
    const gap = (a, b) => (new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5 > 1;
    const list = [];
    const add = (id, sign, hue, name, how, have, need) => list.push({ id, sign, hue, name, how, have: Math.min(have, need), need, got: need > 0 && have >= need });
    add("first", "1", 174, "První krok", "Spočítej první úlohu", done, 1);
    for (const [n, hue, name] of [[10, 210, "Desítka"], [25, 262, "Rozjezd"], [50, 300, "Padesátka"], [100, 338, "Stovka"]]) if (all.length >= n) add("n" + n, String(n), hue, name, `Spočítej ${n} úloh`, done, n);
    add("half", "½", 28, "Za půlkou", "Polovina předmětu", done, Math.ceil(all.length / 2));
    add("day", "✓", 130, "Denní kruh", "Splň celou denní dávku", Object.keys(hit).length, 1);
    add("over", "+", 48, "Nad plán", "Udělej víc než denní dávku", days.filter((d) => hit[d] && log[d] > hit[d]).length, 1);
    add("five", "5", 196, "Pět dní u stolu", "Počítej v pěti různých dnech", days.length, 5);
    add("back", "↻", 320, "Zpátky ve hře", "Vrať se po vynechaném dni", days.filter((d, i) => i && gap(days[i - 1], d)).length, 1);
    add("chapter", "★", 45, "Celá kapitola", "Dokonči jednu kapitolu", map.tree.filter((n) => n.c.length && full(n)).length, 1);
    const mocks = map.tree.filter((n) => /nanečisto/i.test(n.t)).flatMap((n) => n.c).filter((n) => n.c.length);
    if (mocks.length) add("mock", "A", 8, "Státnice nanečisto", "Dej celou jednu písemku", mocks.filter(full).length, 1);
    add("builder", "⌂", 100, "Stavitel", "Postav 10 staveb", (map.village || []).length, 10);
    add("all", "♛", 280, "Hotovo", "Celý předmět", done, all.length);
    return list;
  }
  /** Zapíše splněný den. `v` je výsledek UcimPlan.view. Vrací true, když se plán změnil. */
  function mark(plan, v, date) {
    const hit = plan.hit || (plan.hit = {});
    if (!hit[date] && v.quota > 0 && v.done >= v.quota) { hit[date] = v.quota; return true; }
    if (hit[date] && v.done < hit[date]) { delete hit[date]; return true; }
    return false;
  }

  const api = { RANKS, bonus, rank, medals, mark };
  if (typeof module !== "undefined") module.exports = api; else root.UcimGame = api;
})(this);
