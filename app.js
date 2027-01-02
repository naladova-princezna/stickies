(() => {
  "use strict";

  const Plan = window.Plan;

  /* =====================================================================
     Konstanty
     ===================================================================== */
  const COLORS = ["violet", "teal", "pink", "amber", "blue", "lime"];
  const COLOR_NAMES = { violet: "Fialová", teal: "Tyrkysová", pink: "Růžová", amber: "Oranžová", blue: "Modrá", lime: "Zelená" };
  const DEFAULT_CATS = [["Práce", "violet"], ["Studium", "teal"], ["Domácnost", "amber"], ["Osobní", "pink"]];
  const EST_DEFAULT = { light: 15, medium: 45, hard: 90 };
  const EST_OPTS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
  const EFFORTS = ["light", "medium", "hard"];
  const EFFORT_LABEL = { light: "Lehký", medium: "Střední", hard: "Náročný" };
  /* Skupiny lístků v zásobníku: co hoří, co je priorita a co počká */
  const LANES = ["fire", "doing", "wait", "block"];
  const normLane = (l) => (l === "prio" ? "fire" : LANES.includes(l) ? l : "wait");   // dřívější skupina Priorita je teď součástí Hoří
  const LANE_LABEL = { fire: "Hoří", doing: "V procesu", block: "Zablokováno", wait: "Počká" };
  const LANE_HINT = { fire: "Blíží se termín nebo je to priorita.", doing: "Na tom právě pracuješ nebo je to rozdělané.", block: "Důležité, ale teď na tom nejde nic dělat (čekáš na někoho nebo na něco).", wait: "Může chvíli počkat, nic se neděje." };
  const laneOf = (t) => normLane(t.lane);
  const STATUSES = ["today", "backlog", "done"];
  const TOMBSTONE_DAYS = 60;
  const SAVE_DELAY = 1500;
  const POLL_MS = 45000;
  const STEP_TEMPLATE = [
    "Ujasnit si, jak vypadá hotový výsledek",
    "Připravit podklady a pracovní místo",
    "Udělat první krok (do 25 minut)",
    "Zkontrolovat a dokončit",
  ];
  const NS = "http://www.w3.org/2000/svg";
  const EPOCH = "1970-01-01T00:00:00.000Z";

  const K = { session: "stickies:session", pref: "stickies:pref", v2: "stickies:v2:local:cache" };
  let USER = null;                 // přihlášený uživatel (null = režim bez přihlášení)
  function setNamespace(user) {
    USER = user;
    const p = user ? `stickies:v3:u:${user}:` : "stickies:v3:";
    K.study = p + "study"; K.data = p + "data"; K.meta = p + "meta"; K.gh = p + "gh"; K.seeded = p + "seeded"; K.lastcat = p + "lastcat";
  }
  setNamespace(null);

  /* =====================================================================
     Pomocné funkce
     ===================================================================== */
  const $ = (id) => document.getElementById(id);
  const qa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const byPos = (a, b) => a.pos - b.pos;
  const nowIso = () => new Date().toISOString();
  const isMobile = () => window.matchMedia("(max-width: 860px)").matches;
  const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const x = [...b].map((v) => v.toString(16).padStart(2, "0")).join("");
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  }

  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const isToday = (iso) => Boolean(iso) && dayKey(new Date(iso)) === dayKey();
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
  const fmtDate = (iso) => new Date(iso).toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric" });

  /* Česká čísla: 1 náročný, 2–4 náročné, 5+ náročných */
  const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

  const store = {
    get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* plné úložiště apod. */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* nic */ } },
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }

  function icon(name) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("class", "i");
    s.setAttribute("aria-hidden", "true");
    const u = document.createElementNS(NS, "use");
    u.setAttribute("href", "#i-" + name);
    s.append(u);
    return s;
  }

  function iconBtn(name, label, fn, k) {
    return h("button", {
      class: "icon-btn", type: "button", "aria-label": label, title: label, "data-k": k,
      on: { click: (e) => { e.stopPropagation(); fn(); } },
    }, icon(name));
  }

  /** Deterministický zápis (seřazené klíče) pro porovnání obsahu. */
  function stable(o) {
    if (Array.isArray(o)) return "[" + o.map(stable).join(",") + "]";
    if (o && typeof o === "object") return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
    return JSON.stringify(o === undefined ? null : o);
  }

  /* =====================================================================
     Datový model
     ===================================================================== */
  function nCat(c) {
    const o = {
      id: String(c.id),
      name: String(c.name || "Bez názvu").slice(0, 40),
      color: COLORS.includes(c.color) ? c.color : "violet",
      pos: Number(c.pos) || 0,
      updated_at: c.updated_at || EPOCH,
    };
    if (c.deleted) o.deleted = true;
    return o;
  }

  function nTask(t) {
    const o = {
      id: String(t.id),
      category_id: String(t.category_id || ""),
      text: String(t.text || "").slice(0, 200),
      status: STATUSES.includes(t.status) ? t.status : "backlog",
      done_at: t.done_at || null,
      pos: Number(t.pos) || 0,
      effort: EFFORTS.includes(t.effort) ? t.effort : "medium",
      lane: normLane(t.lane),
      steps: (Array.isArray(t.steps) ? t.steps : [])
        .filter((s) => s && String(s.text || "").trim())
        .map((s) => ({ id: String(s.id || uuid()), text: String(s.text).slice(0, 200), done: Boolean(s.done) })),
      updated_at: t.updated_at || EPOCH,
    };
    if (Number(t.est) >= 5) o.est = Math.min(600, Math.round(Number(t.est) / 5) * 5);
    if (t.link && t.link.r) o.link = { s: String(t.link.s || ""), r: String(t.link.r), x: String(t.link.x || ""), c: String(t.link.c || ""), d: Boolean(t.link.d) };
    if (/^\d{4}-\d{2}-\d{2}$/.test(t.week || "")) o.week = t.week;
    if (t.plan && /^\d{4}-\d{2}-\d{2}$/.test(t.plan.d || "")) {
      const ps = Math.max(0, Math.min(1425, Math.round(Number(t.plan.s) / 5) * 5)), pm = Math.max(15, Math.min(720, Math.round(Number(t.plan.m) / 5) * 5));
      if (Number.isFinite(ps) && Number.isFinite(pm)) o.plan = { d: t.plan.d, s: ps, m: pm };
    }
    if (t.routine_id) { o.routine_id = String(t.routine_id); o.routine_item = String(t.routine_item || ""); }
    if (t.let_go) { o.let_go = true; if (t.let_at) o.let_at = String(t.let_at); }   // puštěno z hlavy (zobrazení Kapacita)
    if (t.worry) o.worry = true;                      // „hlučná myšlenka“, ne úkol
    if (/^\d{4}-\d{2}-\d{2}$/.test(t.back || "")) o.back = t.back;   // den, kdy se odložená věc sama vrátí
    if (t.now && /^\d{4}-\d{2}-\d{2}$/.test(t.now.d || "")) o.now = { d: t.now.d, n: Number(t.now.n) || 0 };   // pořadí v dnešním plánu na obrazovce Teď
    if (/^\d{4}-\d{2}-\d{2}$/.test(t.skip || "")) o.skip = t.skip;   // „Nejde to“: dnes už nenabízet
    if (/^\d{4}-\d{2}-\d{2}$/.test(t.kept || "")) o.kept = t.kept;   // den úklidu, kdy věc dostala „Nechat“
    if (t.deleted) o.deleted = true;
    return o;
  }

  function nRoutine(r) {
    const o = {
      id: String(r.id),
      category_id: String(r.category_id || ""),
      name: String(r.name || "Rutina").slice(0, 60),
      items: (Array.isArray(r.items) ? r.items : [])
        .filter((i) => i && String(i.text || "").trim())
        .map((i) => ({ id: String(i.id || uuid()), text: String(i.text).slice(0, 200) })),
      effort: EFFORTS.includes(r.effort) ? r.effort : "medium",
      every_days: Math.max(0, Math.min(365, Math.round(Number(r.every_days) || 0))),
      last_added: r.last_added ? String(r.last_added) : null,
      snooze: r.snooze ? String(r.snooze) : null,
      pos: Number(r.pos) || 0,
      updated_at: r.updated_at || EPOCH,
    };
    if (r.deleted) o.deleted = true;
    return o;
  }

  /** Záznam jednoho dne: id je samo datum, takže z každého dne existuje nejvýš jeden záznam. */
  function nDayRec(d) {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ""))) return null;
    const c = (v, def) => (Number.isFinite(+v) ? Math.max(0, Math.min(100, Math.round(+v))) : def);
    const o = { id: String(d.date), date: String(d.date), energy: c(d.energy, 60), load: c(d.load, 40), set: d.set !== false, updated_at: d.updated_at || EPOCH };
    if (d.cycle_start) o.cycle_start = true;
    if (d.deleted) o.deleted = true;
    return o;
  }

  /* Kolekce mind: staré starosti (kind "worry"), cíle ve Směru (kind "goal") a sny na vision boardu (kind "vision"). */
  function nMind(x) {
    if (!x || !x.id || !["worry", "goal", "vision", "calendar"].includes(x.kind)) return null;
    const o = { id: String(x.id), kind: x.kind, text: String(x.text || "").slice(0, 200), pos: Number(x.pos) || 0, updated_at: x.updated_at || EPOCH };
    if (x.kind === "goal") o.next = String(x.next || "").slice(0, 200);
    if (x.kind === "vision") {
      o.next = String(x.next || "").slice(0, 200);
      if (typeof x.img === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x.img) && x.img.length <= 450000) o.img = x.img;
      if (x.done) o.done = true;
    }
    if (x.kind === "calendar") {
      const u = String(x.url || "").trim();
      o.url = /^(https|webcals?):\/\//i.test(u) && u.length <= 800 ? u : "";
      o.color = CAL_COLORS.includes(x.color) ? x.color : CAL_COLORS[0];
      if (x.off) o.off = true;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(x.back || "")) o.back = x.back;
    if (x.deleted) o.deleted = true;
    return o;
  }
  const CAL_COLORS = ["#4a7fb5", "#b5654a", "#7a5aa8", "#3d8b6e", "#b08a2e", "#a8527a"];

  /* Studium je pro hostitele jeden záznam; jeho obsah řeší stránka Studium (studium.js). */
  const studyStr = (o) => { const c = { ...o }; delete c.updated_at; delete c.deleted; return stable(c); };
  const studyMark = new WeakMap();      // objekt studia → obsah, jak je uložený (pro zjištění změn)
  function nStudy(x) {
    const o = x.deleted ? { id: String(x.id), deleted: true } : { ...x, id: String(x.id) };
    o.updated_at = x.updated_at || EPOCH;
    studyMark.set(o, studyStr(o));
    return o;
  }

  /* Kariéra: cíl (jeden záznam id "goal") a kurzy. Peníze v celých Kč. */
  const CAREER_STATUS = ["prep", "plan", "idea", "done"];
  const PREP_UNITS = ["h", "d", "w", "m"];
  const CAREER_PRIO = ["must", "should", "nice"];
  const money = (v) => (Number.isFinite(+v) ? Math.max(0, Math.min(10000000, Math.round(+v))) : 0);
  function nCareer(x) {
    if (!x || !x.id) return null;
    const o = x.id === "goal"
      ? { id: "goal", kind: "goal", text: String(x.text || "").slice(0, 400), updated_at: x.updated_at || EPOCH }
      : {
          id: String(x.id), kind: "course",
          name: String(x.name || "Kurz").slice(0, 80),
          provider: String(x.provider || "").slice(0, 80),
          url: /^https?:\/\//i.test(String(x.url || "")) ? String(x.url).slice(0, 300) : "",
          price: money(x.price), paid: money(x.paid), saved: money(x.saved),
          prep_n: Number.isFinite(+x.prep_n) ? Math.max(0, Math.min(999, Math.round(+x.prep_n))) : 0,
          prep_unit: PREP_UNITS.includes(x.prep_unit) ? x.prep_unit : "w",
          status: CAREER_STATUS.includes(x.status) ? x.status : "plan",
          prio: CAREER_PRIO.includes(x.prio) ? x.prio : "should",
          next: String(x.next || "").slice(0, 200),
          note: String(x.note || "").slice(0, 1000),
          pos: Number(x.pos) || 0,
          updated_at: x.updated_at || EPOCH,
        };
    if (x.deleted) o.deleted = true;
    return o;
  }

  function normalize(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const cats = (Array.isArray(r.categories) ? r.categories : []).filter((x) => x && x.id).map(nCat);
    const tasks = (Array.isArray(r.tasks) ? r.tasks : []).filter((x) => x && x.id).map(nTask);
    const routines = (Array.isArray(r.routines) ? r.routines : []).filter((x) => x && x.id).map(nRoutine);
    const map = new Map();
    for (const x of (Array.isArray(r.days) ? r.days : []).map(nDayRec).filter(Boolean)) map.set(x.id, x);
    const legacy = nDayRec(r.day);                       // starší verze ukládaly jen dnešek
    if (legacy && legacy.set && !map.has(legacy.id)) map.set(legacy.id, legacy);
    const studies = (Array.isArray(r.studies) ? r.studies : []).filter((x) => x && x.id).map(nStudy);
    const career = (Array.isArray(r.career) ? r.career : []).map(nCareer).filter(Boolean);
    const mind = (Array.isArray(r.mind) ? r.mind : []).map(nMind).filter(Boolean);
    return { categories: cats, tasks, routines, days: [...map.values()], studies, career, mind };
  }

  const canon = (s) => stable({
    c: [...s.categories].sort((a, b) => (a.id < b.id ? -1 : 1)),
    t: [...s.tasks].sort((a, b) => (a.id < b.id ? -1 : 1)),
    r: [...(s.routines || [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
    d: [...(s.days || [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
    s: [...(s.studies || [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
    k: [...(s.career || [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
    m: [...(s.mind || [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
  });

  function pickNewer(x, y) {
    if (!x) return y;
    if (!y) return x;
    const dx = Date.parse(x.updated_at) || 0, dy = Date.parse(y.updated_at) || 0;
    if (dy > dx) return y;
    if (dx > dy) return x;
    return stable(y) > stable(x) ? y : x;       // shoda času: určitý, na zařízení nezávislý výsledek
  }

  function mergeLists(la, lb) {
    const m = new Map(la.map((x) => [x.id, x]));
    for (const y of lb) m.set(y.id, pickNewer(m.get(y.id), y));
    return [...m.values()];
  }

  /** Sloučí dva stavy po záznamech podle nejnovějšího updated_at. */
  function merge(a, b) {
    const cats = mergeLists(a.categories, b.categories);
    const tasks = mergeLists(a.tasks, b.tasks);
    const routines = mergeLists(a.routines || [], b.routines || []);
    const days = mergeLists(a.days || [], b.days || []);
    const studies = mergeLists(a.studies || [], b.studies || []);
    const career = mergeLists(a.career || [], b.career || []);
    const mind = mergeLists(a.mind || [], b.mind || []);
    const alive = new Set(cats.filter((c) => !c.deleted).map((c) => c.id));
    const now = nowIso();
    for (const r of routines) {
      if (!r.deleted && !alive.has(r.category_id)) { r.deleted = true; r.updated_at = now; }
    }
    for (const t of tasks) {
      if (!t.deleted && !alive.has(t.category_id)) { t.deleted = true; t.updated_at = now; }  // osiřelé úkoly
    }
    const limit = Date.now() - TOMBSTONE_DAYS * 864e5;
    const fresh = (x) => !(x.deleted && (Date.parse(x.updated_at) || 0) < limit);
    return { categories: cats.filter(fresh), tasks: tasks.filter(fresh), routines: routines.filter(fresh), days: days.filter(fresh), studies: studies.filter(fresh), career: career.filter(fresh), mind: mind.filter(fresh) };
  }

  /** Změněným záznamům nastaví updated_at. */
  function touch(prev, next) {
    const now = nowIso();
    const strip = (o) => { const c = { ...o }; delete c.updated_at; return stable(c); };
    for (const key of ["categories", "tasks", "routines", "days", "studies", "career", "mind"]) {
      const pm = new Map((prev[key] || []).map((x) => [x.id, strip(x)]));
      for (const x of next[key] || []) if (pm.get(x.id) !== strip(x)) x.updated_at = now;
    }
  }

  /* =====================================================================
     Stav, uložení
     ===================================================================== */
  let state = { categories: [], tasks: [], routines: [], days: [], studies: [], career: [], mind: [] };
  let meta = { sha: null, dirty: false };
  let gh = null;                    // {repo, token, path, branch}
  let version = 0;                  // počítadlo lokálních změn

  const liveCats = () => state.categories.filter((c) => !c.deleted).sort(byPos);
  const liveTasks = () => state.tasks.filter((t) => !t.deleted && !t.let_go);
  const catById = (id) => liveCats().find((c) => c.id === id);
  const taskById = (id) => liveTasks().find((t) => t.id === id);
  const estOf = (t) => t.est || EST_DEFAULT[t.effort] || 45;
  const fmtDur = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
  const todayOpen = () => liveTasks().filter((t) => t.status === "today").sort(byPos);
  const doneToday = () => liveTasks().filter((t) => t.status === "done" && isToday(t.done_at)).sort((a, b) => new Date(b.done_at) - new Date(a.done_at));
  const backlogOf = (cid) => liveTasks().filter((t) => t.status === "backlog" && t.category_id === cid).sort(byPos);

  function persist() {
    store.set(K.data, state);
    store.set(K.meta, meta);
  }

  function loadLocal() {
    let raw = store.get(K.data, null);
    let migrated = false;
    if (!raw) {
      const v2 = store.get(K.v2, null);
      if (v2 && Array.isArray(v2.tasks)) { raw = v2; migrated = true; }
    }
    state = normalize(raw || {});
    meta = Object.assign({ sha: null, dirty: false }, store.get(K.meta, {}));
    if (!USER) gh = null;
    if (migrated) { store.set(K.seeded, true); persist(); }
  }

  const needsSeed = () => !state.categories.length && !state.tasks.length && !store.get(K.seeded, false) && !gh;
  function seedDefaults() {
    store.set(K.seeded, true);
    commit((s) => {
      const t0 = Date.now();
      DEFAULT_CATS.forEach(([name, color], i) => s.categories.push({ id: uuid(), name, color, pos: t0 + i, updated_at: nowIso() }));
    });
  }

  /** Jediné místo, kudy procházejí změny dat. Volitelně nabídne „Zpět“. */
  function commit(mutate, msg, opts = {}) {
    const before = clone(state);
    mutate(state);
    touch(before, state);
    reconcileStudyLinks();
    version++;
    meta.dirty = true;
    persist();
    render();
    scheduleSave();
    if (msg) {
      toast(msg, {
        undo: () => {
          const cur = state;
          state = clone(before);
          touch(cur, state);
          reconcileStudyLinks();
          version++;
          meta.dirty = true;
          persist();
          render();
          scheduleSave();
        },
        action: opts.action,
        ms: opts.ms,
      });
    }
  }

  /* =====================================================================
     Úložiště: Supabase (přihlášení + řádek s daty chráněný Row Level Security)
     ===================================================================== */
  const SYNC = {
    local:   ["Jen v tomto zařízení", "warn", "Lokálně"],
    pending: ["Čeká na uložení", "busy", "Ukládání"],
    saving:  ["Ukládám…", "busy", "Ukládám"],
    ok:      ["Uloženo v cloudu", "ok", "Uloženo"],
    offline: ["Offline · uloží se později", "warn", "Offline"],
    error:   ["Chyba · zkouším znovu", "bad", "Chyba"],
    auth:    ["Přihlášení vypršelo", "bad", "Přihlásit"],
  };
  let syncKind = "local", syncDetail = "";

  function setSync(kind, detail = "") {
    syncKind = kind; syncDetail = detail;
    const [txt, cls, short] = SYNC[kind];
    for (const [btn, t, s] of [[$("sync"), $("sync-text"), txt], [$("sync-mini"), $("sync-mini-text"), short]]) {
      btn.className = btn.className.replace(/\b(ok|warn|bad|busy)\b/g, "").trim() + " " + cls;
      t.textContent = s;
    }
    renderStoreStatus();
  }

  const CloudError = window.StickiesCloud ? window.StickiesCloud.CloudError : class extends Error {};

  async function ghGetFile() {
    const row = await window.StickiesCloud.getDoc();
    if (!row) return null;
    if (!row.data || typeof row.data !== "object" || Array.isArray(row.data)) throw new Error("Data v cloudu nemají očekávaný tvar. Nepřepisuji je.");
    return { sha: row.rev, data: normalize(row.data) };
  }

  async function ghPutFile(snapshot, rev) {
    const res = await window.StickiesCloud.putDoc({ app: "stickies", v: 3, saved_at: nowIso(), ...snapshot }, rev == null ? null : rev);
    return res.conflict ? { conflict: true } : { sha: res.rev };
  }

  let saveTimer = null, retryTimer = null, syncing = false, again = false;

  function scheduleSave(delay = SAVE_DELAY) {
    if (!gh) return;
    clearTimeout(saveTimer);
    setSync(navigator.onLine ? "pending" : "offline");
    saveTimer = setTimeout(sync, delay);
  }

  let synced = false;   // plán dne se sestaví až po prvním stažení dat z cloudu

  async function sync() {
    if (!gh) return;
    if (syncing) { again = true; return; }
    if (!navigator.onLine) { setSync("offline"); return; }
    syncing = true;
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    setSync("saving");
    try {
      let settled = false;
      for (let i = 0; i < 4 && !settled; i++) {
        const remote = await ghGetFile();
        if (!remote && !state.categories.length && !state.tasks.length) {
          // nový uživatel bez dat v repozitáři: výchozí kategorie
          store.set(K.seeded, true);
          const t0 = Date.now();
          DEFAULT_CATS.forEach(([name, color], i) => state.categories.push({ id: uuid(), name, color, pos: t0 + i, updated_at: nowIso() }));
          version++; persist(); render();
        }
        // Od teď synchronně: sloučit s aktuálním stavem (uživatel mohl mezitím něco změnit).
        let merged = remote ? merge(state, remote.data) : state;
        if (canon(merged) !== canon(state)) { state = merged; version++; persist(); render(); }
        if (reconcileStudyLinks()) { version++; persist(); render(); }
        merged = state;
        const snapVer = version;
        const same = remote && canon(merged) === canon(remote.data);
        if (same) {
          meta.sha = remote.sha;
          if (snapVer === version) meta.dirty = false;
          settled = true;
        } else {
          const res = await ghPutFile({ categories: merged.categories, tasks: merged.tasks, routines: merged.routines || [], days: merged.days || [], studies: merged.studies || [], career: merged.career || [], mind: merged.mind || [] }, remote ? remote.sha : null);
          if (res.conflict) continue;
          meta.sha = res.sha;
          if (snapVer === version) meta.dirty = false;
          settled = true;
        }
      }
      if (!settled) throw new Error("Soubor se mezitím měnil z jiného zařízení. Zkusím to znovu.");
      persist();
      if (!synced) { synced = true; if (ROUTE.name === "ted") render(); }
      if (meta.dirty) scheduleSave(); else setSync("ok");
    } catch (err) {
      console.warn("[sync]", err);
      if (err instanceof CloudError && (err.status === 401 || err.status === 403)) {
        setSync("auth", "Přihlášení vypršelo. Přihlas se znovu, nic se neztratí.");
        showLogin("Přihlášení vypršelo. Přihlas se znovu, změny na tomto zařízení zůstaly uložené.");
      }
      else { setSync(navigator.onLine ? "error" : "offline", err.message || ""); retryTimer = setTimeout(sync, 20000); }
    } finally {
      syncing = false;
      if (again) { again = false; scheduleSave(300); }
    }
  }

  let lastRefresh = 0;
  function refresh() {
    if (!gh || document.hidden) return;
    if (Date.now() - lastRefresh < 2000) return;
    lastRefresh = Date.now();
    sync();
  }


  /* =====================================================================
     Toast
     ===================================================================== */
  let toastTimer = null;
  function toast(msg, o = {}) {
    $("toast-msg").textContent = msg;
    const u = $("toast-undo"), a = $("toast-action");
    u.hidden = !o.undo;
    u.onclick = o.undo ? () => { hideToast(); o.undo(); } : null;
    a.hidden = !o.action;
    if (o.action) { a.textContent = o.action.label; a.onclick = () => { hideToast(); o.action.fn(); }; }
    else a.onclick = null;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, o.ms || (o.undo || o.action ? 8000 : 4500));
  }
  function hideToast() { $("toast").classList.remove("show"); clearTimeout(toastTimer); }

  /* =====================================================================
     Akce
     ===================================================================== */
  const PRAISE = ["Hotovo.", "Odškrtnuto.", "Jedna věc míň.", "Skvělé, další hotovo.", "Dobrá práce."];

  /** Malá oslava dokončení. Vypíná se v nastavení i podle systému. */
  function celebrate(rect, big) {
    if (reduceMotion()) return;
    const n = big ? 42 : 14;
    const cx = rect.left + (rect.width || 0) / 2, cy = rect.top + (rect.height || 0) / 2;
    const colors = ["#6155f5", "#00c3d0", "#ff2d55", "#ff8d28", "#0088ff", "#34c759"];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = (big ? 140 : 60) + Math.random() * (big ? 220 : 70);
      const s = h("span", { class: "confetti", "aria-hidden": "true" });
      s.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 40}px;--r:${Math.round(Math.random() * 540 - 270)}deg`;
      document.body.append(s);
      setTimeout(() => s.remove(), 1000);
    }
  }


  /* =====================================================================
     Tisk (do tiskárny nebo do PDF): úkoly ze všech kategorií
     ===================================================================== */
  function printNode(root) {
    const old = document.getElementById("print-root"); if (old) old.remove();
    root.id = "print-root";
    document.body.append(root);
    const cleanup = () => { root.remove(); window.removeEventListener("afterprint", cleanup); };
    window.addEventListener("afterprint", cleanup);
    setTimeout(() => window.print(), 80);
  }
  function printTasks(withDone, withSteps) {
    const tasks = liveTasks(), cats = liveCats();
    const root = h("div");
    const stamp = new Date().toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric", year: "numeric" });
    root.append(h("h1", null, "Úkoly"), h("p", { class: "pr-sub" }, `Vytištěno ${stamp}`));
    let count = 0;
    const box = (on) => h("span", { class: "pr-box" + (on ? " pr-on" : ""), "aria-hidden": "true" });
    const row = (t) => {
      const done = t.status === "done";
      const meta = [done ? "hotovo" : t.status === "today" ? "dnes" : null, EFFORT_LABEL[t.effort]].filter(Boolean).join(" · ");
      const li = h("li", { class: done ? "pr-done" : "" },
        h("div", { class: "pr-line" }, box(done), h("span", { class: "pr-text" }, t.text), h("span", { class: "pr-meta" }, meta)));
      if (withSteps && t.steps.length) {
        li.append(h("ul", { class: "pr-steps" }, ...t.steps.map((s) => h("li", { class: s.done ? "pr-done" : "" },
          h("div", { class: "pr-line" }, box(s.done), h("span", { class: "pr-text" }, s.text))))));
      }
      count++;
      return li;
    };
    for (const c of cats) {
      const mine = tasks.filter((t) => t.category_id === c.id);
      const open = mine.filter((t) => t.status !== "done")
        .sort((x, y) => (x.status === "today" ? 0 : 1) - (y.status === "today" ? 0 : 1) || byPos(x, y));
      const done = withDone ? mine.filter((t) => t.status === "done").sort((x, y) => new Date(y.done_at || 0) - new Date(x.done_at || 0)) : [];
      if (!open.length && !done.length) continue;
      root.append(h("section", { class: "pr-sec" }, h("h2", null, c.name), h("ul", { class: "pr-list" }, ...open.map(row), ...done.map(row))));
    }
    if (!count) { toast("Není co tisknout."); return; }
    printNode(root);
  }

  const act = {
    complete(id, src) {
      const rect = src ? src.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
      const open = todayOpen();
      const last = open.length === 1 && open[0].id === id;
      const msg = last ? "Dnešek je splněný. Teď si můžeš odpočinout." : PRAISE[doneToday().length % PRAISE.length];
      commit((s) => { const t = s.tasks.find((x) => x.id === id); t.status = "done"; t.done_at = nowIso(); }, msg);
      celebrate(rect, last);
    },
    reopen(id) {
      commit((s) => {
        const t = s.tasks.find((x) => x.id === id);
        t.status = isToday(t.done_at) ? "today" : "backlog";
        t.done_at = null;
        t.pos = Date.now();
      });
    },
    setEst(id, min) {
      commit((s) => { const t = s.tasks.find((x) => x.id === id); if (t) t.est = min; }, null);
    },
    /** Posune úkol v dnešním pořadí o jedno místo nahoru (-1) nebo dolů (+1). */
    moveToday(id, dir) {
      const order = todayOpen(), i = order.findIndex((t) => t.id === id), j = i + dir;
      if (i < 0 || j < 0 || j >= order.length) return;
      const a = order[i].id, b = order[j].id;
      commit((s) => {
        const x = s.tasks.find((t) => t.id === a), y = s.tasks.find((t) => t.id === b);
        const p = x.pos; x.pos = y.pos; y.pos = p === y.pos ? p + dir : p;
      }, null);
    },
    toToday(id) {
      commit((s) => { const t = s.tasks.find((x) => x.id === id); t.status = "today"; t.pos = Date.now(); }, "Přesunuto na dnes.");
    },
    toBacklog(id) {
      commit((s) => { const t = s.tasks.find((x) => x.id === id); t.status = "backlog"; t.pos = Date.now(); }, "Vráceno do zásobníku.");
    },
    setLane(id, lane) {
      if (!LANES.includes(lane)) return;
      commit((s) => { const t = s.tasks.find((x) => x.id === id); if (t) t.lane = lane; }, `Přesunuto: ${LANE_LABEL[lane]}.`);
    },
    remove(id) {
      commit((s) => { const t = s.tasks.find((x) => x.id === id); t.deleted = true; }, "Úkol smazán.");
    },
    step(tid, sid) {
      commit((s) => {
        const st = s.tasks.find((x) => x.id === tid).steps.find((x) => x.id === sid);
        st.done = !st.done;
      });
    },
    addStep(tid, text) {
      const v = String(text || "").trim();
      if (!v) return;
      commit((s) => { s.tasks.find((x) => x.id === tid).steps.push({ id: uuid(), text: v.slice(0, 200), done: false }); });
    },
    removeStep(tid, sid) {
      commit((s) => { const t = s.tasks.find((x) => x.id === tid); t.steps = t.steps.filter((x) => x.id !== sid); });
    },
    template(tid) {
      commit((s) => {
        const t = s.tasks.find((x) => x.id === tid);
        const have = t.steps.map((x) => x.text);
        STEP_TEMPLATE.filter((x) => !have.includes(x)).forEach((x) => t.steps.push({ id: uuid(), text: x, done: false }));
      });
    },
    /** Z nesplněných kroků vzniknou samostatné lehké úkoly ve stejné kategorii. */
    split(tid) {
      const src = taskById(tid);
      if (!src) return;
      const todo = src.steps.filter((x) => !x.done);
      if (!todo.length) return;
      commit((s) => {
        const t = s.tasks.find((x) => x.id === tid);
        const base = Date.now();
        todo.forEach((st, i) => s.tasks.push({
          id: uuid(), category_id: t.category_id, text: st.text, status: t.status === "done" ? "backlog" : t.status,
          done_at: null, pos: base + i, effort: "light", steps: [], updated_at: nowIso(),
        }));
        t.deleted = true;
      }, `Rozděleno na ${todo.length} ${plural(todo.length, "úkol", "úkoly", "úkolů")}.`);
    },
  };

  /* =====================================================================
     Studium: stránka v rámečku (studium.html), data jsou součástí dat uživatele
     ===================================================================== */
  const liveStudies = () => state.studies.filter((s) => !s.deleted);
  let studyFrame = null, studyRoute = "";

  /* ---------- Úkoly ze studia ve vybraném seznamu (kategorii) ----------
     Podmínka předmětu (nebo úkol závěrečné práce) se zobrazí jako lístek v kategorii, kterou si u studia vybereš.
     Odškrtnutí platí oběma směry. Změna textu nebo termínu ve Studiu přepíše lístek, úpravy lístku ve Stickies
     se nevracejí. Smazaný lístek se znovu nevytvoří. */
  const studyThesisLabel = (st) => (st.level === "bc" ? "Bakalářka" : st.level === "phd" ? "Disertace" : st.level === "other" ? "Závěrečná práce" : "Diplomka");
  function studyTaskText(label, r) {
    let t = `${label}: ${String(r.title || "").trim()}`;
    if (r.due) { const d = new Date(r.due + "T00:00:00"); t += ` (do ${d.getDate()}. ${d.getMonth() + 1}.)`; }
    return t.slice(0, 200);
  }
  /** Podmínka předmětu (nebo úkol závěrečné práce), ze které lístek vznikl. */
  function findStudyReq(t, src = state) {
    if (!t || !t.link) return null;
    const st = (src.studies || []).find((x) => !x.deleted && x.id === t.link.s);
    if (!st) return null;
    for (const sj of st.subjects || []) for (const r of sj.reqs || []) if (r.id === t.link.r) return { st, r };
    for (const r of (st.thesis && st.thesis.tasks) || []) if (r.id === t.link.r) return { st, r };
    return null;
  }
  const dueOf = (t) => { const lr = findStudyReq(t); return lr && lr.r.due ? lr.r.due : ""; };

  function reconcileStudyLinks() {
    const now = nowIso();
    let changed = false;
    const cats = new Set(liveCats().map((c) => c.id));
    const byId = new Map(state.tasks.map((t) => [t.id, t]));
    const reqMap = new Map();
    const kill = (t) => { if (!t.deleted) { t.deleted = true; t.updated_at = now; changed = true; } };
    let n = 0;
    for (const st of liveStudies()) {
      const catOk = Boolean(st.category_id) && cats.has(st.category_id);
      const all = st.taskMode === "all";
      const items = [];
      for (const sj of st.subjects || []) {
        const passed = Boolean(sj.grade) && sj.grade !== "F";
        const label = sj.code || String(sj.name || "").slice(0, 30);
        for (const r of sj.reqs || []) items.push({ r, label, passed });
      }
      for (const r of (st.thesis && st.thesis.tasks) || []) items.push({ r, label: studyThesisLabel(st), passed: false });
      for (const { r, label, passed } of items) {
        reqMap.set(st.id + "/" + r.id, r);
        const t = r.tid ? byId.get(r.tid) : null;
        const alive = t && !t.deleted;
        const wanted = catOk && !passed && (all || Boolean(r.due));
        const text = studyTaskText(label, r);
        if (alive) {
          const tdone = t.status === "done";
          if (!t.link) t.link = { s: st.id, r: r.id, x: "", c: "", d: Boolean(r.done) };
          if (tdone !== Boolean(t.link.d)) {                 // změnilo se ve Stickies
            if (Boolean(r.done) !== tdone) { r.done = tdone; r.doneAt = tdone ? dayKey() : ""; }
            t.link.d = tdone; t.updated_at = now; changed = true;
          } else if (Boolean(r.done) !== tdone) {            // změnilo se ve Studiu
            if (r.done) { t.status = "done"; t.done_at = now; } else { t.status = "backlog"; t.done_at = null; }
            t.link.d = Boolean(r.done); t.updated_at = now; changed = true;
          }
          if (t.status !== "done") {
            if (!wanted) { kill(t); r.tid = ""; changed = true; continue; }
            let touched = false;
            if (t.link.x !== text) { t.text = text; t.link.x = text; touched = true; }
            if (t.link.c !== st.category_id) { t.category_id = st.category_id; t.link.c = st.category_id; touched = true; }
            if (touched) { t.updated_at = now; changed = true; }
          }
        } else if (!r.tid && wanted && !r.done) {
          const id = uuid();
          const w = Number(r.weight) || 1;
          state.tasks.push({
            id, category_id: st.category_id, text, status: "backlog", done_at: null, pos: Date.now() + n++,
            effort: w >= 3 ? "hard" : w === 2 ? "medium" : "light", lane: "wait", steps: [], updated_at: now,
            link: { s: st.id, r: r.id, x: text, c: st.category_id, d: false },
          });
          r.tid = id; changed = true;
        }
      }
    }
    // lístky, jejichž podmínka už neexistuje (nebo ukazuje na jiný lístek), se uklidí
    for (const t of state.tasks) {
      if (t.deleted || !t.link) continue;
      const r = reqMap.get(t.link.s + "/" + t.link.r);
      if ((!r || r.tid !== t.id) && t.status !== "done") kill(t);
    }
    if (changed) {
      for (const st of liveStudies()) {
        const str = studyStr(st);
        if (studyMark.get(st) !== str) { st.updated_at = now; studyMark.set(st, str); }
      }
    }
    return changed;
  }

  /** Rozhraní, které používá stránka Studium (rámeček je ze stejného původu). */
  window.StickiesStudy = {
    getStudies: () => liveStudies(),
    getActive: () => store.get(K.study, ""),
    /** Stav lístku podle id: "today", "backlog", "done" nebo "" (neexistuje). */
    taskState: (id) => { const t = taskById(id); return t ? t.status : ""; },
    focus: (id) => { if (taskById(id)) openFocus(id); },
    toToday: (id) => { if (taskById(id)) act.toToday(id); },
    getCategories: () => liveCats().map((c) => ({ id: c.id, name: c.name })),
    /** Tisk z rámečku Studium: dostane hotové HTML (už ošetřené) a vytiskne ho z hlavní stránky. */
    print: (html) => { const r = h("div"); r.innerHTML = html; printNode(r); },
    setActive: (id) => store.set(K.study, id),
    /** Doplnění výchozích polí při načtení není změna dat. */
    mark: (list) => { for (const x of list) studyMark.set(x, studyStr(x)); },
    /** Uloží studia ze stránky (objekty se v ní mění na místě). Změněným nastaví updated_at, chybějící smaže. */
    setStudies(list) {
      const now = nowIso();
      const ids = new Set(list.map((x) => x.id));
      let changed = false;
      for (const x of list) {
        const str = studyStr(x);
        if (studyMark.get(x) !== str || x.deleted) { x.updated_at = now; delete x.deleted; studyMark.set(x, str); changed = true; }
      }
      const gone = state.studies.filter((x) => !x.deleted && !ids.has(x.id)).map((x) => nStudy({ id: x.id, deleted: true, updated_at: now }));
      if (gone.length) changed = true;
      const keepTombs = state.studies.filter((x) => x.deleted && !ids.has(x.id));
      if (!changed) return;
      state.studies = [...list, ...keepTombs, ...gone];
      reconcileStudyLinks();
      version++; meta.dirty = true; persist(); scheduleSave();
      setTimeout(render, 0);
    },
    route(r, push) {
      if (r === studyRoute) return;
      studyRoute = r;
      const h = "#/studium/" + r;
      if (location.hash === h) return;
      if (push) history.pushState(null, "", h); else history.replaceState(null, "", h);
      ROUTE = { name: "studium", sub: r };
    },
  };

  function studyGoto(sub) {
    if (!sub || sub === studyRoute) return;
    studyRoute = sub;
    const w = studyFrame && studyFrame.contentWindow;
    if (w && w.Studium) w.Studium.go(sub);
  }

  function renderStudy() {
    const box = $("study-box");
    if (!studyFrame) {
      studyFrame = h("iframe", { class: "study-frame", title: "Studium", src: "studium.html" + (ROUTE.sub ? "#" + ROUTE.sub : "") });
      studyRoute = ROUTE.sub || "";
      studyFrame.addEventListener("load", syncStudyFrame);
      box.replaceChildren(studyFrame);
    } else {
      syncStudyFrame();
      const w = studyFrame.contentWindow;
      if (w && w.Studium) w.Studium.refresh();
    }
  }

  /** Předá rámečku nastavení vzhledu z „Pohodlí a vzhled“. */
  function syncStudyFrame() {
    const d = studyFrame && studyFrame.contentDocument;
    if (!d) return;
    const r = d.documentElement;
    r.style.setProperty("--fs", String(prefs.fs));
    r.dataset.calm = prefs.calm ? "1" : "0";
    r.dataset.still = prefs.still ? "1" : "0";
    r.dataset.theme = resolvedTheme();
  }

  /* =====================================================================
     Routing
     ===================================================================== */
  let ROUTE = { name: "nastenka" };

  function parseRoute() {
    const m = (location.hash || "").match(/^#\/(ted|nastenka|plan|zasobnik|rutiny|prehled|kat|studium|kariera|smer|vize|hlava|aplikace)(?:\/([\w-]+))?$/);
    if (!m) return { name: prefs.home === "nastenka" ? "nastenka" : "ted" };
    if (m[1] === "zasobnik") return { name: "nastenka" };
    if (m[1] === "hlava") return { name: "vize" };
    if (m[1] === "studium") return { name: "studium", sub: m[2] || "" };
    if (m[1] === "kat") return catById(m[2]) ? { name: "kat", id: m[2] } : { name: "nastenka", fix: true };
    return { name: m[1] };
  }

  function applyRoute(initial) {
    const prev = ROUTE;
    ROUTE = parseRoute();
    if (ROUTE.fix) { ROUTE = { name: "nastenka" }; history.replaceState(null, "", "#/nastenka"); }
    closeSide();
    if (!initial && (prev.name !== ROUTE.name || prev.id !== ROUTE.id)) {
      window.scrollTo(0, 0);
      setComposerDefaults();
    }
    if (ROUTE.name === "studium") studyGoto(ROUTE.sub);
    render();
    if (!initial) { const mainEl = $("main"); if (mainEl) mainEl.focus({ preventScroll: true }); }
  }

  /* =====================================================================
     Vykreslování
     ===================================================================== */
  function render() {
    // pokud mezitím zmizela kategorie, ze které se právě díváme
    if (ROUTE.name === "kat" && !catById(ROUTE.id)) { ROUTE = { name: "nastenka" }; history.replaceState(null, "", "#/nastenka"); }

    const active = document.activeElement;
    const focusKey = pendingFocus || (active && active.dataset ? active.dataset.k : null);
    const typed = active && active.tagName === "INPUT" && active.dataset && active.dataset.k ? active.value : null;
    pendingFocus = null;

    document.body.dataset.view = ROUTE.name;
    renderSide();
    applySide();
    $("view-now").hidden = ROUTE.name !== "ted";
    $("view-board").hidden = ROUTE.name !== "nastenka" && ROUTE.name !== "kat";
    $("view-plan").hidden = ROUTE.name !== "plan";
    $("view-routines").hidden = ROUTE.name !== "rutiny";
    $("view-stats").hidden = ROUTE.name !== "prehled";
    $("view-study").hidden = ROUTE.name !== "studium";
    $("view-career").hidden = ROUTE.name !== "kariera";
    $("view-compass").hidden = ROUTE.name !== "smer";
    $("view-vision").hidden = ROUTE.name !== "vize";
    $("view-apps").hidden = ROUTE.name !== "aplikace";
    if (ROUTE.name === "rutiny") renderRoutines();
    else if (ROUTE.name === "prehled") renderStats();
    else if (ROUTE.name === "studium") renderStudy();
    else if (ROUTE.name === "kariera") renderCareer();
    else if (ROUTE.name === "smer") renderCompass();
    else if (ROUTE.name === "vize") renderVision();
    else if (ROUTE.name === "aplikace") renderApps();
    else if (ROUTE.name === "plan") renderPlan();
    else if (ROUTE.name === "ted") renderNow();
    else renderBoard();
    renderComposerOptions();
    setTitle();

    if (focusKey) {
      const el = document.querySelector(`[data-k="${CSS.escape(focusKey)}"]`);
      if (el && el !== active) el.focus({ preventScroll: true });
      if (el && typed && el.tagName === "INPUT" && !el.value) el.value = typed;
    }
    renderFocus();
  }

  /* =====================================================================
     Aplikace: rozcestník. Novou aplikaci přidáš jedním řádkem do APPS.
     id = klíč, href = stránka aplikace, glyph = ikona ze sprite (#i-…), hue = barva dlaždice
     ===================================================================== */
  const APPS = [
    { id: "vize", name: "Vision board", cat: "Tvořivost", href: "#/vize", glyph: "app-sparkle", hue: ["#af52de", "#ff2d55"] },
    { id: "ucim", name: "Učení", cat: "Studium", href: "ucim.html", glyph: "app-mind", hue: ["#34c759", "#00695c"] },
    { id: "karty", name: "Karty", cat: "Utility", href: "karty.html", glyph: "app-card", hue: ["#ff8d28", "#e9152d"] },
    { id: "plet", name: "Pleť", cat: "Utility", href: "plet.html", glyph: "app-drop", hue: ["#ff6482", "#af52de"] },
    { id: "satnik", name: "Šatník", cat: "Utility", href: "satnik.html", glyph: "app-hanger", hue: ["#00c3b3", "#006e60"] },
    { id: "lactostop", name: "LactoSTOP", cat: "Utility", href: "lactostop.html", glyph: "app-milk", hue: ["#0088ff", "#08427e"] },
  ];
  const appsUi = { cat: "" };

  function renderApps() {
    const cats = [...new Set(APPS.map((x) => x.cat))];
    if (appsUi.cat && !cats.includes(appsUi.cat)) appsUi.cat = "";
    const pill = (label, val) => h("button", {
      class: "apps-cat", type: "button", role: "tab", "aria-selected": String(appsUi.cat === val),
      on: { click: () => { appsUi.cat = val; renderApps(); } },
    }, label);
    $("apps-cats").replaceChildren(pill("Vše", ""), ...cats.map((c) => pill(c, c)));
    $("apps-grid").replaceChildren(...APPS.filter((x) => !appsUi.cat || x.cat === appsUi.cat).map((x) => h("a", { class: "app-tile", href: x.href },
      h("span", { class: "app-ico", style: `--h1:${x.hue[0]};--h2:${x.hue[1]}` }, icon(x.glyph)),
      h("span", { class: "app-name" }, x.name))));
  }

  function setBadge(id, n) { const el = $(id); el.textContent = n; el.hidden = !n; }

  function renderSide() {
    const cats = liveCats();
    const open = todayOpen().length;
    for (const a of qa("[data-route]")) {
      const here = ROUTE.name === "studium" || ROUTE.name === "kariera" ? "smer" : ROUTE.name;
      if (a.dataset.route === here) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
    setBadge("nav-routines-n", dueRoutines().length);

    const box = $("side-cats");
    box.replaceChildren(...cats.map((c) => {
      const n = liveTasks().filter((t) => t.category_id === c.id && t.status !== "done" && laneOf(t) === "fire").length;   // počítá se jen to, co hoří; V procesu, Počká a Zablokováno ne
      return h("a", {
        class: `nav-item c-${c.color}`, href: "#/kat/" + c.id, "data-k": "cat:" + c.id,
        "aria-current": ROUTE.name === "kat" && ROUTE.id === c.id ? "page" : false,
      }, h("span", { class: "dot" }), h("span", { class: "nav-label" }, c.name), n ? h("b", { class: "nav-n" }, String(n)) : null);
    }));
    if (!cats.length) box.append(h("p", { class: "side-empty" }, "Zatím žádné kategorie. Přidej první tlačítkem +."));
  }

  /* ---------- Lístek ---------- */
  const TODAY_LIMIT = 5;
  const openNotes = new Map();          // id úkolu → rozbalen?
  const ui = { allToday: false };
  let pendingFocus = null;

  const isOpenNote = (t, o) => t.status !== "done" && (openNotes.has(t.id) ? openNotes.get(t.id) : Boolean(o.now && t.steps.length));
  function openSteps(id) { openNotes.set(id, true); pendingFocus = "addstep:" + id; render(); }

  function stepsPanel(t) {
    const panel = h("div", { class: "steps-panel" });
    if (t.steps.length) {
      panel.append(h("ul", { class: "steps" }, t.steps.map((s) => h("li", { class: "step-li" },
        h("button", {
          type: "button", class: "step" + (s.done ? " is-done" : ""), "data-k": `step:${t.id}:${s.id}`, "aria-pressed": String(s.done),
          on: { click: (e) => { e.stopPropagation(); act.step(t.id, s.id); } },
        }, h("span", { class: "box" }, icon("tick")), h("span", { class: "st-text" }, s.text)),
        h("button", {
          type: "button", class: "step-x", "aria-label": `Odebrat krok: ${s.text}`, title: "Odebrat krok", "data-k": `stepx:${t.id}:${s.id}`,
          on: { click: (e) => { e.stopPropagation(); act.removeStep(t.id, s.id); } },
        }, icon("x"))))));
    } else {
      panel.append(h("p", { class: "steps-empty" }, "Rozděl úkol na malé kroky. Stačí ty první, každý na pár minut."));
    }
    const input = h("input", {
      type: "text", maxlength: "200", placeholder: t.steps.length ? "Další krok…" : "První krok…",
      "aria-label": "Nový krok", "data-k": "addstep:" + t.id, enterkeyhint: "done", autocomplete: "off",
    });
    panel.append(h("form", {
      class: "step-add",
      on: { submit: (e) => { e.preventDefault(); e.stopPropagation(); const v = input.value; input.value = ""; act.addStep(t.id, v); } },
    }, input, h("button", { class: "icon-btn", type: "submit", "aria-label": "Přidat krok" }, icon("plus"))));
    const links = h("div", { class: "step-links" });
    if (!t.steps.length) {
      links.append(h("button", { type: "button", class: "link-btn", "data-k": "tpl:" + t.id, on: { click: (e) => { e.stopPropagation(); act.template(t.id); } } }, "Vložit šablonu kroků"));
    } else {
      links.append(h("button", { type: "button", class: "link-btn", "data-k": "split:" + t.id, on: { click: (e) => { e.stopPropagation(); act.split(t.id); } } }, "Udělat z kroků samostatné úkoly"));
    }
    panel.append(links);
    return panel;
  }

  function noteEl(t, mode, o = {}) {
    const c = catById(t.category_id) || { color: "violet", name: "?" };
    const done = t.status === "done";
    const stepsDone = t.steps.filter((s) => s.done).length;
    const flag = !done && t.effort === "hard" && !t.steps.length;
    const open = isOpenNote(t, o);
    const fits = Boolean(o.fits);

    const el = h("article", {
      class: `note c-${c.color} is-${mode}${open ? " is-open" : ""}${fits ? " fits" : ""}${o.now ? " is-now" : ""}${t.effort === "hard" ? " is-hard" : ""}`,
      "data-id": t.id,
    });

    const check = h("button", {
      class: "check", type: "button", "data-k": "check:" + t.id,
      "aria-label": done ? `Vrátit mezi otevřené: ${t.text}` : `Hotovo: ${t.text}`,
      title: done ? "Vrátit zpět" : "Označit jako hotové",
      on: { click: (e) => { e.stopPropagation(); done ? act.reopen(t.id) : act.complete(t.id, e.currentTarget); } },
    }, icon(done ? "check-filled" : "circle"));

    const main = h("div", { class: "note-main" },
      h("div", { class: "note-title" }, o.now ? h("span", { class: "ted-badge" }, "Teď") : null, h("p", { class: "note-text" }, t.text)));
    if (open) main.append(stepsPanel(t));

    const foot = h("div", { class: "note-foot" });
    if (!o.hideCat) foot.append(h("span", { class: "chip" }, c.name));
    if (t.routine_id) foot.append(h("span", { class: "chip chip-routine", title: "Úkol z rutiny" }, icon("repeat"), h("span", { class: "sr-only" }, "Z rutiny")));
    foot.append(h("span", { class: `eff eff-${t.effort}`, title: EFFORT_LABEL[t.effort] + " úkol" },
      h("i"), h("i"), h("i"), h("span", { class: "sr-only" }, EFFORT_LABEL[t.effort])));
    if (mode === "today" && !done) {
      foot.append(h("span", { class: "chip chip-time", title: t.est ? "Odhad času" : "Odhad podle náročnosti" }, icon("clock"), (t.est ? "" : "~") + fmtDur(estOf(t))));
    }
    if (!done && (t.steps.length || !flag || open)) {
      foot.append(h("button", {
        type: "button", class: "pill pill-sm", "data-k": "tog:" + t.id, "aria-expanded": String(open),
        title: open ? "Sbalit kroky" : t.steps.length ? "Ukázat kroky" : "Rozepsat na kroky",
        on: { click: (e) => { e.stopPropagation(); if (open) { openNotes.set(t.id, false); render(); } else openSteps(t.id); } },
      }, t.steps.length ? `${stepsDone}/${t.steps.length} kroků` : "Rozepsat", icon("chevron")));
    } else if (done && t.steps.length) {
      foot.append(h("span", { class: "chip" }, `${stepsDone}/${t.steps.length} kroků`));
    }
    if (done && t.done_at) foot.append(h("span", { class: "time" }, isToday(t.done_at) ? fmtTime(t.done_at) : fmtDate(t.done_at)));
    if (!done && t.week === weekId()) foot.append(h("span", { class: "chip chip-week" }, "Týden"));
    if (fits) foot.append(h("span", { class: "chip chip-fit" }, "Sedí na dnes"));
    if (mode === "backlog" && o.lanePick) {
      const sel = h("select", {
        class: `lane-sel lane-${laneOf(t)}`, "aria-label": `Skupina lístku: ${t.text}`, title: "Hoří, V procesu, Počká nebo Zablokováno", "data-k": "lane:" + t.id,
        on: { click: (e) => e.stopPropagation(), change: (e) => { e.stopPropagation(); act.setLane(t.id, e.target.value); } },
      }, ...LANES.map((k) => h("option", { value: k }, LANE_LABEL[k])));
      sel.value = laneOf(t);
      foot.append(sel);
    }

    const tools = h("div", { class: "tools" });
    if (mode === "backlog") {
      tools.append(h("button", { class: "pill", type: "button", "data-k": "today:" + t.id, "aria-label": `Přesunout na dnes: ${t.text}`, on: { click: (e) => { e.stopPropagation(); act.toToday(t.id); } } }, "Na dnes", icon("arrow-right")));
    }
    if (mode === "today") {
      tools.append(iconBtn("play", "Soustředit se na tenhle úkol", () => openFocus(t.id), "focus:" + t.id));
      tools.append(iconBtn("undo", "Vrátit do zásobníku", () => act.toBacklog(t.id), "back:" + t.id));
    }
    if (!done) tools.append(iconBtn("edit", "Upravit", () => openEdit(t.id), "edit:" + t.id));
    tools.append(iconBtn("trash", "Smazat", () => act.remove(t.id), "del:" + t.id));
    foot.append(tools);
    main.append(foot);

    if (flag && !open) {
      main.append(h("button", { class: "flag", type: "button", "data-k": "flag:" + t.id, on: { click: (e) => { e.stopPropagation(); openSteps(t.id); } } },
        icon("sparkle"), h("span", null, "Náročný úkol: rozepiš ho na kroky")));
    }
    if (o.now && mode === "today") {
      main.append(h("button", { class: "btn-now", type: "button", "data-k": "start:" + t.id, on: { click: (e) => { e.stopPropagation(); openFocus(t.id); } } },
        icon("play"), "Začít soustředění"));
    }

    el.append(check, main);
    if (mode === "today" && !done) {
      el.draggable = true;
      el.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; el.classList.add("is-dragging"); });
      el.addEventListener("dragend", () => el.classList.remove("is-dragging"));
    }
    if (mode === "backlog") el.addEventListener("click", (e) => { if (!e.target.closest("button,input,select,form,a,.steps-panel")) act.toToday(t.id); });
    return el;
  }


  const emptyEl = (title, text, extra) => h("div", { class: "empty" },
    h("strong", null, title), text ? h("p", null, text) : null, extra || null);

  const moreBtn = (key, shown, hidden, toggle) => h("button", { class: "more-btn", type: "button", "data-k": "more:" + key, "aria-expanded": String(shown), on: { click: toggle } },
    shown ? "Ukázat méně" : `Ukázat dalších ${hidden}`);







  const liveDays = () => (state.days || []).filter((d) => !d.deleted);
  const dayRec = (date) => liveDays().find((d) => d.date === date) || null;
  const round5 = (v) => Math.round(v / 5) * 5;

  /** Statistika se počítá jen když se data změnila (cache podle počítadla změn). */
  let statsCache = { key: "", val: null };
  function stats() {
    const key = `${version}|${dayKey()}`;
    if (statsCache.key === key) return statsCache.val;
    const rows = liveDays().filter((d) => d.set).map((d) => ({ date: d.date, energy: d.energy, load: d.load }));
    const points = {}, tasks = {};
    for (const t of liveTasks()) {
      if (t.status !== "done" || !t.done_at) continue;
      const k = dayKey(new Date(t.done_at));
      points[k] = (points[k] || 0) + (Plan.CFG.cost[t.effort] || 2);
      tasks[k] = (tasks[k] || 0) + 1;
    }
    const anchors = liveDays().filter((d) => d.cycle_start).map((d) => d.date);
    const val = Stats.analyze(rows, { today: dayKey(), points, tasks, anchors });
    statsCache = { key, val };
    return val;
  }

  function dayValues() {
    const d = dayRec(dayKey());
    if (d && d.set) return { energy: d.energy, load: d.load, set: true };
    const st = stats();
    if (st.forecast.length) {                      // ještě nezadáno: předvyplním odhad podle dosavadních dní
      const f = st.forecast[0];
      return { energy: round5(f.energy.v), load: round5(f.load.v), set: false, predicted: true };
    }
    return { energy: 60, load: 40, set: false };
  }

  function computeEval() {
    const v = dayValues();
    const rec = Plan.recommend(v.energy, v.load);
    return { rec, ev: Plan.evaluate(rec, [...todayOpen(), ...doneToday()]) };
  }

  let energyOpen = null;           // null = výchozí: na mobilu sbaleno
  const energyIsOpen = () => (energyOpen === null ? false : energyOpen);

  const PRESETS = { energy: [[20, "Na dně"], [55, "Průměr"], [90, "Plná sil"]], load: [[15, "Volno"], [50, "Středně"], [85, "Nabitý den"]] };
  function setSlider(id, v) {
    const e = $(id);
    e.value = v;
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function buildPresets() {
    for (const [kind, id] of [["energy", "energy-range"], ["load", "load-range"]]) {
      $(kind + "-presets").replaceChildren(...PRESETS[kind].map(([v, label]) => h("button", {
        type: "button", class: "preset", "data-v": v, on: { click: () => setSlider(id, v) },
      }, label)));
    }
  }
  function markPresets(energy, load) {
    for (const [kind, val] of [["energy", energy], ["load", load]]) {
      qa(".preset", $(kind + "-presets")).forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.v === val)));
    }
  }

  function renderEnergy(open, done) {
    const v = dayValues();
    const er = $("energy-range"), lr = $("load-range");
    if (document.activeElement !== er) er.value = v.energy;
    if (document.activeElement !== lr) lr.value = v.load;
    $("energy-unset").textContent = v.set ? "uloženo do přehledu" : v.predicted ? "odhad podle tvých dat" : "výchozí odhad";
    paintEnergy(+er.value, +lr.value, open, done);
  }

  function paintEnergy(energy, load, open = todayOpen(), done = doneToday()) {
    const rec = Plan.recommend(energy, load);
    const ev = Plan.evaluate(rec, [...open, ...done]);

    $("energy-val").textContent = rec.energy + " %";
    $("load-val").textContent = rec.load + " %";
    er_style($("energy-range"), rec.energy); er_style($("load-range"), rec.load);
    markPresets(rec.energy, rec.load);
    const z = $("energy-zone");
    z.textContent = rec.zone.label;
    z.className = "zone zone-" + rec.zone.id;
    $("energy-zone-desc").textContent = rec.zone.desc;

    const out = $("energy-out");
    const chips = [];
    if (rec.hard) chips.push(["hard", `${rec.hard} ${plural(rec.hard, "náročný", "náročné", "náročných")}`]);
    if (rec.medium) chips.push(["medium", `${rec.medium} ${plural(rec.medium, "střední", "střední", "středních")}`]);
    if (rec.light) chips.push(["light", `${rec.light} ${plural(rec.light, "lehký", "lehké", "lehkých")}`]);

    const head = h("div", { class: "rec-head" },
      h("span", { class: "rec-label" }, "Doporučení na dnes"),
      rec.total
        ? h("div", { class: "rec-chips" }, chips.map(([k, t]) => h("span", { class: `rec-chip eff-${k}` },
            h("span", { class: `eff eff-${k}`, "aria-hidden": "true" }, h("i"), h("i"), h("i")), t)))
        : h("strong", { class: "rec-rest" }, "Dnes bez úkolů. Odpočinek se počítá."));

    const pct = rec.points ? Math.min(100, Math.round((ev.used / rec.points) * 100)) : (ev.used ? 100 : 0);
    const meter = h("div", { class: "meter" + (ev.over ? " is-over" : "") },
      h("div", { class: "meter-bar", role: "img", "aria-label": `Využito ${ev.used} z ${rec.points} bodů` }, h("span", { style: `width:${pct}%` })),
      h("span", { class: "meter-txt" }, `${ev.used} z ${rec.points} b`));

    const lines = [];
    const hardOver = ev.have.hard > rec.hardMax;
    if (ev.over > 0 || hardOver) {
      let t = ev.over > 0 ? `Máš naplánováno o ${ev.over} b víc, než dnes doporučuji.` : "";
      if (hardOver) t += (t ? " " : "") + (rec.hardMax ? `Náročných úkolů dnes ${rec.hardMax === 1 ? "stačí jeden" : "stačí dva"}.` : "Při téhle energii nechej náročné úkoly na jindy, nebo dělej jen jejich první krok.");
      lines.push(h("p", { class: "rec-status is-warn" }, icon("alert"), h("span", null, t + " Odlož, co není nutné.")));
    } else if (ev.need.length) {
      const cnt = {};
      ev.need.forEach((k) => { cnt[k] = (cnt[k] || 0) + 1; });
      const words = ["hard", "medium", "light"].filter((k) => cnt[k]).map((k) =>
        `${cnt[k]} ${k === "hard" ? plural(cnt[k], "náročný", "náročné", "náročných") : k === "medium" ? plural(cnt[k], "střední", "střední", "středních") : plural(cnt[k], "lehký", "lehké", "lehkých")}`);
      lines.push(h("div", { class: "rec-status" }, icon("sparkle"), h("div", { class: "rec-fit" },
        h("span", null, `Ještě se vejde: ${words.join(", ")}.`),
        h("div", { class: "rec-fit-actions" },
          h("button", { type: "button", class: "btn btn-sm", on: { click: pickForMe } }, icon("sparkle"), "Nevím, kde začít"),
          h("a", { href: "#/nastenka", class: "inline-link" }, "Otevřít nástěnku")))));
    } else if (rec.total) {
      lines.push(h("p", { class: "rec-status is-ok" }, icon("tick"), h("span", null, "Plán na dnes sedí.")));
    }
    const hardNoSteps = open.filter((t) => t.effort === "hard" && !t.steps.length);
    if (hardNoSteps.length) {
      lines.push(h("p", { class: "rec-status" }, icon("sparkle"),
        h("span", null, `${hardNoSteps.length} ${plural(hardNoSteps.length, "náročný úkol nemá", "náročné úkoly nemají", "náročných úkolů nemá")} kroky. Rozepsaný úkol se začíná mnohem snáz.`)));
    }

    const tips = h("ul", { class: "tips" }, rec.tips.map((t) => h("li", null, t)));
    const how = h("details", { class: "how" },
      h("summary", null, "Jak to počítám"),
      h("p", null, `Lehký úkol má váhu ${Plan.CFG.cost.light} b, střední ${Plan.CFG.cost.medium} b, náročný ${Plan.CFG.cost.hard} b. Kapacita dne roste s energií a klesá s vytížením. Při nízké energii klesá rychleji než lineárně.`),
      h("p", null, "Je to rozumná pomůcka, ne měření. Opírá se o tři zásady: náročná práce patří na chvíle s nejvyšší energií, rozpracovaných priorit má být málo a plánuje se na zhruba 70 % možností. Pokud ti čísla nesedí, dají se doladit v souboru plan.js."));
    out.replaceChildren(head, meter, ...lines, tips, how);

    const brief = $("energy-brief");
    const isSet = dayValues().set;
    brief.replaceChildren(!isSet ? (dayValues().predicted ? `Podle tvých záznamů odhaduji energii kolem ${rec.energy} % a vytížení ${rec.load} %. Potvrď to nebo uprav.` : "Zadej energii a vytížení a dostaneš doporučení na dnešek.") : rec.total
      ? `Energie ${rec.energy} %, vytížení ${rec.load} %. Doporučuji: ${chips.map(([, t]) => t).join(", ")}.`
      : `Energie ${rec.energy} %, vytížení ${rec.load} %. Dnes bez úkolů, odpočívej.`);
    const isOpen = energyIsOpen();
    $("energy-panel").classList.toggle("is-collapsed", !isOpen);
    const compact = isMobile() || ROUTE.name === "plan";
    $("energy-body").hidden = !isOpen && compact;
    brief.hidden = isOpen || !compact;
    $("energy-toggle").setAttribute("aria-expanded", String(isOpen));
    $("energy-toggle").firstChild.textContent = isOpen ? "Skrýt" : isSet ? "Upravit" : "Zadat";
  }

  $("energy-toggle").addEventListener("click", () => { energyOpen = !energyIsOpen(); render(); });
  window.matchMedia("(max-width: 860px)").addEventListener("change", () => render());

  function er_style(range, v) { range.style.setProperty("--p", v + "%"); }

  /* ---------- Zásobník ---------- */
  function fitSet() {
    const { ev } = computeEval();
    return new Set(ev.over === 0 ? ev.need : []);
  }

  /* ---------- Nevím, kde začít (úkolová paralýza) ---------- */
  const help = { skip: new Set(), id: null };

  /** Pořadí návrhů: co už je na dnes, pak Hoří, V procesu, Počká; uvnitř od nejlehčího. */
  function starterQueue() {
    const effortRank = { light: 0, medium: 1, hard: 2 };
    const laneRank = { fire: 0, doing: 1, wait: 2, block: 3 };
    return liveTasks().filter((t) => t.status !== "done" && laneOf(t) !== "block")
      .sort((x, y) => (x.status === "today" ? 0 : 1) - (y.status === "today" ? 0 : 1)
        || (x.week === weekId() ? 0 : 1) - (y.week === weekId() ? 0 : 1)
        || laneRank[laneOf(x)] - laneRank[laneOf(y)]
        || effortRank[x.effort] - effortRank[y.effort]
        || (x.pos || 0) - (y.pos || 0));
  }

  function starterReason(t) {
    const parts = [];
    if (t.status === "today") parts.push("už máš na dnes");
    if (t.week === weekId()) parts.push("je to priorita týdne");
    if (laneOf(t) === "fire") parts.push("hoří");
    else if (laneOf(t) === "doing") parts.push("už je rozdělaný");
    parts.push(t.effort === "light" ? "je lehký" : t.effort === "medium" ? "zvládneš ho v jednom bloku" : "půjde po malých krocích");
    const txt = parts.join(", ");
    return txt.charAt(0).toUpperCase() + txt.slice(1) + ".";
  }

  function renderStarter() {
    const box = $("start-body");
    const mine = todayOpen();      // dnešek v pořadí, které si sama seřadila
    const queue = [...mine, ...starterQueue().filter((x) => x.status !== "today")];
    let t = queue.find((x) => !help.skip.has(x.id));
    if (!t && queue.length) { help.skip.clear(); t = queue[0]; }
    if (!t) { box.replaceChildren(h("p", { class: "muted" }, "Zásobník je prázdný. Přidej úkol a pak ti pomůžu začít.")); help.id = null; return; }
    help.id = t.id;
    const c = catById(t.category_id);
    const step = t.steps.find((x) => !x.done);
    box.replaceChildren(
      h("p", { class: "start-reason" }, starterReason(t)),
      h("h3", { class: "start-task" }, t.text),
      c ? h("p", { class: "muted start-cat" }, c.name) : null,
      h("div", { class: "start-first" },
        h("strong", null, "První malý krok"),
        h("p", null, step ? step.text : "Otevři to a udělej první malou věc. Stačí 5 minut, pak můžeš skončit.")));
  }

  function openStarter() {
    help.skip.clear();
    if (!starterQueue().length) { toast("Zásobník je prázdný. Přidej úkol a pak ti pomůžu začít."); return; }
    renderStarter();
    const d = $("start-dialog");
    if (!d.open) d.showModal();
    $("start-go").focus();
  }

  function startStarter() {
    const t = taskById(help.id);
    if (!t) return;
    if (t.status === "backlog") commit((s) => { const x = s.tasks.find((y) => y.id === t.id); x.status = "today"; x.pos = Date.now(); }, `Na dnes: ${t.text}`);
    $("start-dialog").close();
    if (ROUTE.name !== "nastenka" && ROUTE.name !== "kat" && location.hash !== "#/nastenka") location.hash = "#/nastenka";
  }

  $("start-go").addEventListener("click", startStarter);
  $("start-next").addEventListener("click", () => { if (help.id) help.skip.add(help.id); renderStarter(); });
  const pickForMe = openStarter;
  $("pick-me").addEventListener("click", openStarter);
  
  /* =====================================================================
     Nástěnka (styl Trello): sloupce, karty, tažení
     Sloupec je jen pohled na stejná data: Dnes = status today, Hoří/Priorita/Počká = zásobník + skupina,
     Hotovo = splněné. Přesun karty mezi sloupci mění status a skupinu, pořadí v sloupci je pos.
     ===================================================================== */
  const BOARD_COLS = [
    { key: "fire", label: LANE_LABEL.fire, hint: LANE_HINT.fire },
    { key: "doing", label: LANE_LABEL.doing, hint: LANE_HINT.doing },
    { key: "wait", label: LANE_LABEL.wait, hint: LANE_HINT.wait },
    { key: "block", label: LANE_LABEL.block, hint: LANE_HINT.block },
  ];
  const colOf = (t) => (t.status === "done" ? "done" : laneOf(t));
  const DONE_DAYS = 7, DONE_LIMIT = 12, DONE_MAX = 60, STALE_DAYS = 14;

  const boardUi = {
    filter: store.get("stickies:boardfilter", ""),
    adding: null,            // klíč sloupce s otevřeným přidáním karty
    draft: "",
    addCat: "",
    allDone: false,
  };
  const boardScope = () => (ROUTE.name === "kat" ? ROUTE.id : (catById(boardUi.filter) ? boardUi.filter : ""));

  /** Nastaví úkol podle sloupce, do kterého byl přesunut (mění se jen status, skupina a čas splnění). */
  function applyCol(t, key) {
    if (key === "done") { t.status = "done"; t.done_at = nowIso(); return; }
    t.done_at = null;
    delete t.back;
    if (t.status === "done") t.status = "backlog";   // karta zůstává „na dnes“, pokud je naplánovaná na dnešek
    t.lane = key;
  }

  function boardTasks(key, scope) {
    const mine = (t) => !scope || t.category_id === scope;
    const ok = liveTasks().filter((t) => mine(t) && catById(t.category_id));
    if (key === "done") {
      const since = Date.now() - DONE_DAYS * 86400000;
      return ok.filter((t) => t.status === "done" && t.done_at && (boardUi.allDone || new Date(t.done_at).getTime() >= since))
        .sort((a, b) => new Date(b.done_at) - new Date(a.done_at));
    }
    return ok.filter((t) => colOf(t) === key).sort(byPos);
  }

  function cardEl(t, key, scope) {
    const c = catById(t.category_id) || { color: "violet", name: "?" };
    const done = t.status === "done";
    const stepsDone = t.steps.filter((s) => s.done).length;
    const el = h("article", {
      class: `card c-${c.color}${done ? " is-done" : ""}${t.effort === "hard" ? " is-hard" : ""}${t.updated_at && t.updated_at !== EPOCH && !done && key !== "today" && Date.now() - Date.parse(t.updated_at) >= STALE_DAYS * 86400000 ? " is-stale" : ""}`,
      "data-id": t.id, tabindex: "0", role: "button", "data-k": "card:" + t.id,
      "aria-label": `Karta: ${t.text}. Otevřít a upravit.`,
    });
    const check = h("button", {
      class: "card-check", type: "button", "data-k": "check:" + t.id,
      "aria-label": done ? `Vrátit mezi otevřené: ${t.text}` : `Hotovo: ${t.text}`, title: done ? "Vrátit zpět" : "Označit jako hotové",
      on: { click: (e) => { e.stopPropagation(); done ? boardReopen(t) : act.complete(t.id, e.currentTarget); } },
    }, icon(done ? "check-filled" : "circle"));
    const more = h("button", {
      class: "card-more", type: "button", "data-k": "more:" + t.id, "aria-haspopup": "menu", "aria-label": `Možnosti karty: ${t.text}`, title: "Přesunout, upravit, smazat",
      on: { click: (e) => { e.stopPropagation(); openCardMenu(t, e.currentTarget); } },
    }, icon("dots"));

    const badges = h("div", { class: "card-badges" });
    badges.append(h("span", { class: `eff eff-${t.effort}`, title: EFFORT_LABEL[t.effort] + " úkol" },
      h("i"), h("i"), h("i"), h("span", { class: "sr-only" }, EFFORT_LABEL[t.effort])));
    if (t.steps.length) badges.append(h("span", { class: "badge" + (stepsDone === t.steps.length ? " is-full" : ""), title: "Hotové kroky" }, icon("tick"), `${stepsDone}/${t.steps.length}`));
    if (t.routine_id) badges.append(h("span", { class: "badge", title: "Úkol z rutiny" }, icon("repeat"), h("span", { class: "sr-only" }, "Z rutiny")));
    if (!done && t.plan) badges.append(h("span", { class: "badge badge-plan", title: "Blok v plánovači" }, icon("clock"), planLabel(t.plan)));
    if (!done && t.week === weekId()) badges.append(h("span", { class: "badge badge-week", title: "Priorita týdne" }, "Týden"));
    const age = !done && key !== "today" && t.updated_at && t.updated_at !== EPOCH ? Math.floor((Date.now() - Date.parse(t.updated_at)) / 86400000) : 0;
    const stale = age >= STALE_DAYS;
    if (stale) badges.append(h("span", { class: "badge badge-stale", title: "Karta se dlouho nehýbala. Přesuň ji, uprav, nebo ji smaž." },
      age < 60 ? `Čeká ${Math.floor(age / 7)} ${plural(Math.floor(age / 7), "týden", "týdny", "týdnů")}` : `Čeká ${Math.floor(age / 30)} ${plural(Math.floor(age / 30), "měsíc", "měsíce", "měsíců")}`));
    if (!done && t.status === "today") badges.append(h("span", { class: "badge", title: t.est ? "Odhad času" : "Odhad podle náročnosti" }, icon("clock"), (t.est ? "" : "~") + fmtDur(estOf(t))));
    if (done && t.done_at) badges.append(h("span", { class: "badge" }, isToday(t.done_at) ? fmtTime(t.done_at) : fmtDate(t.done_at)));
    if (!done && t.effort === "hard" && !t.steps.length) badges.append(h("span", { class: "badge badge-hint", title: "Náročný úkol jde rozepsat na kroky" }, icon("sparkle"), "Rozepsat"));

    if (!scope) el.append(h("span", { class: "card-label" }, c.name));
    el.append(h("div", { class: "card-body" }, check, h("p", { class: "card-text" }, t.text)), badges, more);
    el.addEventListener("click", () => { if (drag.justDragged) return; openEdit(t.id); });
    el.addEventListener("keydown", (e) => {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openEdit(t.id); }
    });
    el.addEventListener("contextmenu", (e) => { if (e.pointerType === "touch" || drag.active || drag.timer) e.preventDefault(); });
    return el;
  }

  function boardReopen(t) {
    commit((s) => { const x = s.tasks.find((y) => y.id === t.id); x.status = isToday(x.done_at) ? "today" : "backlog"; x.done_at = null; x.pos = Date.now(); }, "Vráceno mezi otevřené.");
  }

  /* ---------- Našeptávač z hotových úkolů ---------- */
  const normTxt = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

  /** Hotové úkoly, jejichž název odpovídá psanému textu. Každý název jednou (nejnovější), s jeho skupinou, časem a kategorií. */
  function doneSuggestions(query, scope) {
    const q = normTxt(query);
    if (q.length < 2) return [];
    const seen = new Set(), hits = [];
    const done = liveTasks().filter((t) => t.status === "done" && catById(t.category_id) && (!scope || t.category_id === scope))
      .sort((x, y) => new Date(y.done_at || y.updated_at || 0) - new Date(x.done_at || x.updated_at || 0));
    for (const t of done) {
      const n = normTxt(t.text);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      const at = n.indexOf(q);
      if (at < 0) continue;
      hits.push({ rank: at === 0 ? 0 : 1, text: t.text, category_id: t.category_id, lane: laneOf(t), effort: t.effort, est: t.est || null });
    }
    return hits.sort((x, y) => x.rank - y.rank).slice(0, 5);
  }

  /** Napojí nabídku hotových úkolů na textové pole. Vrací seznam k vložení do stránky a get() s vybraným úkolem. */
  function attachSuggest(input, o) {
    const list = h("ul", { class: "suggest", role: "listbox", "aria-label": "Podobné hotové úkoly", hidden: "" });
    let items = [], idx = -1, picked = null;
    const hide = () => { list.hidden = true; idx = -1; };
    const paint = () => qa("li", list).forEach((li, i) => li.setAttribute("aria-selected", String(i === idx)));
    const pick = (sg) => { input.value = sg.text; picked = sg; hide(); if (o.onPick) o.onPick(sg); input.focus(); };
    const show = () => {
      items = doneSuggestions(input.value, o.scope ? o.scope() : "");
      if (!items.length) { hide(); return; }
      list.replaceChildren(...items.map((sg) => h("li", { role: "option", "aria-selected": "false", on: { pointerdown: (e) => { e.preventDefault(); pick(sg); } } },
        h("span", { class: "sg-text" }, sg.text),
        h("span", { class: "sg-meta" }, `${(catById(sg.category_id) || {}).name || ""} · ${LANE_LABEL[sg.lane]} · ${sg.est ? "" : "~"}${fmtDur(sg.est || EST_DEFAULT[sg.effort] || 45)}`))));
      idx = -1; list.hidden = false;
    };
    input.addEventListener("input", () => { picked = null; show(); });
    input.addEventListener("blur", hide);
    input.addEventListener("keydown", (e) => {
      if (list.hidden) return;
      if (e.key === "ArrowDown") { e.preventDefault(); idx = idx >= items.length - 1 ? -1 : idx + 1; paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = idx <= -1 ? items.length - 1 : idx - 1; paint(); }
      else if (e.key === "Enter" && idx >= 0) { e.preventDefault(); e.stopImmediatePropagation(); pick(items[idx]); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); hide(); }
    });
    return {
      el: list,
      get: () => (picked && normTxt(picked.text) === normTxt(input.value) ? picked : null),
      reset: () => { picked = null; hide(); },
    };
  }

  function addCardForm(key, scope) {
    const cats = liveCats();
    if (!boardUi.addCat || !catById(boardUi.addCat)) boardUi.addCat = store.get(K.lastcat, "") && catById(store.get(K.lastcat, "")) ? store.get(K.lastcat, "") : (cats[0] ? cats[0].id : "");
    const area = h("textarea", {
      class: "add-card-text", rows: "2", maxlength: "200", placeholder: "Zadej název karty…", "aria-label": "Název nové karty", "data-k": "addcard:" + key, enterkeyhint: "done",
    });
    area.value = boardUi.draft;
    area.addEventListener("input", () => { boardUi.draft = area.value; });
    const sg = attachSuggest(area, {
      scope: () => scope,
      onPick: (p) => { boardUi.draft = p.text; if (!scope && catById(p.category_id)) { sel.value = p.category_id; boardUi.addCat = p.category_id; } },
    });
    const close = () => { boardUi.adding = null; boardUi.draft = ""; render(); };
    const submit = () => {
      const text = area.value.trim();
      const cid = scope || sel.value;
      if (!text) { area.focus(); return; }
      if (!cid) { toast("Nejdřív vytvoř kategorii."); openCatDialog(); return; }
      store.set(K.lastcat, cid); boardUi.addCat = cid; boardUi.draft = "";
      const base = Date.now();
      const p = sg.get();
      pendingFocus = "addcard:" + key;
      commit((s) => {
        const t = { id: uuid(), category_id: cid, text, status: "backlog", done_at: null, pos: base, effort: p ? p.effort : "medium", steps: [], updated_at: nowIso() };
        if (p && p.est) t.est = p.est;
        t.lane = p ? p.lane : (LANES.includes(key) ? key : "wait");
        s.tasks.push(t);
      }, p ? `Převzato z hotového úkolu: ${LANE_LABEL[p.lane]}, ${fmtDur(p.est || EST_DEFAULT[p.effort] || 45)}.` : null);
    };
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    const sel = h("select", { class: "add-card-cat", "aria-label": "Kategorie nové karty", on: { change: () => { boardUi.addCat = sel.value; } } },
      ...cats.map((c) => h("option", { value: c.id }, c.name)));
    sel.value = boardUi.addCat;
    return h("form", { class: "add-card", on: { submit: (e) => { e.preventDefault(); submit(); } } },
      area, sg.el,
      h("div", { class: "add-card-row" },
        scope ? null : sel,
        h("button", { class: "btn btn-primary btn-sm", type: "submit" }, "Přidat kartu"),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Zavřít přidávání", on: { click: close } }, icon("x"))));
  }

  function renderBoard() {
    if (drag.active) { drag.dirty = true; return; }
    const scope = boardScope();
    const isCat = ROUTE.name === "kat";
    const cat = isCat ? catById(ROUTE.id) : null;

    $("h-board").textContent = cat ? cat.name : "Nástěnka";
    const dot = $("board-dot");
    dot.hidden = !cat;
    dot.className = cat ? `dot dot-lg c-${cat.color}` : "dot dot-lg";
    $("cat-edit").hidden = !cat;

    // filtr podle kategorie (jen na hlavní nástěnce)
    const fbox = $("board-filter");
    fbox.hidden = isCat;
    if (!isCat) {
      const chip = (id, label, color) => h("button", {
        type: "button", class: "filter-chip" + (color ? ` c-${color}` : ""), "aria-pressed": String(scope === id), "data-k": "bf:" + (id || "all"),
        on: { click: () => { boardUi.filter = id; store.set("stickies:boardfilter", id); render(); } },
      }, color ? h("span", { class: "dot" }) : null, label);
      fbox.replaceChildren(chip("", "Vše"), ...liveCats().map((c) => chip(c.id, c.name, c.color)));
    }

    const capacity = prefs.board === "capacity" && liveCats().length > 0;
    $("board").hidden = capacity;
    $("cap").hidden = !capacity;
    if (capacity) { renderCapacity(scope); return; }

    const board = $("board");
    const boardKey = ROUTE.name + ":" + (ROUTE.id || "");
    const same = boardUi.shown === boardKey;          // při přechodu na jinou nástěnku se začíná zleva a nahoře
    boardUi.shown = boardKey;
    const sx = same ? board.scrollLeft : 0;
    const sy = new Map(same ? qa(".col-cards", board).map((e) => [e.closest(".col").dataset.col, e.scrollTop]) : []);

    if (!liveCats().length) {
      board.replaceChildren(emptyEl("Zatím tu není žádná kategorie", "Kategorie fungují jako štítky karet a jako vlastní nástěnky v boční liště, třeba Práce, Studium nebo Domácnost.",
        h("button", { class: "btn btn-primary", type: "button", on: { click: () => openCatDialog() } }, "Vytvořit kategorii")));
      return;
    }

    board.replaceChildren(...BOARD_COLS.map((def) => {
      const key = def.key;
      const all = boardTasks(key, scope);
      const shown = all;
      const col = h("section", { class: `col col-${key}`, "data-col": key, "aria-label": `${def.label}: ${all.length}` });
      col.append(h("header", { class: "col-head", title: def.hint },
        h("h2", { class: "col-title" }, def.label), h("span", { class: "col-count" }, String(all.length))));
      const list = h("div", { class: "col-cards" }, shown.map((t) => cardEl(t, key, scope)));
      col.append(list);
      if (boardUi.adding === key) {
        col.append(addCardForm(key, scope));
      } else {
        col.append(h("button", { class: "col-add", type: "button", "data-k": "add:" + key, on: { click: () => openBoardAdd(key) } }, icon("plus"), "Přidat kartu"));
      }
      return col;
    }));
    board.scrollLeft = sx;
    qa(".col", board).forEach((c) => { const v = sy.get(c.dataset.col); if (v) c.querySelector(".col-cards").scrollTop = v; });
  }

  function openBoardAdd(key) {
    boardUi.adding = key;
    boardUi.draft = "";
    pendingFocus = "addcard:" + key;
    render();
    const col = document.querySelector(`.col[data-col="${key}"]`);
    if (col) col.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
  }

  /* ---------- Zobrazení „Kapacita hlavy“: hlava má 100 GB a každá věc v ní zabírá místo ---------- */
  const capUi = { tab: "now", draft: "", shown: null, all: false };
  const CAP_GB = { light: 3, medium: 6, hard: 10 };
  const WORRY_GB = 12, SYSTEM_GB = 6, TODAY_MAX = 3, LET_DAYS = 30;
  const DAY_NAMES = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
  const DAY_IN = ["v neděli", "v pondělí", "v úterý", "ve středu", "ve čtvrtek", "v pátek", "v sobotu"];
  const gbOf = (t) => (t.worry ? WORRY_GB : CAP_GB[t.effort]);
  const inDays = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return dayKey(d); };
  const isDeferred = (t) => Boolean(t.back && t.back > dayKey());
  const isToDo = (t) => !t.worry && (t.status === "today" || laneOf(t) === "fire" || laneOf(t) === "doing" || Boolean(t.back && !isDeferred(t)));
  const inHead = (t) => !isDeferred(t) && (laneOf(t) !== "block" || t.status === "today");
  const rankOf = (t) => (t.status === "today" ? 0 : t.back ? 1 : laneOf(t) === "fire" ? 2 : laneOf(t) === "doing" ? 3 : 4);
  function dayLabel(key) {
    if (key === inDays(1)) return "zítra";
    const d = new Date(key + "T12:00:00");
    return key <= inDays(6) ? DAY_IN[d.getDay()] : `${d.getDate()}. ${d.getMonth() + 1}.`;
  }

  /** Z napsaného textu pozná den, naléhavost („!“) nebo starost. Vše jde změnit jedním klepnutím. */
  function readThought(raw) {
    const urgent = /!\s*$/.test(raw);
    const text = raw.replace(/\s*!+\s*$/, "").trim();
    const n = " " + normTxt(text) + " ";
    const worry = !urgent && /( co kdyz | bojim | mam strach | nevim,? jestli | proc jsem | co si o mne | nezvladnu| trapn)/.test(n);
    let back = null;
    if (!urgent && !worry) {
      const days = [/ nedel[ei] /, / pondeli /, / uter[yi] /, / stred[au] /, / ctvrtek /, / pate?k /, / sobot[au] /];
      const i = days.findIndex((re) => re.test(n.replace(/[.,;?]/g, " ")));
      if (i >= 0) back = inDays((i - new Date().getDay() + 7) % 7 || 7);
      else if (/ pozitri /.test(n)) back = inDays(2);
      else if (/ zitra /.test(n)) back = inDays(1);
      else if (/ pristi tyden /.test(n)) back = inDays(((1 - new Date().getDay() + 7) % 7) || 7);
    }
    return { text, urgent, worry, back };
  }

  function capTasks(tab, scope) {
    const pool = tab === "gone" ? state.tasks.filter((t) => !t.deleted && t.let_go) : liveTasks().filter((t) => inHead(t) === (tab === "now"));
    const list = pool.filter((t) => t.status !== "done" && catById(t.category_id) && (!scope || t.category_id === scope));
    if (tab === "later") return list.sort((a, b) => (a.back || "9999").localeCompare(b.back || "9999") || byPos(a, b));
    return list.sort((a, b) => gbOf(b) - gbOf(a) || byPos(a, b));
  }

  function capEdit(id, mutate, msg) {
    commit((s) => { const x = s.tasks.find((y) => y.id === id); if (x) mutate(x); }, msg);
  }
  const letIt = (x) => { x.let_go = true; x.let_at = nowIso(); delete x.plan; delete x.week; delete x.back; x.status = "backlog"; };
  const park = (x, day) => { delete x.let_go; delete x.let_at; delete x.plan; x.status = "backlog"; x.lane = "wait"; x.back = day; };
  const capNow = (t) => capEdit(t.id, (x) => { delete x.let_go; delete x.let_at; delete x.back; delete x.worry; x.lane = "fire"; x.pos = Date.now(); }, "Přesunuto na dnes.");
  const capDrop = (t) => capEdit(t.id, letIt, `Puštěno. Za ${LET_DAYS} dní zmizí.`);

  /** První den, na kterém ještě nečekají tři jiné věci. */
  function roomyDay(load) {
    let n = 1;
    while ((load.get(inDays(n)) || 0) >= TODAY_MAX) n++;
    const day = inDays(n);
    load.set(day, (load.get(day) || 0) + 1);
    return day;
  }
  const dayLoad = (tasks) => tasks.reduce((m, t) => (isDeferred(t) ? m.set(t.back, (m.get(t.back) || 0) + 1) : m), new Map());
  const capLater = (t) => { const day = roomyDay(dayLoad(liveTasks())); capEdit(t.id, (x) => park(x, day), `Vrátí se ${dayLabel(day)}.`); };

  /** Jedno klepnutí: na dnes zůstanou tři věci, zbytek dostane den, starosti se pustí. */
  function freeSpace(scope) {
    const head = capTasks("now", scope);
    const todo = head.filter((t) => !t.worry).sort((a, b) => rankOf(a) - rankOf(b) || byPos(a, b));
    const keep = todo.slice(0, TODAY_MAX), rest = todo.slice(TODAY_MAX), worries = head.filter((t) => t.worry);
    const load = dayLoad(liveTasks());
    const days = new Map(rest.map((t) => [t.id, roomyDay(load)]));
    const freed = [...rest, ...worries].reduce((n, t) => n + gbOf(t), 0);
    commit((s) => {
      for (const x of s.tasks) {
        if (days.has(x.id)) park(x, days.get(x.id));
        else if (worries.some((w) => w.id === x.id)) letIt(x);
        else if (keep.some((k) => k.id === x.id)) { delete x.back; if (x.status !== "today") x.lane = x.lane === "doing" ? "doing" : "fire"; }
      }
    }, `Uvolněno ${freed} GB.`, { ms: 12000 });
  }

  /** Puštěné věci po 30 dnech zmizí. */
  function purgeLetGo() {
    const limit = Date.now() - LET_DAYS * 86400000;
    const old = new Set(state.tasks.filter((t) => !t.deleted && t.let_go && Date.parse(t.let_at || t.updated_at) < limit).map((t) => t.id));
    if (old.size) commit((s) => { for (const x of s.tasks) if (old.has(x.id)) x.deleted = true; }, null);
  }

  function capTile(t, scope, isFocus) {
    const c = catById(t.category_id);
    const tab = capUi.tab;
    const btn = (label, fn, k) => h("button", { type: "button", class: "cap-act", "data-k": k + ":" + t.id, "aria-label": `${label}: ${t.text}`, on: { click: fn } }, label);
    const acts = tab === "gone" ? [btn("Vrátit", () => capNow(t), "capback"), btn("Smazat", () => act.remove(t.id), "capdel")]
      : [tab === "now" ? btn("Později", () => capLater(t), "caplater") : btn("Na dnes", () => capNow(t), "capnow"), btn("Pustit", () => capDrop(t), "capdrop")];
    const title = tab === "gone" ? h("span", { class: "cap-text" }, h("span", null, t.text))
      : h("button", { type: "button", class: "cap-text", "data-k": "capopen:" + t.id, "aria-label": `Otevřít: ${t.text}`, on: { click: () => openEdit(t.id) } }, h("span", null, t.text));
    let meta = `${t.worry ? "Starost, " : ""}${gbOf(t)} GB`;
    if (tab === "later") meta += t.back ? `, vrátí se ${dayLabel(t.back)}` : ", čeká na někoho";
    if (tab === "gone") { const left = Math.max(1, Math.ceil((Date.parse(t.let_at || t.updated_at) + LET_DAYS * 86400000 - Date.now()) / 86400000)); meta = `zmizí za ${left} ${plural(left, "den", "dny", "dní")}`; }
    const size = t.worry ? "hard" : t.effort;
    return h("article", { class: `cap-tile cap-${size} c-${c.color}${t.worry ? " is-worry" : ""}${isFocus ? " is-focus" : ""}`, "data-gb": String(gbOf(t)) },
      h("div", { class: "cap-top" }, title,
        tab === "gone" ? null : h("button", { type: "button", class: "cap-check", "data-k": "capdone:" + t.id, "aria-label": `Hotovo: ${t.text}`, title: "Označit jako hotové", on: { click: (e) => act.complete(t.id, e.currentTarget) } }, icon("circle"))),
      h("div", { class: "cap-foot" },
        h("span", { class: "cap-meta" }, scope ? null : h("span", { class: `dot c-${c.color}` }), scope ? meta : `${c.name} · ${meta}`),
        h("span", { class: "cap-acts" }, acts)));
  }

  /** Pruh úložiště: každá kategorie svou barvou, zbytek je volné místo. */
  function capBar(parts, used) {
    const scale = 100 / Math.max(100, used);
    return h("div", { class: "cap-bar", role: "img", "aria-label": `Obsazeno ${used} ze 100 GB` },
      parts.map(([color, gb]) => { const s = h("span", { class: "cap-seg c-" + color }); s.style.width = gb * scale + "%"; return s; }));
  }

  /** Všechno, co se nevešlo mezi tři hlavní karty: jeden klidný panel se jmény. */
  function capMore(rest) {
    return h("button", { type: "button", class: "cap-more", "data-k": "capall", "aria-label": `Ukázat všechny věci, dalších ${rest.length}`, on: { click: () => { capUi.all = true; pendingFocus = "capback-all"; render(); } } },
      h("strong", null, `Dalších ${rest.length}`),
      h("span", { class: "cap-names" }, rest.slice(0, 12).map((t) => h("span", null, t.text))),
      h("em", null, "Ukázat všechno"));
  }

  function renderCapacity(scope) {
    const now = capTasks("now", scope), later = capTasks("later", scope), gone = capTasks("gone", scope);
    const sum = (l) => l.reduce((n, t) => n + gbOf(t), 0);
    const worries = now.filter((t) => t.worry);
    const used = now.length ? SYSTEM_GB + sum(now) : 0;
    const pct = Math.min(99, used);
    const full = used >= 90;
    const canFree = worries.length > 0 || now.length - worries.length > TODAY_MAX;
    const word = !used ? "Hlava je prázdná." : full ? "Úložiště v hlavě je plné." : pct <= 40 ? "Koukej, kolik je tu místa." : pct <= 70 ? "Ještě se něco vejde." : "Už je to dost. Něco odlož.";

    const tab = (id, label, n) => h("button", { type: "button", class: "cap-tab", "aria-pressed": String(capUi.tab === id), "data-k": "captab:" + id, on: { click: () => { capUi.tab = id; capUi.all = false; render(); } } },
      label, n ? h("sup", null, String(n)) : null);

    // legenda má stejné barvy jako pruh: kategorie, systém a volné místo
    const groups = liveCats().map((c) => [c.name, "c-" + c.color, sum(now.filter((t) => t.category_id === c.id))])
      .concat([["Systém", "k-sys", used ? SYSTEM_GB : 0]]).filter((g) => g[2]);
    const bar = capBar(liveCats().map((c) => [c.color, sum(now.filter((t) => t.category_id === c.id))]).concat([["sys", used ? SYSTEM_GB : 0]]).filter((g) => g[1]), used);
    const legend = h("p", { class: "cap-legend" }, groups.map(([label, cls, gb]) => h("span", { class: "cap-key " + cls }, label, h("b", null, `${gb} GB`))),
      used < 100 ? h("span", { class: "cap-key k-free" }, "Volné", h("b", null, `${100 - used} GB`)) : null);
    // tři věci, na které se teď dívat
    const focus = now.filter((t) => !t.worry).sort((a, b) => rankOf(a) - rankOf(b) || byPos(a, b)).slice(0, TODAY_MAX);

    const input = h("input", { type: "text", class: "cap-input", "data-k": "cap-add", maxlength: "200", placeholder: "Co ti zabírá místo?", "aria-label": "Nová věc z hlavy", value: capUi.draft, on: { input: (e) => { capUi.draft = e.target.value; } } });
    const form = h("form", { class: "cap-add", on: { submit: (e) => {
      e.preventDefault();
      const r = readThought(input.value.trim());
      if (!r.text) return;
      const cats = liveCats();
      const cid = scope || (catById(store.get(K.lastcat, "")) || cats[0]).id;
      capUi.tab = r.back ? "later" : "now";
      input.value = ""; capUi.draft = ""; pendingFocus = "cap-add";
      const task = { id: uuid(), category_id: cid, text: r.text.slice(0, 200), status: "backlog", done_at: null, pos: Date.now(), effort: "medium", lane: r.urgent ? "fire" : "wait", steps: [], updated_at: nowIso() };
      if (r.worry) task.worry = true;
      if (r.back) task.back = r.back;
      commit((s) => { s.tasks.push(task); }, r.back ? `Vrátí se ${dayLabel(r.back)}.` : r.worry ? "Zapsáno jako hlučná myšlenka." : "Přidáno.");
    } } }, input, h("button", { type: "submit", class: "cap-btn" }, "Přidat"));

    const list = { now, later, gone }[capUi.tab];
    const rest = now.filter((t) => !focus.includes(t));
    if (capUi.tab !== "now" || !rest.length) capUi.all = false;
    const overview = capUi.tab === "now" && !capUi.all;
    const empty = { now: "Nic ti nezabírá místo.", later: "Na později tu nic nečeká.", gone: "Zatím jsi nic nepustila." }[capUi.tab];
    const cards = overview ? focus.map((t) => capTile(t, scope, true)) : capUi.tab === "now" ? [...focus, ...rest].map((t) => capTile(t, scope)) : list.map((t) => capTile(t, scope));
    if (overview && rest.length) cards.push(capMore(rest));

    const pctEl = h("span", null, String(pct));
    const grid = cards.length ? h("div", { class: "cap-grid " + (overview ? "is-overview" : "is-list") }, cards) : h("p", { class: "cap-empty" }, empty);
    if (overview) grid.dataset.used = String(used);
    $("cap").replaceChildren(h("div", { class: "cap-inner" },
      h("div", { class: "cap-head" },
        h("p", { class: "cap-pct" + (full ? " is-over" : "") }, pctEl, h("small", null, "%")),
        h("p", { class: "cap-word" }, word),
        h("div", { class: "cap-tabs", role: "group", "aria-label": "Které věci ukázat" }, tab("now", "Teď", 0), tab("later", "Později", later.length), tab("gone", "Pustit", gone.length))),
      bar,
      h("div", { class: "cap-under" }, legend,
        capUi.all ? h("button", { type: "button", class: "cap-btn", "data-k": "capback-all", on: { click: () => { capUi.all = false; pendingFocus = "capall"; render(); } } }, "Zpět na tři") : null,
        canFree ? h("button", { type: "button", class: "cap-btn cap-freeup", "data-k": "capfree", on: { click: () => freeSpace(scope) } }, "Uvolnit místo") : null),
      form, grid));

    layoutCapacity();

    // procento doběhne z předchozí hodnoty, ať je vidět, kolik místa přibylo
    const from = capUi.shown; capUi.shown = pct;
    if (from !== null && from !== pct && !reduceMotion() && !document.hidden) {
      const t0 = performance.now();
      const step = (now_) => { const k = Math.min(1, (now_ - t0) / 600); pctEl.textContent = String(Math.round(from + (pct - from) * (1 - (1 - k) ** 3))); if (k < 1 && pctEl.isConnected) requestAnimationFrame(step); };
      pctEl.textContent = String(from);
      requestAnimationFrame(step);
    }
  }

  /* Na monitoru je přehled na jednu obrazovku: první věc na řadě vlevo přes celou výšku, další dvě vedle ní pod sebou,
     zbytek je v panelu vpravo. Když nic dalšího není, prázdné místo zůstane vidět. */
  const capFitMq = window.matchMedia("(min-width: 861px) and (min-height: 600px)");

  /** Text co největší, ale slova se nikdy nedělí. */
  function fitText(tile) {
    const box = tile.querySelector(".cap-text"), span = box && box.firstElementChild;
    if (!span || !box.clientWidth) return;
    span.className = ""; span.style.webkitLineClamp = "";   // měří se nezkrácený text
    let lo = 14, hi = capFitMq.matches ? 60 : 32;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      box.style.fontSize = mid + "px";
      if (span.scrollWidth <= box.clientWidth && span.offsetWidth <= box.clientWidth && span.offsetHeight <= box.clientHeight) lo = mid; else hi = mid - 1;
    }
    box.style.fontSize = lo + "px";
    // dlouhé slovo, které se nevejde ani ve 14 px, se zkrátí třemi tečkami; celé je v úpravě úkolu
    if (span.scrollWidth > box.clientWidth || span.offsetHeight > box.clientHeight) {
      span.className = "is-cut";
      span.style.webkitLineClamp = String(Math.max(1, Math.floor(box.clientHeight / (lo * 1.15))));
    }
  }

  function layoutCapacity() {
    const root = $("cap"), grid = root.querySelector(".cap-grid");
    const fit = capFitMq.matches;
    root.classList.toggle("is-fit", fit);
    if (!grid || root.hidden) return;
    const tiles = qa(".cap-tile", grid), more = grid.querySelector(".cap-more");
    for (const el of [...tiles, more]) if (el) el.removeAttribute("style");
    if (!grid.classList.contains("is-overview")) return;
    if (!fit) { tiles.forEach(fitText); return; }
    const W = grid.clientWidth, H = grid.clientHeight, GAP = 12;
    if (!W || !H) return;
    const side = more ? Math.round(Math.max(220, Math.min(320, W * 0.27))) : 0;
    if (more) Object.assign(more.style, { left: W - side + "px", top: "0px", width: side + "px", height: H + "px" });
    if (!tiles.length) return;
    // bez panelu zaberou karty jen část šířky, aby bylo volné místo vidět
    const area = more ? W - side - GAP : Math.min(W, Math.max(W * Number(grid.dataset.used) / 100, tiles.length * 220));
    // šířky a výšky podle GB; první na řadě má váhu dvojnásobnou, ať je jasné, kde začít
    const gb = tiles.map((el) => Number(el.dataset.gb));
    const put = (el, x, y, w, hh) => Object.assign(el.style, { left: x + "px", top: y + "px", width: w + "px", height: hh + "px" });
    const left = tiles.length === 1 ? area : Math.round((area - GAP) * Math.min(0.65, Math.max(0.5, (gb[0] * 2) / (gb[0] * 2 + gb[1] + (gb[2] || 0)))));
    put(tiles[0], 0, 0, left, H);
    if (tiles.length === 2) put(tiles[1], left + GAP, 0, area - left - GAP, H);
    if (tiles.length === 3) {
      const top = Math.round((H - GAP) * Math.min(0.6, Math.max(0.4, gb[1] / (gb[1] + gb[2]))));
      put(tiles[1], left + GAP, 0, area - left - GAP, top);
      put(tiles[2], left + GAP, top + GAP, area - left - GAP, H - top - GAP);
    }
    tiles.forEach(fitText);
  }

  let capResize = 0;
  window.addEventListener("resize", () => { cancelAnimationFrame(capResize); capResize = requestAnimationFrame(layoutCapacity); });
  if (document.fonts) document.fonts.ready.then(() => layoutCapacity());

  /* ---------- Menu karty (Přesunout, Upravit, Smazat) ---------- */
  let cardMenu = null;
  function closeCardMenu() {
    if (!cardMenu) return;
    const { el, anchor } = cardMenu;
    el.remove(); cardMenu = null;
    document.removeEventListener("pointerdown", onMenuOutside, true);
    document.removeEventListener("keydown", onMenuKey, true);
    window.removeEventListener("resize", closeCardMenu);
    if (anchor && anchor.isConnected && document.activeElement === document.body) anchor.focus({ preventScroll: true });
  }
  function onMenuOutside(e) { if (cardMenu && !cardMenu.el.contains(e.target)) closeCardMenu(); }
  function onMenuKey(e) {
    if (!cardMenu) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeCardMenu(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const items = qa("button", cardMenu.el), i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    }
  }

  function moveTo(id, key, silent) {
    const t = taskById(id);
    if (!t || colOf(t) === key) return;
    if (key === "done") { act.complete(id, document.querySelector(`.card[data-id="${CSS.escape(id)}"]`)); return; }
    const label = BOARD_COLS.find((c) => c.key === key).label;
    commit((s) => { const x = s.tasks.find((y) => y.id === id); applyCol(x, key); x.pos = Date.now(); }, silent ? null : `Přesunuto: ${label}.`);
  }

  function openCardMenu(t, anchor) {
    closeCardMenu();
    const cur = colOf(t);
    const item = (label, fn, cls) => h("button", { type: "button", role: "menuitem", class: "menu-item" + (cls ? " " + cls : ""), on: { click: () => { closeCardMenu(); fn(); } } }, label);
    const el = h("div", { class: "card-menu", role: "menu", "aria-label": "Možnosti karty" },
      h("p", { class: "menu-head" }, "Přesunout do"),
      ...BOARD_COLS.filter((c) => c.key !== cur).map((c) => item(c.label, () => moveTo(t.id, c.key))),
      h("hr", { class: "menu-sep" }),
      item("Upravit kartu", () => openEdit(t.id)),
      cur !== "done" ? item(t.plan ? "Změnit blok v plánovači" : "Naplánovat…", () => openPlanDialog({ id: t.id })) : null,
      cur !== "done" ? item("Rozepsat na kroky", () => openEdit(t.id, { steps: true })) : null,
      item("Smazat", () => act.remove(t.id), "is-danger"));
    document.body.append(el);
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth, hh = el.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
    const top = r.bottom + 6 + hh > window.innerHeight - 8 ? Math.max(8, r.top - hh - 6) : r.bottom + 6;
    el.style.left = left + "px"; el.style.top = top + "px";
    cardMenu = { el, anchor };
    document.addEventListener("pointerdown", onMenuOutside, true);
    document.addEventListener("keydown", onMenuKey, true);
    window.addEventListener("resize", closeCardMenu);
    const first = el.querySelector("button"); if (first) first.focus({ preventScroll: true });
  }

  /* ---------- Tažení karet (myš, dotyk po podržení, Esc ruší) ---------- */
  const drag = { id: null, card: null, ph: null, ghost: null, active: false, dirty: false, justDragged: false,
    sx: 0, sy: 0, x: 0, y: 0, ox: 0, oy: 0, type: "", timer: null, raf: 0, rect: null };

  function dragCleanup() {
    clearTimeout(drag.timer); drag.timer = null;
    cancelAnimationFrame(drag.raf); drag.raf = 0;
    document.removeEventListener("pointermove", onDragMove);
    document.removeEventListener("pointerup", onDragUp);
    document.removeEventListener("pointercancel", onDragCancel);
    document.removeEventListener("keydown", onDragKey, true);
    document.removeEventListener("touchmove", blockTouch);
    document.body.classList.remove("is-dragging");
    qa(".col.is-over").forEach((c) => c.classList.remove("is-over"));
    if (drag.ghost) drag.ghost.remove();
    if (drag.ph) drag.ph.remove();
    if (drag.card) drag.card.hidden = false;
    const wasActive = drag.active, dirty = drag.dirty;
    drag.active = false; drag.ghost = drag.ph = drag.card = null; drag.id = null; drag.dirty = false;
    if (wasActive) {
      drag.justDragged = true;
      setTimeout(() => { drag.justDragged = false; }, 60);
      if (dirty) render();
    }
  }
  const blockTouch = (e) => { if (drag.active) e.preventDefault(); };

  function dragStart() {
    clearTimeout(drag.timer); drag.timer = null;
    const card = drag.card;
    if (!card || !card.isConnected) { dragCleanup(); return; }
    closeCardMenu();
    const r = card.getBoundingClientRect();
    drag.rect = r;
    drag.ox = drag.x - r.left; drag.oy = drag.y - r.top;
    drag.ghost = card.cloneNode(true);
    drag.ghost.removeAttribute("data-k"); drag.ghost.removeAttribute("tabindex");
    drag.ghost.classList.add("card-ghost");
    drag.ghost.style.width = r.width + "px";
    drag.ghost.style.left = r.left + "px"; drag.ghost.style.top = r.top + "px";
    drag.ph = h("div", { class: "card-ph" });
    drag.ph.style.height = r.height + "px";
    card.after(drag.ph);
    card.hidden = true;
    document.body.append(drag.ghost);
    document.body.classList.add("is-dragging");
    drag.active = true;
    try { $("board").setPointerCapture(drag.pid); } catch { /* nic */ }
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch { /* nic */ } }
    document.addEventListener("keydown", onDragKey, true);
    document.addEventListener("touchmove", blockTouch, { passive: false });
    drag.raf = requestAnimationFrame(dragLoop);
  }

  function dragPlace() {
    const under = document.elementFromPoint(drag.x, drag.y);
    const col = under && under.closest ? under.closest(".col") : null;
    if (!col) return;
    const list = col.querySelector(".col-cards");
    const cards = qa(".card", list).filter((c) => !c.hidden);
    let before = null;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (drag.y < r.top + r.height / 2) { before = c; break; }
    }
    if (before) { if (drag.ph.nextElementSibling !== before) list.insertBefore(drag.ph, before); }
    else if (list.lastElementChild !== drag.ph) list.append(drag.ph);
    qa(".col").forEach((c) => c.classList.toggle("is-over", c === col));
  }

  function dragLoop() {
    if (!drag.active) return;
    const board = $("board"), br = board.getBoundingClientRect();
    const edge = 56, speed = 14;
    if (drag.x < br.left + edge) board.scrollLeft -= speed;
    else if (drag.x > br.right - edge) board.scrollLeft += speed;
    const under = document.elementFromPoint(drag.x, drag.y);
    const list = under && under.closest ? under.closest(".col") : null;
    const cards = list ? list.querySelector(".col-cards") : null;
    if (cards) {
      const r = cards.getBoundingClientRect();
      if (drag.y < r.top + edge) cards.scrollTop -= speed;
      else if (drag.y > r.bottom - edge) cards.scrollTop += speed;
    }
    dragPlace();
    drag.raf = requestAnimationFrame(dragLoop);
  }

  function onDragMove(e) {
    if (e.pointerId !== drag.pid) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.active) {
      const dist = Math.hypot(drag.x - drag.sx, drag.y - drag.sy);
      if (drag.type === "mouse") { if (dist > 5) dragStart(); }
      else if (dist > 9) dragCleanup();          // prst se hýbe dřív než po podržení: jde o posouvání stránky
      return;
    }
    e.preventDefault();
    drag.ghost.style.left = drag.x - drag.ox + "px";
    drag.ghost.style.top = drag.y - drag.oy + "px";
  }

  function onDragKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dragCleanup(); } }
  function onDragCancel(e) { if (e.pointerId === drag.pid) dragCleanup(); }

  function onDragUp(e) {
    if (e.pointerId !== drag.pid) return;
    if (!drag.active) { dragCleanup(); return; }
    const id = drag.id, col = drag.ph.closest(".col");
    if (!col) { dragCleanup(); return; }
    const key = col.dataset.col;
    const sibling = (el, dir) => { let n = dir < 0 ? el.previousElementSibling : el.nextElementSibling; while (n && !n.classList.contains("card")) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling; return n; };
    const prev = sibling(drag.ph, -1), next = sibling(drag.ph, 1);
    const prevT = prev ? taskById(prev.dataset.id) : null, nextT = next ? taskById(next.dataset.id) : null;
    const rect = drag.ghost.getBoundingClientRect();
    dragCleanup();
    dropCard(id, key, prevT, nextT, rect);
  }

  function dropCard(id, key, prevT, nextT, rect) {
    const t = taskById(id);
    if (!t) return;
    const from = colOf(t);
    if (key === "done") {
      if (from === "done") return;
      act.complete(id, { getBoundingClientRect: () => rect });
      return;
    }
    let pos = t.pos;
    if (prevT && nextT) pos = nextT.pos > prevT.pos ? (prevT.pos + nextT.pos) / 2 : prevT.pos + 0.5;
    else if (prevT) pos = prevT.pos + 1000;
    else if (nextT) pos = nextT.pos - 1000;
    if (from === key && pos === t.pos) return;
    const label = BOARD_COLS.find((c) => c.key === key).label;
    commit((s) => { const x = s.tasks.find((y) => y.id === id); applyCol(x, key); x.pos = pos; }, from === key ? null : `Přesunuto: ${label}.`);
  }

  $("board").addEventListener("pointerdown", (e) => {
    if (e.button > 0 || drag.id) return;
    const card = e.target.closest ? e.target.closest(".card") : null;
    if (!card || e.target.closest("button,a,input,select,textarea")) return;
    drag.id = card.dataset.id; drag.card = card; drag.pid = e.pointerId;
    drag.type = e.pointerType === "mouse" ? "mouse" : "touch";
    drag.sx = drag.x = e.clientX; drag.sy = drag.y = e.clientY;
    document.addEventListener("pointermove", onDragMove, { passive: false });
    document.addEventListener("pointerup", onDragUp);
    document.addEventListener("pointercancel", onDragCancel);
    if (drag.type === "touch") drag.timer = setTimeout(dragStart, 260);
  });
  $("board").addEventListener("dragstart", (e) => e.preventDefault());

  /* =====================================================================
     Plánovač (styl Trello Planner): karty do časových bloků
     Blok říká, KDY na kartě budeš pracovat. Není to termín: nic nehoří, když ho nestihneš.
     Blok je uložený u úkolu jako plan = { d: "RRRR-MM-DD", s: začátek v minutách od půlnoci, m: délka v minutách }.
     ===================================================================== */
  const PLAN_STEP = 15;
  const PLAN_LENS = [15, 30, 45, 60, 90, 120, 180, 240];
  const WD_SHORT = ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"];
  const planSet = Object.assign({ from: 7, to: 21, view: "", cal: true }, store.get("stickies:plannerset", {}));
  const planUi = { date: dayKey(), hidePlanned: true, cat: "", shown: false };
  const savePlanSet = () => store.set("stickies:plannerset", planSet);
  const planView = () => (planSet.view === "day" || planSet.view === "week" ? planSet.view : isMobile() ? "day" : "week");
  const planHH = () => (isMobile() ? 60 : 52);
  const fmtHM = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  const dAdd = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; };
  const dMonday = (d) => dAdd(d, -((d.getDay() + 6) % 7));
  const planned = () => liveTasks().filter((t) => t.plan && catById(t.category_id));
  const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };

  /** Krátký popis bloku pro kartu: Dnes 9:00, Zítra 14:30, Čt 9:00 nebo 24. 12. 9:00. */
  function planLabel(p) {
    const today = parseDay(dayKey()), d = parseDay(p.d), diff = Math.round((d - today) / 86400000);
    const day = diff === 0 ? "Dnes" : diff === 1 ? "Zítra" : diff > 1 && diff < 7 ? WD_SHORT[(d.getDay() + 6) % 7] : `${d.getDate()}. ${d.getMonth() + 1}.`;
    return `${day} ${fmtHM(p.s)}`;
  }

  /** Uloží (nebo zruší, plan = null) blok. Naplánování na dnešek přesune kartu ze zásobníku do Dnes. */
  function setPlan(id, plan, quiet) {
    const t = taskById(id);
    if (!t) return;
    let moved = false;
    commit((s) => {
      const x = s.tasks.find((y) => y.id === id);
      if (!plan) { delete x.plan; return; }
      x.plan = { d: plan.d, s: plan.s, m: plan.m };
      if (plan.d === dayKey() && x.status === "backlog") { x.status = "today"; x.pos = Date.now(); moved = true; }
    }, quiet ? null : !plan ? "Blok zrušen." : moved ? `Naplánováno ${planLabel(plan).toLowerCase()} a přesunuto do Dnes.` : `Naplánováno: ${planLabel(plan)}.`);
  }

  /* ---------- Vykreslení ---------- */
  function planRange() {
    const base = parseDay(planUi.date), wk = planView() === "week";
    const first = wk ? dMonday(base) : base;
    return Array.from({ length: wk ? 7 : 1 }, (_, i) => dAdd(first, i));
  }


  /* ---------- Kalendáře (Google, Apple, Outlook): události jen ke čtení ---------- */
  const calList = () => liveMind().filter((x) => x.kind === "calendar" && x.url);
  const calShown = () => planSet.cal !== false;
  const calCache = new Map();           // id → { key, at, events, err, loading }
  const CAL_TTL = 5 * 60 * 1000;
  const calSignedIn = () => Boolean(window.StickiesCloud && window.StickiesCloud.session && window.StickiesCloud.session());
  const calTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Prague"; } catch { return "Europe/Prague"; } };
  const CAL_ERR = {
    auth: "Přihlas se, kalendáře se načítají přes tvůj účet.", "bad-url": "Odkaz nevypadá jako kalendář z Googlu, iCloudu nebo Outlooku.",
    "not-ics": "Odkaz nevrací kalendář. Zkopíruj adresu ve formátu iCal.", "too-big": "Kalendář je moc velký.", "fetch-failed": "Kalendář se nepodařilo stáhnout.",
    "http-404": "Odkaz už neplatí (404). Zkopíruj nový.", "http-403": "Přístup odmítnut (403). Zkopíruj nový odkaz.", offline: "Server je nedostupný.",
  };
  const calErrText = (c) => CAL_ERR[c] || (String(c).startsWith("http-") ? "Kalendář vrátil chybu " + String(c).slice(5) + "." : "Kalendář se nepodařilo načíst.");

  function calWindow() {
    const days = planRange();
    return { from: dayKey(days[0]), to: dayKey(dAdd(days[days.length - 1], 1)) };
  }
  /** Stáhne chybějící nebo zastaralé kalendáře pro zobrazené dny; po každém dokončení překreslí plán. */
  function ensureCalendars(force) {
    if (!calShown() || !calSignedIn()) return;
    const { from, to } = calWindow(), key = from + "|" + to;
    for (const c of calList()) {
      if (c.off) continue;
      const hit = calCache.get(c.id);
      if (hit && hit.loading && hit.key === key) continue;
      if (!force && hit && hit.key === key && hit.url === c.url && Date.now() - hit.at < CAL_TTL) continue;
      const entry = { key, url: c.url, at: Date.now(), events: hit && hit.url === c.url ? hit.events : [], err: "", loading: true };
      calCache.set(c.id, entry);
      window.StickiesCloud.callFn("calendar-feed", { url: c.url, from, to, tz: calTz() }).then((r) => {
        entry.events = Array.isArray(r.events) ? r.events : []; entry.err = ""; entry.truncated = Boolean(r.truncated);
      }).catch((e) => {
        const m = e && e.message;
        entry.err = m && CAL_ERR[m] ? m : e && e.status === 0 ? "offline" : e && e.status === 401 ? "auth" : e && e.status ? "http-" + e.status : "fetch-failed";
      }).finally(() => {
        entry.loading = false; entry.at = Date.now();
        if (calCache.get(c.id) === entry) { if (ROUTE.name === "plan") renderPlan(); renderCalDialog(); }
      });
    }
  }
  /** Události kalendářů pro jeden den: [{ cal, t, l, s, e }] v minutách od půlnoci, nebo { ad: true }. */
  function calEventsFor(dateKey, daysCache) {
    const out = [];
    if (!calShown()) return out;
    const d0 = parseDay(dateKey), startMs = d0.getTime(), endMs = dAdd(d0, 1).getTime();
    for (const c of calList()) {
      if (c.off) continue;
      const hit = calCache.get(c.id);
      if (!hit) continue;
      for (const ev of hit.events) {
        if (ev.ad) { if (ev.d <= dateKey && dateKey < ev.d2) out.push({ cal: c, t: ev.t, l: ev.l, ad: true }); continue; }
        if (ev.s >= endMs || ev.e < startMs || (ev.e === ev.s && ev.s < startMs)) continue;
        if (ev.e > ev.s && ev.e <= startMs) continue;
        out.push({ cal: c, t: ev.t, l: ev.l, s: Math.max(0, Math.round((Math.max(ev.s, startMs) - startMs) / 60000)), e: Math.min(1440, Math.round((Math.min(ev.e, endMs) - startMs) / 60000)), s0: ev.s, e0: ev.e });
      }
    }
    return out.sort((a, b) => (a.s || 0) - (b.s || 0));
  }
  function calEventEl(ev, lo, hi, hh) {
    const s = Math.max(ev.s, lo), e = Math.min(Math.max(ev.e, ev.s + 20), hi);
    if (e <= s) return null;
    const hm = (ms) => new Date(ms).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    return h("div", {
      class: "cev", style: `top:${((s - lo) / 60) * hh}px;height:${Math.max(18, ((e - s) / 60) * hh - 2)}px;--cc:${ev.cal.color}`,
      title: `${ev.cal.text}: ${ev.t}${ev.l ? " (" + ev.l + ")" : ""}`, "aria-label": `Kalendář ${ev.cal.text}: ${ev.t}, ${hm(ev.s0)} až ${hm(ev.e0)}`,
    }, h("span", { class: "cev-t" }, ev.t), e - s >= 45 && ev.l ? h("span", { class: "cev-l" }, ev.l) : null);
  }

  /* dialog Kalendáře */
  const CAL_COLOR_NAMES = { "#4a7fb5": "Modrá", "#b5654a": "Cihlová", "#7a5aa8": "Fialová", "#3d8b6e": "Zelená", "#b08a2e": "Hořčicová", "#a8527a": "Růžová" };
  const calUi = { pick: "", newColor: CAL_COLORS[0] };
  const swatches = (cur, onPick) => CAL_COLORS.map((c) => h("button", {
    type: "button", class: "cal-sw" + (c === cur ? " is-on" : ""), style: `--cc:${c}`, role: "radio", "aria-checked": String(c === cur),
    "aria-label": CAL_COLOR_NAMES[c], title: CAL_COLOR_NAMES[c], on: { click: () => onPick(c) },
  }));
  function renderCalDialog() {
    const dlg = $("cal-dialog");
    if (!dlg || !dlg.open) return;
    const signed = calSignedIn(), list = calList();
    $("cal-master").checked = calShown();
    $("cal-colors").replaceChildren(...swatches(calUi.newColor, (c) => { calUi.newColor = c; renderCalDialog(); }));
    $("cal-note").hidden = signed;
    $("cal-add").querySelectorAll("input,button").forEach((el) => { el.disabled = !signed; });
    const box = $("cal-list");
    box.replaceChildren(...(list.length ? list.map((c) => {
      const hit = calCache.get(c.id);
      const st = c.off ? "Schovaný" : !signed ? "" : hit ? (hit.loading ? "Načítám…" : hit.err ? calErrText(hit.err) : `${hit.events.length} událostí v zobrazeném období`) : "";
      return h("li", { class: "cal-row", style: `--cc:${c.color}` },
        h("label", { class: "cal-vis", title: "Zobrazit v plánu" }, h("input", { type: "checkbox", ...(c.off ? {} : { checked: "" }), "aria-label": `Zobrazit kalendář ${c.text}`, on: { change: (e) => { editMind(c.id, (x) => { if (e.target.checked) delete x.off; else x.off = true; x.updated_at = nowIso(); }); if (e.target.checked) ensureCalendars(); } } }), h("span", { class: "cal-dot" })),
        h("div", { class: "cal-info" }, h("b", null, c.text), h("small", { class: hit && hit.err && !c.off ? "is-err" : "" }, st)),
        h("button", { type: "button", class: "cal-colorbtn", "aria-label": `Změnit barvu kalendáře ${c.text}`, "aria-expanded": String(calUi.pick === c.id), title: "Změnit barvu", on: { click: () => { calUi.pick = calUi.pick === c.id ? "" : c.id; renderCalDialog(); } } }, h("span", { class: "cal-sw is-on", style: `--cc:${c.color}` })),
        calUi.pick === c.id ? h("div", { class: "cal-pick", role: "radiogroup", "aria-label": "Barva kalendáře" }, ...swatches(c.color, (col) => { calUi.pick = ""; editMind(c.id, (x) => { x.color = col; x.updated_at = nowIso(); }); if (ROUTE.name === "plan") renderPlan(); renderCalDialog(); })) : null,
        h("button", { type: "button", class: "icon-btn", "aria-label": `Odebrat kalendář ${c.text}`, on: { click: () => { editMind(c.id, (x) => { x.deleted = true; x.updated_at = nowIso(); }, "Kalendář odebrán."); calCache.delete(c.id); renderCalDialog(); } } }, icon("trash")));
    }) : [h("li", { class: "cal-empty" }, "Zatím žádný kalendář. Vlož odkaz níže.")]));
  }
  function openCalDialog() {
    $("cal-dialog").showModal();
    renderCalDialog();
    ensureCalendars();
  }
  function setCalShown(on) {
    planSet.cal = on; savePlanSet();
    if (on) ensureCalendars();
    if (ROUTE.name === "plan") renderPlan();
    renderCalDialog();
  }

  function renderPlan() {
    if (pd.active) { pd.dirty = true; return; }
    const days = planRange(), keys = days.map(dayKey), hh = planHH();
    const blocks = planned().filter((t) => keys.includes(t.plan.d));
    let lo = planSet.from * 60, hi = planSet.to * 60;
    for (const t of blocks) { lo = Math.min(lo, Math.floor(t.plan.s / 60) * 60); hi = Math.max(hi, Math.ceil((t.plan.s + t.plan.m) / 60) * 60); }
    pd.lo = lo; pd.hi = hi; pd.hh = hh;

    // hlavička
    const first = days[0], last = days[days.length - 1];
    $("plan-range").textContent = days.length === 1
      ? first.toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "numeric" })
      : `${first.getDate()}. ${first.getMonth() + 1}. – ${last.getDate()}. ${last.getMonth() + 1}. ${last.getFullYear()}`;
    $("plan-view").replaceChildren(...[["day", "Den"], ["week", "Týden"]].map(([v, l]) => h("button", {
      type: "button", class: "filter-chip", "aria-pressed": String(planView() === v), "data-k": "pview:" + v,
      on: { click: () => { planSet.view = v; savePlanSet(); render(); } },
    }, l)));
    const hourOpts = (from, to, cur) => { const arr = []; for (let i = from; i <= to; i++) arr.push(h("option", { value: String(i), ...(i === cur ? { selected: "" } : {}) }, i + ":00")); return arr; };
    $("plan-from").replaceChildren(...hourOpts(0, 20, planSet.from));
    $("plan-to").replaceChildren(...hourOpts(4, 24, planSet.to));
    $("plan-from").value = String(planSet.from); $("plan-to").value = String(planSet.to);

    // kalendář
    const cal = $("plan-cal");
    const sx = $("plan-scroll").scrollTop;
    cal.style.setProperty("--n", String(days.length));
    cal.style.setProperty("--hh", hh + "px");
    cal.style.setProperty("--rows", String((hi - lo) / 60));
    const cells = [h("div", { class: "ph ph-corner" })];
    days.forEach((d, i) => {
      const k = keys[i], mine = blocks.filter((t) => t.plan.d === k);
      const ads = calEventsFor(k).filter((x) => x.ad);
      const total = mine.filter((t) => t.status !== "done").reduce((a, t) => a + t.plan.m, 0);
      const cap = (planSet.to - planSet.from) * 60;
      cells.push(h("div", { class: "ph" + (k === dayKey() ? " is-today" : "") },
        h("span", { class: "ph-wd" }, WD_SHORT[(d.getDay() + 6) % 7]),
        h("span", { class: "ph-d" }, `${d.getDate()}. ${d.getMonth() + 1}.`),
        total ? h("span", { class: "ph-sum" + (total > cap * 0.8 ? " is-full" : ""), title: total > cap * 0.8 ? "Hodně na jeden den, něco můžeš přesunout." : "Naplánováno" }, fmtDur(total)) : null,
        ads.length ? h("div", { class: "ph-ad" }, ...ads.slice(0, 3).map((a) => h("span", { class: "ph-ad-i", style: `--cc:${a.cal.color}`, title: `${a.cal.text}: ${a.t}` }, a.t)), ads.length > 3 ? h("span", { class: "ph-ad-more" }, `+${ads.length - 3}`) : null) : null));
    });
    const gutter = h("div", { class: "pgutter" }, Array.from({ length: (hi - lo) / 60 }, (_, i) => h("span", { class: "ptime" }, `${lo / 60 + i}:00`)));
    cells.push(gutter);
    days.forEach((d, i) => {
      const k = keys[i];
      const body = h("div", { class: "pday-body" + (k === dayKey() ? " is-today" : ""), "data-date": k, role: "group", "aria-label": `Plán na ${d.toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "numeric" })}` });
      calEventsFor(k).filter((x) => !x.ad).forEach((ev) => { const el = calEventEl(ev, lo, hi, hh); if (el) body.append(el); });
      blocks.filter((t) => t.plan.d === k).sort((a, b) => a.plan.s - b.plan.s).forEach((t) => body.append(blockEl(t, lo, hh)));
      if (k === dayKey()) {
        const n = nowMin();
        if (n >= lo && n <= hi) body.append(h("div", { class: "pnow", style: `top:${((n - lo) / 60) * hh}px`, "aria-hidden": "true" }));
      }
      body.addEventListener("click", (e) => {
        if (pd.justDragged || e.target.closest(".pblock")) return;
        const r = body.getBoundingClientRect();
        const s = Math.max(lo, Math.min(hi - 60, Math.floor(((e.clientY - r.top) / hh * 60 + lo) / PLAN_STEP) * PLAN_STEP));
        openPlanDialog({ date: k, start: s });
      });
      cells.push(body);
    });
    cal.replaceChildren(...cells);
    $("plan-calshow").setAttribute("aria-pressed", String(calShown()));
    $("plan-calshow-t").textContent = calShown() ? "Schovat kalendář" : "Zobrazit kalendář";
    ensureCalendars();
    $("plan-scroll").scrollTop = planUi.shown ? sx : Math.max(0, ((Math.max(lo, Math.min(nowMin(), hi - 120)) - lo) / 60) * hh - 70);
    planUi.shown = true;
    renderPlanTray();
    renderEnergy();
    renderPlanEnergy();
  }

  function blockEl(t, lo, hh) {
    const c = catById(t.category_id) || { color: "violet" };
    const p = t.plan, done = t.status === "done";
    const past = !done && p.d < dayKey() || (!done && p.d === dayKey() && p.s + p.m < nowMin());
    const el = h("article", {
      class: `pblock c-${c.color}${done ? " is-done" : ""}${past ? " is-past" : ""}`, "data-id": t.id, tabindex: "0", role: "button", "data-k": "block:" + t.id,
      "aria-label": `${t.text}, ${fmtHM(p.s)} až ${fmtHM(p.s + p.m)}. Upravit blok.`,
      style: `top:${((p.s - lo) / 60) * hh}px;height:${Math.max(22, (p.m / 60) * hh - 2)}px`,
    });
    const check = h("button", {
      class: "pcheck", type: "button", "data-k": "pcheck:" + t.id, "aria-label": done ? `Vrátit mezi otevřené: ${t.text}` : `Hotovo: ${t.text}`,
      on: { click: (e) => { e.stopPropagation(); done ? boardReopen(t) : act.complete(t.id, e.currentTarget); } },
    }, icon(done ? "check-filled" : "circle"));
    el.append(check, h("div", { class: "pb-text" }, h("p", { class: "pb-title" }, t.text), p.m >= 45 ? h("p", { class: "pb-time" }, `${fmtHM(p.s)}–${fmtHM(p.s + p.m)}`) : null),
      h("div", { class: "pgrip", title: "Změnit délku", "aria-hidden": "true" }));
    el.addEventListener("click", () => { if (!pd.justDragged) openPlanDialog({ id: t.id }); });
    el.addEventListener("keydown", (e) => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPlanDialog({ id: t.id }); } });
    el.addEventListener("contextmenu", (e) => { if (e.pointerType === "touch" || pd.active || pd.timer) e.preventDefault(); });
    return el;
  }

  function renderPlanTray() {
    const tray = $("plan-tray");
    const scope = planUi.cat;
    const head = h("div", { class: "tray-head" },
      h("h2", null, "Karty"),
      h("label", { class: "tray-check" }, h("input", { type: "checkbox", ...(planUi.hidePlanned ? { checked: "" } : {}), on: { change: (e) => { planUi.hidePlanned = e.target.checked; render(); } } }), "Jen nenaplánované"));
    const catSel = h("select", { class: "tray-cat", "aria-label": "Kategorie", "data-k": "traycat", on: { change: (e) => { planUi.cat = e.target.value; render(); } } },
      h("option", { value: "" }, "Všechny kategorie"), ...liveCats().map((c) => h("option", { value: c.id }, c.name)));
    catSel.value = scope;
    const groups = BOARD_COLS.filter((c) => c.key !== "done" && c.key !== "block").map((def) => {
      let list = boardTasks(def.key, scope);
      if (planUi.hidePlanned) list = list.filter((t) => !t.plan);
      if (!list.length) return null;
      return h("section", { class: "tray-group" }, h("h3", null, def.label, h("span", null, String(list.length))),
        ...list.map((t) => {
          const c = catById(t.category_id) || { color: "violet" };
          return h("article", { class: `tcard c-${c.color}`, "data-id": t.id, tabindex: "0", role: "button", "data-k": "tcard:" + t.id, "aria-label": `${t.text}. Naplánovat.` },
            h("p", { class: "tc-text" }, t.text),
            h("div", { class: "tc-meta" },
              h("span", { class: "badge" }, icon("clock"), "~" + fmtDur(estOf(t))),
              t.plan ? h("span", { class: "badge badge-week" }, planLabel(t.plan)) : null));
        }));
    }).filter(Boolean);
    tray.replaceChildren(head, catSel, ...(groups.length ? groups : [h("p", { class: "tray-empty" }, planUi.hidePlanned ? "Všechno je naplánované nebo hotové." : "Žádné otevřené karty.")]));
    qa(".tcard", tray).forEach((el) => {
      el.addEventListener("click", () => { if (!pd.justDragged) openPlanDialog({ id: el.dataset.id }); });
      el.addEventListener("keydown", (e) => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPlanDialog({ id: el.dataset.id }); } });
    });
  }

  /** Kompaktní energie v plánu: tři předvolby energie a vytížení, doporučení jednou větou. Ukládá přes skrytý panel Stav dne. */
  function renderPlanEnergy() {
    const box = $("plan-energy");
    const v = dayValues(), rec = Plan.recommend(v.energy, v.load);
    const near = (kind, cur) => PRESETS[kind].reduce((b, p) => (Math.abs(p[0] - cur) < Math.abs(b[0] - cur) ? p : b))[0];
    const row = (kind, label, cur) => h("div", { class: "pe-row" },
      h("span", { class: "pe-lbl" }, `${label} · ${cur} %`),
      h("div", { class: "pe-seg", role: "group", "aria-label": label }, ...PRESETS[kind].map(([val, txt]) =>
        h("button", { type: "button", class: "pe-btn", "aria-pressed": String(near(kind, cur) === val), "data-k": `pe:${kind}:${val}`, on: { click: () => setSlider(kind + "-range", val) } }, txt))));
    const words = [];
    if (rec.hard) words.push(`${rec.hard} ${plural(rec.hard, "náročný", "náročné", "náročných")}`);
    if (rec.medium) words.push(`${rec.medium} ${plural(rec.medium, "střední", "střední", "středních")}`);
    if (rec.light) words.push(`${rec.light} ${plural(rec.light, "lehký", "lehké", "lehkých")}`);
    box.replaceChildren(
      h("div", { class: "pe-head" }, h("h2", null, "Energie dnes"), h("span", { class: "zone zone-" + rec.zone.id }, rec.zone.label)),
      row("energy", "Energie", rec.energy),
      row("load", "Vytížení", rec.load),
      h("p", { class: "pe-sum" }, rec.total ? `Dnes zvládneš zhruba: ${words.join(", ")}.` : "Dnes bez úkolů, odpočinek se počítá.",
        v.set ? "" : " Odhad podle tvých dat, klepnutím ho potvrdíš."));
  }

  /* ---------- Dialog Naplánovat ---------- */
  let planEditId = null;
  function openPlanDialog(o = {}) {
    const t = o.id ? taskById(o.id) : null;
    planEditId = t ? t.id : null;
    const sel = $("plan-card");
    const open = [];
    BOARD_COLS.filter((c) => c.key !== "done" && c.key !== "block").forEach((def) => boardTasks(def.key, "").forEach((x) => open.push([def.label, x])));
    sel.replaceChildren(...BOARD_COLS.filter((c) => c.key !== "done" && c.key !== "block").map((def) => {
      const items = open.filter(([l]) => l === def.label);
      return items.length ? h("optgroup", { label: def.label }, ...items.map(([, x]) => h("option", { value: x.id }, x.text.slice(0, 70)))) : null;
    }).filter(Boolean));
    $("plan-card-field").hidden = Boolean(t);
    $("plan-card-name").hidden = !t;
    $("plan-card-name").textContent = t ? t.text : "";
    if (!t && !open.length) { toast("Nejdřív přidej nějakou kartu."); return; }
    if (!t) sel.value = open[0][1].id;
    const p = t && t.plan;
    $("plan-date").value = p ? p.d : (o.date || dayKey());
    $("plan-start").value = fmtHM2(p ? p.s : (o.start != null ? o.start : Math.max(planSet.from * 60, Math.ceil(nowMin() / 60) * 60)));
    const base = t ? estOf(t) : open.length ? estOf(open[0][1]) : 45;
    const cur = p ? p.m : Math.max(15, Math.min(240, Math.round(base / PLAN_STEP) * PLAN_STEP));
    const lens = [...new Set([...PLAN_LENS, cur])].sort((a, b) => a - b);
    $("plan-len").replaceChildren(...lens.map((m) => h("option", { value: String(m) }, fmtDur(m))));
    $("plan-len").value = String(cur);
    $("plan-remove").hidden = !p;
    $("plan-cal-row").hidden = !p;
    if (p) $("plan-gcal").href = googleCalUrl(t);
    $("plan-title").textContent = p ? "Upravit blok" : "Naplánovat práci";
    const dlg = $("plan-dialog");
    if (!dlg.open) dlg.showModal();
  }
  const fmtHM2 = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  $("plan-card").addEventListener("change", () => {
    const t = taskById($("plan-card").value);
    if (t) $("plan-len").value = String(Math.max(15, Math.min(240, Math.round(estOf(t) / PLAN_STEP) * PLAN_STEP)));
  });
  $("plan-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = planEditId || $("plan-card").value;
    const d = $("plan-date").value, [hh, mm] = ($("plan-start").value || "").split(":").map(Number);
    if (!id || !d || !Number.isFinite(hh)) return;
    const s = Math.max(0, Math.min(24 * 60 - PLAN_STEP, hh * 60 + (mm || 0)));
    const m = Math.min(24 * 60 - s, Number($("plan-len").value) || 60);
    $("plan-dialog").close();
    setPlan(id, { d, s, m });
    if (ROUTE.name === "plan") planUi.date = d;
  });
  $("plan-remove").addEventListener("click", () => { $("plan-dialog").close(); if (planEditId) setPlan(planEditId, null); });

  /* ---------- Ovládání ---------- */
  const planShift = (dir) => { planUi.date = dayKey(dAdd(parseDay(planUi.date), dir * (planView() === "week" ? 7 : 1))); render(); };
  $("plan-prev").addEventListener("click", () => planShift(-1));
  $("plan-next").addEventListener("click", () => planShift(1));
  $("plan-today").addEventListener("click", () => { planUi.date = dayKey(); planUi.shown = false; render(); });
  $("plan-from").addEventListener("change", () => { planSet.from = Number($("plan-from").value); if (planSet.to <= planSet.from + 1) planSet.to = Math.min(24, planSet.from + 2); savePlanSet(); render(); });
  $("plan-to").addEventListener("change", () => { planSet.to = Number($("plan-to").value); if (planSet.to <= planSet.from + 1) planSet.from = Math.max(0, planSet.to - 2); savePlanSet(); render(); });

  /** Export bloků do kalendáře (.ics): otevře se v Google Kalendáři, Outlooku i Apple Kalendáři. */
  /* Kalendář: .ics pro Apple, Outlook i import do Googlu a odkaz pro přidání jednoho bloku do Google kalendáře. */
  const icsStamp = (d, m) => `${d.replace(/-/g, "")}T${String(Math.floor(m / 60) % 24).padStart(2, "0")}${String(m % 60).padStart(2, "0")}00`;
  const planEnd = (p) => Math.min(24 * 60 - 1, p.s + p.m);
  function downloadIcs(list, name) {
    const esc = (v) => String(v).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    const utc = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const ev = list.map((t) => ["BEGIN:VEVENT", `UID:${t.id}@stickies`, `DTSTAMP:${utc}`, `DTSTART:${icsStamp(t.plan.d, t.plan.s)}`, `DTEND:${icsStamp(t.plan.d, planEnd(t.plan))}`,
      `SUMMARY:${esc(t.text)}`, `DESCRIPTION:${esc("Blok práce ze Stickies · " + (catById(t.category_id) || { name: "" }).name)}`, "END:VEVENT"].join("\r\n"));
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stickies//CS", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR"].join("\r\n") + "\r\n";
    const a = h("a", { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const googleCalUrl = (t) => "https://calendar.google.com/calendar/render?action=TEMPLATE"
    + `&text=${encodeURIComponent(t.text)}&dates=${icsStamp(t.plan.d, t.plan.s)}/${icsStamp(t.plan.d, planEnd(t.plan))}`
    + `&details=${encodeURIComponent("Blok práce ze Stickies · " + (catById(t.category_id) || { name: "" }).name)}`;
  $("plan-ics").addEventListener("click", () => {
    const list = planned().filter((t) => t.status !== "done" && t.plan.d >= dayKey());
    if (!list.length) { toast("Zatím tu není žádný budoucí blok."); return; }
    downloadIcs(list, "stickies-plan.ics");
    toast(`Staženo ${list.length} ${plural(list.length, "blok", "bloky", "bloků")}. Otevři soubor v Apple kalendáři, nebo ho importuj do Googlu.`);
  });
  $("plan-apple").addEventListener("click", () => {
    const t = planEditId && taskById(planEditId);
    if (t && t.plan) { downloadIcs([t], "stickies-blok.ics"); toast("Otevři soubor v kalendáři."); }
  });

  /* ---------- Tažení v plánovači: karta z lišty, přesun bloku, změna délky ---------- */
  const pd = { mode: null, id: null, el: null, pid: 0, type: "", sx: 0, sy: 0, x: 0, y: 0, oy: 0, active: false, dirty: false, justDragged: false,
    timer: null, raf: 0, ghost: null, prev: null, target: null, dur: 60, body: null, lo: 420, hi: 1260, hh: 52 };

  function planCleanup() {
    clearTimeout(pd.timer); pd.timer = null;
    cancelAnimationFrame(pd.raf); pd.raf = 0;
    document.removeEventListener("pointermove", onPlanMove);
    document.removeEventListener("pointerup", onPlanUp);
    document.removeEventListener("pointercancel", onPlanCancel);
    document.removeEventListener("keydown", onPlanKey, true);
    document.removeEventListener("touchmove", blockPlanTouch);
    document.body.classList.remove("is-dragging");
    if (pd.ghost) pd.ghost.remove();
    if (pd.prev) pd.prev.remove();
    if (pd.el) pd.el.classList.remove("is-lifted");
    $("plan-tray").classList.remove("is-drop");
    const was = pd.active, dirty = pd.dirty;
    pd.active = false; pd.ghost = pd.prev = pd.el = pd.target = pd.body = null; pd.id = null; pd.mode = null; pd.dirty = false;
    if (was) { pd.justDragged = true; setTimeout(() => { pd.justDragged = false; }, 60); if (dirty) render(); }
  }
  const blockPlanTouch = (e) => { if (pd.active) e.preventDefault(); };

  function planStart() {
    clearTimeout(pd.timer); pd.timer = null;
    const el = pd.el;
    if (!el || !el.isConnected) { planCleanup(); return; }
    const t = taskById(pd.id);
    if (!t) { planCleanup(); return; }
    pd.active = true;
    el.classList.add("is-lifted");
    pd.dur = t.plan ? t.plan.m : Math.max(15, Math.min(240, Math.round(estOf(t) / PLAN_STEP) * PLAN_STEP));
    if (pd.mode === "resize") pd.body = el.closest(".pday-body");
    else {
      const r = el.getBoundingClientRect();
      pd.ghost = el.cloneNode(true);
      pd.ghost.removeAttribute("data-k"); pd.ghost.removeAttribute("tabindex"); pd.ghost.classList.add("pghost");
      pd.ghost.style.width = Math.min(r.width, 220) + "px";
      pd.ghost.style.left = pd.x - 16 + "px"; pd.ghost.style.top = pd.y - pd.oy + "px"; pd.ghost.style.height = "auto";
      document.body.append(pd.ghost);
    }
    pd.prev = h("div", { class: "pblock pprev" }, h("span", { class: "pprev-time" }));
    document.body.classList.add("is-dragging");
    try { $("view-plan").setPointerCapture(pd.pid); } catch { /* nic */ }
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch { /* nic */ } }
    document.addEventListener("keydown", onPlanKey, true);
    document.addEventListener("touchmove", blockPlanTouch, { passive: false });
    pd.raf = requestAnimationFrame(planLoop);
    planAim();
  }

  /** Spočítá, kam by blok dopadl, a ukáže náhled. */
  function planAim() {
    if (!pd.active) return;
    const under = document.elementFromPoint(pd.x, pd.y);
    let body = pd.mode === "resize" ? pd.body : (under && under.closest ? under.closest(".pday-body") : null);
    if (!body) {
      pd.prev.remove(); pd.target = null;
      const overTray = pd.mode === "move" && under && under.closest && under.closest(".plan-tray");
      $("plan-tray").classList.toggle("is-drop", Boolean(overTray));
      if (overTray) pd.target = { remove: true };
      return;
    }
    $("plan-tray").classList.remove("is-drop");
    const r = body.getBoundingClientRect(), { hh, lo, hi } = pd;
    let s, m = pd.dur;
    if (pd.mode === "resize") {
      const t = taskById(pd.id);
      s = t.plan.s;
      const end = Math.round(((pd.y - r.top) / hh * 60 + lo) / PLAN_STEP) * PLAN_STEP;
      m = Math.max(PLAN_STEP, Math.min(hi - s, end - s));
    } else {
      s = Math.round(((pd.y - pd.oy - r.top) / hh * 60 + lo) / PLAN_STEP) * PLAN_STEP;
      s = Math.max(lo, Math.min(hi - m, s));
    }
    pd.target = { d: body.dataset.date, s, m };
    if (pd.prev.parentNode !== body) body.append(pd.prev);
    pd.prev.style.top = ((s - lo) / 60) * hh + "px";
    pd.prev.style.height = Math.max(22, (m / 60) * hh - 2) + "px";
    pd.prev.firstChild.textContent = `${fmtHM(s)}–${fmtHM(s + m)}`;
  }

  function planLoop() {
    if (!pd.active) return;
    const sc = $("plan-scroll"), r = sc.getBoundingClientRect(), edge = 56, speed = 12;
    if (pd.x > r.left && pd.x < r.right) {
      if (pd.y < r.top + edge) sc.scrollTop -= speed;
      else if (pd.y > r.bottom - edge) sc.scrollTop += speed;
    }
    planAim();
    pd.raf = requestAnimationFrame(planLoop);
  }

  function onPlanMove(e) {
    if (e.pointerId !== pd.pid) return;
    pd.x = e.clientX; pd.y = e.clientY;
    if (!pd.active) {
      const dist = Math.hypot(pd.x - pd.sx, pd.y - pd.sy);
      if (pd.type === "mouse") { if (dist > 5) planStart(); }
      else if (dist > 9) planCleanup();
      return;
    }
    e.preventDefault();
    if (pd.ghost) { pd.ghost.style.left = pd.x - 16 + "px"; pd.ghost.style.top = pd.y - pd.oy + "px"; }
    if (pd.mode === "resize") planAim();
  }
  function onPlanKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); planCleanup(); } }
  function onPlanCancel(e) { if (e.pointerId === pd.pid) planCleanup(); }
  function onPlanUp(e) {
    if (e.pointerId !== pd.pid) return;
    if (!pd.active) { planCleanup(); return; }
    planAim();
    const id = pd.id, target = pd.target;
    planCleanup();
    if (!target) return;
    if (target.remove) { setPlan(id, null); return; }
    const t = taskById(id);
    if (t && t.plan && t.plan.d === target.d && t.plan.s === target.s && t.plan.m === target.m) return;
    setPlan(id, target);
  }

  $("view-plan").addEventListener("pointerdown", (e) => {
    if (e.button > 0 || pd.id) return;
    const grip = e.target.closest(".pgrip"), blk = e.target.closest(".pblock:not(.pprev)"), tc = e.target.closest(".tcard");
    if (!grip && !blk && !tc) return;
    if (!grip && e.target.closest("button,a,input,select,textarea")) return;
    const el = grip ? blk : (blk || tc);
    pd.mode = grip ? "resize" : blk ? "move" : "tray";
    pd.id = el.dataset.id; pd.el = el; pd.pid = e.pointerId;
    pd.type = e.pointerType === "mouse" ? "mouse" : "touch";
    pd.sx = pd.x = e.clientX; pd.sy = pd.y = e.clientY;
    pd.oy = blk ? e.clientY - blk.getBoundingClientRect().top : 14;
    document.addEventListener("pointermove", onPlanMove, { passive: false });
    document.addEventListener("pointerup", onPlanUp);
    document.addEventListener("pointercancel", onPlanCancel);
    if (grip) { e.preventDefault(); planStart(); }
    else if (pd.type === "touch") pd.timer = setTimeout(planStart, 260);
  });
  $("view-plan").addEventListener("dragstart", (e) => e.preventDefault());

  /* ---------- Přidání úkolu ---------- */
  function buildSeg(box, name, value) {
    box.replaceChildren(...EFFORTS.map((k) => h("label", { class: `seg eff-${k}` },
      h("input", Object.assign({ type: "radio", name, value: k }, k === value ? { checked: true } : {})),
      h("span", null, h("span", { class: "eff", "aria-hidden": "true" }, h("i"), h("i"), h("i")), EFFORT_LABEL[k]))));
  }
  const segValue = (box) => { const r = box.querySelector("input:checked"); return r ? r.value : "medium"; };

  let compSig = "";
  function renderComposerOptions() {
    const cats = liveCats();
    const sig = cats.map((c) => c.id + c.name).join("|");
    if (sig === compSig) return;
    compSig = sig;
    const sel = $("add-cat"), cur = sel.value;
    sel.replaceChildren(...cats.map((c) => h("option", { value: c.id }, c.name)));
    if (cats.some((c) => c.id === cur)) sel.value = cur; else setComposerDefaults();
  }

  function setComposerDefaults() {
    const cats = liveCats();
    const sel = $("add-cat");
    let id = ROUTE.name === "kat" ? ROUTE.id : store.get(K.lastcat, "");
    if (!cats.some((c) => c.id === id)) id = cats[0] ? cats[0].id : "";
    sel.value = id;
  }

  function openComposer(catId) {
    if (catId) $("add-cat").value = catId;
    if (isMobile()) {
      document.body.classList.add("add-open");
      $("composer").removeAttribute("aria-hidden");
      setTimeout(() => $("add-text").focus(), 30);
    } else {
      $("composer").scrollIntoView({ block: "nearest" });
    }
    $("add-text").focus();
    setTimeout(() => { if (document.activeElement !== $("add-text")) $("add-text").focus(); }, 60);
  }
  function closeComposer() { document.body.classList.remove("add-open"); }

  const composerSuggest = attachSuggest($("add-text"), {
    onPick: (p) => { if (catById(p.category_id)) $("add-cat").value = p.category_id; buildSeg($("add-effort"), "add-effort", p.effort); },
  });
  $("add-text").parentElement.append(composerSuggest.el);
  $("composer").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("add-text").value.trim();
    if (!text) { $("add-text").focus(); return; }
    const cid = $("add-cat").value;
    if (!cid) { toast("Nejdřív vytvoř kategorii."); openCatDialog(); return; }
    const p = composerSuggest.get();
    const effort = p ? p.effort : segValue($("add-effort"));
    const id = uuid();
    store.set(K.lastcat, cid);
    commit((s) => {
      const t = { id, category_id: cid, text, status: "backlog", done_at: null, pos: Date.now(), effort, steps: [], updated_at: nowIso() };
      if (p) { t.lane = p.lane; if (p.est) t.est = p.est; }
      s.tasks.push(t);
    }, p ? `Převzato z hotového úkolu: ${LANE_LABEL[p.lane]}, ${fmtDur(p.est || EST_DEFAULT[p.effort] || 45)}.` : "Přidáno do zásobníku.", effort === "hard"
      ? { action: { label: "Rozepsat", fn: () => openEdit(id, { steps: true }) }, ms: 8000 } : {});
    $("add-text").value = "";
    composerSuggest.reset();
    buildSeg($("add-effort"), "add-effort", "medium");
    $("add-text").focus();
  });

  $("fab").addEventListener("click", () => { if (ROUTE.name === "vize") openVision(); else openComposer(); });
  $("scrim").addEventListener("click", closeComposer);
  $("composer-close").addEventListener("click", closeComposer);

  /* =====================================================================
     Boční lišta (na mobilu šuplík)
     ===================================================================== */
  function openSide() {
    document.body.classList.add("side-open");
    $("drawer-open").setAttribute("aria-expanded", "true");
    setTimeout(() => { const f = $("sidebar").querySelector("[aria-current], .nav-item"); if (f) f.focus(); }, 60);
  }
  function closeSide() {
    if (!document.body.classList.contains("side-open")) return;
    document.body.classList.remove("side-open");
    $("drawer-open").setAttribute("aria-expanded", "false");
  }
  $("drawer-open").addEventListener("click", openSide);
  $("side-close").addEventListener("click", () => { closeSide(); $("drawer-open").focus(); });
  $("scrim-side").addEventListener("click", closeSide);
  $("side-add-cat").addEventListener("click", () => openCatDialog());
  $("sidebar").addEventListener("click", (e) => { if (e.target.closest("a")) closeSide(); });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeComposer(); closeSide(); return; }
    const t = e.target;
    if (ROUTE.name === "ted" && !isMobile() && (e.key === "n" || e.key === "N") && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !document.querySelector("dialog[open]")) { e.preventDefault(); document.querySelector(".ted-input")?.focus(); return; }
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "n" || e.key === "N") && !document.querySelector("dialog[open]")) {
      e.preventDefault();
      if ((ROUTE.name === "nastenka" || ROUTE.name === "kat") && !isMobile() && prefs.board !== "capacity") openBoardAdd("wait");
      else if ((ROUTE.name === "nastenka" || ROUTE.name === "kat") && !isMobile()) document.querySelector(".cap-input")?.focus();
      else openComposer();
    }
  });

  /* =====================================================================
     Dialogy
     ===================================================================== */
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) { const d = e.target.closest("dialog"); if (d) d.close(); return; }
    if (e.target.tagName === "DIALOG") {                // klepnutí mimo okno
      const r = e.target.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
    }
  });

  /* ---------- Úprava úkolu ---------- */
  let editId = null;

  function stepRow(step) {
    const row = h("li", { class: "step-row", "data-id": step.id, "data-done": step.done ? "1" : "0" },
      h("input", { type: "text", maxlength: "200", value: step.text, "aria-label": "Text kroku", placeholder: "Co konkrétně udělat?", enterkeyhint: "next" }),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Odebrat krok", title: "Odebrat krok", on: { click: () => row.remove() } }, icon("x")));
    row.querySelector("input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); addStep(row); }
    });
    return row;
  }
  function addStep(after, text = "") {
    const row = stepRow({ id: uuid(), text, done: false });
    if (after) after.after(row); else $("steps-list").append(row);
    row.querySelector("input").focus();
    return row;
  }
  function stepsHint(effort) {
    $("steps-hint").textContent = effort === "hard"
      ? "Náročné úkoly se dělají líp po krocích. První krok by měl zabrat do 25 minut."
      : "Kroky jsou volitelné. Hodí se, když si nejsi jistý/á, čím začít.";
    $("steps-hint").classList.toggle("is-hard", effort === "hard");
  }

  function openEdit(id, opts = {}) {
    const t = taskById(id);
    if (!t) return;
    editId = id;
    $("edit-text").value = t.text;
    $("edit-cat").replaceChildren(...liveCats().map((c) => h("option", { value: c.id }, c.name)));
    $("edit-cat").value = t.category_id;
    buildSeg($("edit-effort"), "edit-effort", t.effort);
    $("edit-lane").replaceChildren(...LANES.map((k) => h("option", { value: k }, LANE_LABEL[k])));
    $("edit-lane").value = laneOf(t);
    $("edit-est").replaceChildren(h("option", { value: "" }, `Podle náročnosti (${fmtDur(EST_DEFAULT[t.effort])})`), ...EST_OPTS.map((m) => h("option", { value: String(m) }, fmtDur(m))));
    $("edit-est").value = t.est ? (EST_OPTS.includes(t.est) ? String(t.est) : "") : "";
    const lr = findStudyReq(t);
    $("edit-due-field").hidden = !lr;
    $("edit-due").required = Boolean(lr) && lr.st.taskMode !== "all";
    $("edit-due").value = lr ? lr.r.due || "" : "";
    $("edit-due-hint").textContent = !lr ? "" : lr.st.taskMode === "all"
      ? "Změna se propíše i do předmětu ve Studiu."
      : "Změna se propíše i do předmětu ve Studiu. Termín tu nejde smazat, lístky vznikají jen z podmínek s termínem. Smazat ho můžeš ve Studiu.";
    $("steps-list").replaceChildren(...t.steps.map(stepRow));
    stepsHint(t.effort);
    const dlg = $("edit-dialog");
    if (!dlg.open) dlg.showModal();
    if (opts.steps) {
      if (!t.steps.length) addStep(null); else $("steps-list").querySelector("input").focus();
    } else $("edit-text").focus();
  }

  $("edit-effort").addEventListener("change", () => stepsHint(segValue($("edit-effort"))));
  $("step-add").addEventListener("click", () => addStep(null));
  $("step-template").addEventListener("click", () => {
    qa(".step-row", $("steps-list")).forEach((r) => { if (!r.querySelector("input").value.trim()) r.remove(); });
    const have = qa("input", $("steps-list")).map((i) => i.value.trim());
    const rows = STEP_TEMPLATE.filter((s) => !have.includes(s)).map((s) => stepRow({ id: uuid(), text: s, done: false }));
    $("steps-list").append(...rows);
    if (rows[0]) rows[0].querySelector("input").focus();
  });

  $("edit-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("edit-text").value.trim();
    if (!text) { $("edit-text").focus(); return; }
    const steps = qa(".step-row", $("steps-list"))
      .map((r) => ({ id: r.dataset.id, text: r.querySelector("input").value.trim(), done: r.dataset.done === "1" }))
      .filter((s) => s.text);
    const cat = $("edit-cat").value, effort = segValue($("edit-effort")), lane = $("edit-lane").value, est = Number($("edit-est").value) || 0;
    const dueField = !$("edit-due-field").hidden, due = $("edit-due").value;
    let dueChanged = false;
    commit((s) => {
      const t = s.tasks.find((x) => x.id === editId);
      if (!t) return;
      t.text = text; t.category_id = cat; t.effort = effort; t.steps = steps;
      if (LANES.includes(lane)) t.lane = lane;
      if (est) t.est = est; else delete t.est;
      const lr = dueField ? findStudyReq(t, s) : null;
      if (lr && (lr.r.due || "") !== due) { lr.r.due = due; dueChanged = true; }
    }, null);
    if (dueChanged) toast("Termín je změněný i v předmětu.");
    $("edit-dialog").close();
  });
  $("edit-dialog").addEventListener("close", () => { editId = null; });

  /* ---------- Kategorie ---------- */
  let catEditId = null;

  function openCatDialog(id) {
    catEditId = id || null;
    const c = id ? catById(id) : null;
    $("cat-dlg-title").textContent = c ? "Upravit kategorii" : "Nová kategorie";
    $("cat-name").value = c ? c.name : "";
    $("cat-error").textContent = "";
    $("cat-delete").hidden = !c;
    const used = new Set(liveCats().map((x) => x.color));
    const pick = c ? c.color : COLORS.find((k) => !used.has(k)) || COLORS[liveCats().length % COLORS.length];
    $("swatches").replaceChildren(...COLORS.map((k) => h("label", { class: `swatch c-${k}`, title: COLOR_NAMES[k] },
      h("input", Object.assign({ type: "radio", name: "cat-color", value: k, "aria-label": COLOR_NAMES[k] }, k === pick ? { checked: true } : {})),
      h("span"))));
    closeSide();
    $("cat-dialog").showModal();
    $("cat-name").focus();
  }
  $("cat-edit").addEventListener("click", () => openCatDialog(ROUTE.id));

  $("cat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("cat-name").value.trim();
    if (!name) { $("cat-error").textContent = "Napiš název kategorie."; return; }
    if (liveCats().some((c) => c.id !== catEditId && c.name.toLowerCase() === name.toLowerCase())) {
      $("cat-error").textContent = "Kategorie s tímto názvem už existuje."; return;
    }
    const color = ($("swatches").querySelector("input:checked") || {}).value || "violet";
    let goto = null;
    commit((s) => {
      if (catEditId) {
        const c = s.categories.find((x) => x.id === catEditId);
        c.name = name; c.color = color;
      } else {
        const id = uuid();
        s.categories.push({ id, name, color, pos: Date.now(), updated_at: nowIso() });
        goto = id;
      }
    });
    $("cat-dialog").close();
    if (goto) location.hash = "#/kat/" + goto;
  });

  $("cat-delete").addEventListener("click", () => {
    const id = catEditId;
    const c = catById(id);
    if (!c) return;
    const n = liveTasks().filter((t) => t.category_id === id).length;
    commit((s) => {
      s.categories.find((x) => x.id === id).deleted = true;
      s.tasks.forEach((t) => { if (t.category_id === id && !t.deleted) t.deleted = true; });
      s.routines.forEach((r) => { if (r.category_id === id && !r.deleted) r.deleted = true; });
    }, n ? `Kategorie „${c.name}“ smazána i s ${n} ${plural(n, "úkolem", "úkoly", "úkoly")}.` : `Kategorie „${c.name}“ smazána.`);
    $("cat-dialog").close();
    if (ROUTE.name === "kat" && ROUTE.id === id) location.hash = "#/nastenka";
  });

  /* ---------- Rutiny ---------- */
  const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayKey(d); };
  const daysBetween = (from, to) => Math.round((parseDay(to) - parseDay(from)) / 864e5);
  const liveRoutines = () => state.routines.filter((r) => !r.deleted && catById(r.category_id)).sort(byPos);
  const EVERY = [[0, "Ručně, když budu chtít"], [1, "Každý den"], [7, "Každý týden"], [14, "Každé 2 týdny"], [30, "Každý měsíc"], [90, "Každé 3 měsíce"]];
  const everyLabel = (n) => (EVERY.find((e) => e[0] === n) || [0, `Každých ${n} ${plural(n, "den", "dny", "dní")}`])[1];

  function nextDue(r) {
    if (!r.every_days || !r.items.length) return null;
    return r.last_added ? addDays(r.last_added, r.every_days) : dayKey();
  }
  function isDue(r) {
    const n = nextDue(r);
    return Boolean(n) && n <= dayKey() && !(r.snooze && r.snooze > dayKey());
  }
  const dueRoutines = () => liveRoutines().filter(isDue);

  function routineStatus(r) {
    if (!r.items.length) return "Zatím bez úkolů";
    if (isDue(r)) return r.last_added ? `Je na řadě (naposledy ${fmtDate(parseDay(r.last_added))})` : "Je na řadě, ještě nebyla přidána";
    const n = nextDue(r);
    if (n) {
      const d = daysBetween(dayKey(), n);
      if (d <= 0) return "Odloženo, připomenu to zítra";
      return `Příště za ${d} ${plural(d, "den", "dny", "dní")}`;
    }
    return r.last_added ? `Naposledy přidáno ${fmtDate(parseDay(r.last_added))}` : "Ještě nepřidáno";
  }

  /** Přidá do kategorie lístky z rutiny. Co už je v úkolech nesplněné, nepřidá podruhé. */
  function addRoutine(id) {
    const r = state.routines.find((x) => x.id === id && !x.deleted);
    if (!r) return;
    const cat = catById(r.category_id);
    if (!cat) { toast("Kategorie téhle rutiny už neexistuje."); return; }
    const have = new Set(liveTasks().filter((t) => t.routine_id === id && t.status !== "done").map((t) => t.routine_item));
    const todo = r.items.filter((i) => !have.has(i.id));
    const skipped = r.items.length - todo.length;
    const msg = todo.length
      ? `Rutina „${r.name}“: přidáno ${todo.length} ${plural(todo.length, "úkol", "úkoly", "úkolů")} do kategorie ${cat.name}.${skipped ? ` ${skipped} už v úkolech máš.` : ""}`
      : `Všechno z rutiny „${r.name}“ už v úkolech máš.`;
    commit((s) => {
      const t0 = Date.now();
      todo.forEach((i, k) => s.tasks.push({
        id: uuid(), category_id: r.category_id, text: i.text, status: "backlog", done_at: null, pos: t0 + k,
        effort: r.effort, steps: [], routine_id: id, routine_item: i.id, updated_at: nowIso(),
      }));
      const rr = s.routines.find((x) => x.id === id);
      rr.last_added = dayKey(); rr.snooze = null;
    }, msg, { action: { label: "Zobrazit", fn: () => { location.hash = "#/kat/" + r.category_id; } }, ms: 9000 });
  }

  function snoozeRoutine(id) {
    commit((s) => { s.routines.find((x) => x.id === id).snooze = addDays(dayKey(), 1); }, "Připomenu to zítra.");
  }


  const STARTER = {
    name: "Úklid bytu", every: 7, effort: "medium", cat: "Domácnost",
    items: ["Vysát podlahy", "Vytřít podlahy", "Utřít prach", "Vyčistit koupelnu a WC", "Vynést odpadky", "Vyměnit ložní prádlo", "Vyprat a pověsit prádlo"],
  };

  function routineCard(r) {
    const c = catById(r.category_id);
    const due = isDue(r);
    const shown = r.items.slice(0, 4);
    return h("article", { class: `routine c-${c.color}${due ? " is-due" : ""}`, "data-k": "routine:" + r.id },
      h("header", { class: "routine-head" },
        h("div", null,
          h("h3", null, r.name),
          h("p", { class: "routine-meta" }, `${c.name} · ${everyLabel(r.every_days)}`)),
        iconBtn("edit", "Upravit rutinu", () => openRoutineDialog(r.id), "routine-edit:" + r.id)),
      h("p", { class: "routine-status" }, due ? h("span", { class: "due-pill" }, "Na řadě") : null, routineStatus(r)),
      r.items.length
        ? h("ul", { class: "routine-items" }, ...shown.map((i) => h("li", null, i.text)),
            r.items.length > shown.length ? h("li", { class: "more" }, `a dalších ${r.items.length - shown.length}`) : null)
        : h("p", { class: "routine-empty" }, "Přidej do rutiny úkoly tlačítkem Upravit."),
      h("button", { type: "button", class: "btn routine-add", disabled: !r.items.length, on: { click: () => addRoutine(r.id) } },
        icon("plus"), "Přidat do úkolů"));
  }

  function renderRoutines() {
    const list = liveRoutines();
    $("routine-count").textContent = list.length;
    const box = $("routine-list");
    if (!list.length) {
      box.replaceChildren(h("div", { class: "empty routine-welcome" },
        h("strong", null, "Zatím tu nemáš žádnou rutinu"),
        h("p", null, "Rutina je seznam úkolů, které se ti opakují, třeba úklid bytu nebo měsíční administrativa. Jedním klepnutím je všechny přidáš do zvolené kategorie."),
        h("button", { type: "button", class: "btn btn-primary", on: { click: () => openRoutineDialog(null, STARTER) } }, "Vyzkoušet na úklidu bytu"),
        h("button", { type: "button", class: "btn", on: { click: () => openRoutineDialog() } }, "Vytvořit vlastní")));
      return;
    }
    box.replaceChildren(...list.map(routineCard));
  }

  let routineEditId = null;

  function openRoutineDialog(id, preset) {
    routineEditId = id || null;
    const r = id ? state.routines.find((x) => x.id === id && !x.deleted) : null;
    if (!liveCats().length) { toast("Nejdřív vytvoř kategorii."); openCatDialog(); return; }
    const p = r || preset || {};
    $("rt-title").textContent = r ? "Upravit rutinu" : "Nová rutina";
    $("rt-name").value = r ? r.name : p.name || "";
    const cats = liveCats();
    const preCat = r ? r.category_id : (cats.find((c) => c.name === p.cat) || cats.find((c) => c.id === store.get(K.lastcat, "")) || cats[0]).id;
    $("rt-cat").replaceChildren(...cats.map((c) => h("option", Object.assign({ value: c.id }, c.id === preCat ? { selected: true } : {}), c.name)));
    const every = r ? r.every_days : p.every != null ? p.every : 0;
    const opts = EVERY.some((e) => e[0] === every) ? EVERY : [...EVERY, [every, everyLabel(every)]];
    $("rt-every").replaceChildren(...opts.map(([v, l]) => h("option", Object.assign({ value: v }, v === every ? { selected: true } : {}), l)));
    buildSeg($("rt-effort"), "rt-effort", r ? r.effort : p.effort || "medium");
    $("rt-items").value = r ? r.items.map((i) => i.text).join("\n") : (p.items || []).join("\n");
    $("rt-error").textContent = "";
    $("rt-delete").hidden = !r;
    $("rt-addnow-wrap").hidden = Boolean(r);
    $("rt-addnow").checked = !r;
    closeSide();
    $("routine-dialog").showModal();
    (r ? $("rt-items") : $("rt-name")).focus();
  }

  $("routine-new").addEventListener("click", () => openRoutineDialog());

  $("routine-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("rt-name").value.trim();
    const lines = $("rt-items").value.split("\n").map((l) => l.trim().replace(/^([-•*]|\[ ?\])\s*/, "").trim()).filter(Boolean).slice(0, 40);
    if (!name) { $("rt-error").textContent = "Napiš název rutiny."; $("rt-name").focus(); return; }
    if (!lines.length) { $("rt-error").textContent = "Napiš aspoň jeden úkol, každý na nový řádek."; $("rt-items").focus(); return; }
    const category_id = $("rt-cat").value, every_days = Number($("rt-every").value) || 0, effort = segValue($("rt-effort"));
    const addNow = !routineEditId && $("rt-addnow").checked;
    const id = routineEditId || uuid();
    commit((s) => {
      const old = routineEditId ? s.routines.find((x) => x.id === routineEditId) : null;
      const pool = old ? [...old.items] : [];
      const items = lines.map((text) => {
        const k = pool.findIndex((i) => i.text === text);
        return k >= 0 ? pool.splice(k, 1)[0] : { id: uuid(), text: text.slice(0, 200) };
      });
      if (old) Object.assign(old, { name, category_id, every_days, effort, items });
      else s.routines.push({ id, name, category_id, every_days, effort, items, last_added: null, snooze: null, pos: Date.now(), updated_at: nowIso() });
    });
    $("routine-dialog").close();
    if (addNow) addRoutine(id);
    else toast(`Rutina „${name}“ uložena.`);
  });

  $("rt-delete").addEventListener("click", () => {
    const id = routineEditId, r = state.routines.find((x) => x.id === id);
    if (!r) return;
    commit((s) => { s.routines.find((x) => x.id === id).deleted = true; }, `Rutina „${r.name}“ smazána. Úkoly, které už z ní vznikly, zůstaly.`);
    $("routine-dialog").close();
  });

  /* ---------- Kariéra: cíl, kurzy, peníze a příprava ---------- */
  const STATUS_LABEL = { prep: "Připravuju se", plan: "Chci udělat", idea: "Zvažuju", done: "Hotovo" };
  const STATUS_COLOR = { prep: "teal", plan: "violet", idea: "blue", done: "lime" };
  const UNIT_FORMS = { h: ["hodina", "hodiny", "hodin"], d: ["den", "dny", "dní"], w: ["týden", "týdny", "týdnů"], m: ["měsíc", "měsíce", "měsíců"] };
  const PRIO_LABEL = { must: "Nutné", should: "Důležité", nice: "Bonus" };
  const PRIO_HINT = {
    must: "Bez těchhle se na pozici PM těžko dostaneš. Začni tady.",
    should: "Posílí tě v pohovoru a v první práci.",
    nice: "Až bude čas a peníze, nebo když to bude chtít konkrétní firma.",
  };
  const PRIO_SHOW = 3;
  const prioOpen = new Set();
  const courseOpen = new Set();
  const fmtPrep = (n, u) => `${n} ${plural(n, ...UNIT_FORMS[u])}`;
  const NF = new Intl.NumberFormat("cs-CZ");
  const kc = (v) => `${NF.format(v)} Kč`;
  const parseKc = (v) => { const n = Number(String(v || "").replace(/[\s ]/g, "").replace(/kč$/i, "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? Math.round(n) : NaN; };
  const liveCourses = () => (state.career || []).filter((x) => x.kind === "course" && !x.deleted)
    .sort((a, b) => CAREER_PRIO.indexOf(a.prio) - CAREER_PRIO.indexOf(b.prio) || CAREER_STATUS.indexOf(a.status) - CAREER_STATUS.indexOf(b.status) || a.pos - b.pos);
  const missingOf = (c) => Math.max(0, c.price - c.paid - c.saved);

  function moneyBar(paid, saved, total, label) {
    const pct = (v) => (total > 0 ? Math.min(100, (v / total) * 100) : 0);
    const p = pct(paid), s = Math.min(100 - p, pct(saved));
    return h("div", { class: "cbar", role: "img", "aria-label": label },
      h("span", { class: "cbar-paid", style: `width:${p}%` }), h("span", { class: "cbar-saved", style: `width:${s}%` }));
  }

  function courseCard(c) {
    const miss = missingOf(c), over = c.paid + c.saved - c.price;
    const moneyLine = c.price
      ? (miss ? `Chybí ${kc(miss)}` : c.paid >= c.price ? "Zaplaceno celé" : over > 0 ? `Našetřeno celé, navíc ${kc(over)}` : "Našetřeno celé, zbývá zaplatit")
      : "Zdarma nebo bez ceny";
    return h("article", { class: `course c-${STATUS_COLOR[c.status]}${c.status === "done" ? " is-done" : ""}`, "data-k": "course:" + c.id },
      h("details", { class: "course-fold", open: courseOpen.has(c.id) ? true : false, on: { toggle: (e) => { if (e.target.open) courseOpen.add(c.id); else courseOpen.delete(c.id); } } },
      h("summary", { "data-k": "cfold:" + c.id },
          h("span", { class: "course-pills" },
            h("span", { class: `prio-pill prio-${c.prio}` }, PRIO_LABEL[c.prio]),
            h("span", { class: "due-pill" }, STATUS_LABEL[c.status])),
          h("h3", null, c.name),
          h("span", { class: "course-short" }, c.price ? `${kc(c.price)} · ${moneyLine.charAt(0).toLowerCase() + moneyLine.slice(1)}` : moneyLine)),
      h("div", { class: "course-body" },
      h("div", { class: "routine-head" },
        c.provider || c.url ? h("p", { class: "routine-meta" }, c.provider,
          c.url ? h("a", { href: c.url, target: "_blank", rel: "noopener", class: "course-link" }, c.provider ? " · web kurzu" : "Web kurzu") : null) : h("span"),
        iconBtn("edit", "Upravit kurz", () => openCourseDialog(c.id), "course-edit:" + c.id)),
      c.price ? h("div", { class: "course-money" },
        h("div", { class: "course-row" }, h("strong", null, kc(c.price)), h("span", null, moneyLine)),
        moneyBar(c.paid, c.saved, c.price, `Zaplaceno ${kc(c.paid)}, našetřeno ${kc(c.saved)} z ${kc(c.price)}`),
        h("p", { class: "course-legend" },
          h("span", { class: "lg-item" }, h("span", { class: "lg lg-paid" }), `Zaplaceno ${kc(c.paid)}`),
          h("span", { class: "lg-item" }, h("span", { class: "lg lg-saved" }), `Našetřeno ${kc(c.saved)}`)))
        : h("p", { class: "routine-meta" }, moneyLine),
      c.prep_n ? h("p", { class: "routine-meta" }, icon("clock"), ` Příprava: ${fmtPrep(c.prep_n, c.prep_unit)}`) : null,
      c.next && c.status !== "done" ? h("div", { class: "course-next" },
        h("span", { class: "course-next-l" }, "Další krok"), h("p", null, c.next)) : null,
      c.note ? h("details", { class: "course-note" }, h("summary", null, "Proč a odkud cena"), h("p", null, c.note)) : null,
      c.status !== "done" ? h("div", { class: "course-actions" },
        c.price ? h("button", { type: "button", class: "btn course-btn", on: { click: () => openMoneyDialog(c.id) } }, "Přidat peníze") : null,
        c.next ? h("button", { type: "button", class: "btn course-btn", on: { click: () => nextToBacklog(c.id) } }, icon("plus"), "Krok do zásobníku") : null) : null)));
  }

  function renderCareer() {
    const goal = (state.career || []).find((x) => x.id === "goal" && !x.deleted);
    const ta = $("career-goal");
    if (document.activeElement !== ta) ta.value = goal ? goal.text : "";
    const all = liveCourses();
    const want = all.filter((c) => c.status !== "idea");
    const ideas = all.filter((c) => c.status === "idea");
    const sum = (l, k) => l.reduce((a, c) => a + c[k], 0);
    const total = sum(want, "price"), paid = sum(want, "paid"), saved = sum(want, "saved");
    const miss = want.reduce((a, c) => a + missingOf(c), 0);
    const prep = {};
    for (const c of want) if (c.status !== "done" && c.prep_n) prep[c.prep_unit] = (prep[c.prep_unit] || 0) + c.prep_n;
    const prepTxt = PREP_UNITS.filter((u) => prep[u]).map((u) => fmtPrep(prep[u], u)).join(" + ");
    $("course-count").textContent = all.length;

    const sumBox = $("career-sum");
    sumBox.hidden = !all.length;
    sumBox.replaceChildren(...[
      h("header", { class: "panel-head" }, h("h2", null, "Peníze a čas")),
      want.length ? h("div", { class: "csum-grid" },
        h("div", { class: "csum" }, h("span", null, "Kurzy stojí"), h("strong", null, kc(total))),
        h("div", { class: "csum" }, h("span", null, "Zaplaceno"), h("strong", null, kc(paid))),
        h("div", { class: "csum" }, h("span", null, "Našetřeno"), h("strong", null, kc(saved))),
        h("div", { class: "csum csum-miss" }, h("span", null, "Ještě chybí"), h("strong", null, kc(miss)))) : null,
      total ? moneyBar(paid, saved, total, `Zaplaceno ${kc(paid)} a našetřeno ${kc(saved)} z ${kc(total)}`) : null,
      h("div", { class: "csum-prio" }, ...CAREER_PRIO.map((p) => {
        const l = all.filter((c) => c.prio === p && c.status !== "done");
        return h("div", { class: `csum-p prio-${p}` },
          h("span", { class: `prio-pill prio-${p}` }, PRIO_LABEL[p]),
          h("strong", null, `${l.length} ${plural(l.length, "kurz", "kurzy", "kurzů")}`),
          h("span", null, kc(l.reduce((a, c) => a + missingOf(c), 0)), " chybí"));
      })),
      h("p", { class: "muted csum-note" },
        prepTxt ? `Příprava na kurzy, které tě čekají: ${prepTxt}. ` : "",
        ideas.length ? (want.length
          ? `Kurzy, které jen zvažuješ (${ideas.length}, ${kc(sum(ideas, "price"))}), v horním součtu nejsou.`
          : `Všech ${ideas.length} ${plural(ideas.length, "kurz", "kurzy", "kurzů")} zatím jen zvažuješ. Až si u kurzu nastavíš stav „Chci udělat“, započítá se do peněz a času.`) : ""),
    ].filter(Boolean));

    const box = $("course-list");
    if (!all.length) {
      box.replaceChildren(h("div", { class: "empty routine-welcome" },
        h("strong", null, "Zatím tu nemáš žádný kurz"),
        h("p", null, "Zapiš si kurzy a certifikace, které k cíli potřebuješ. U každého uvidíš, kolik stojí, kolik už máš zaplaceno a našetřeno a jak dlouho trvá příprava."),
        h("button", { type: "button", class: "btn btn-primary", on: { click: () => openCourseDialog() } }, "Přidat první kurz")));
      $("course-done").hidden = true;
      return;
    }
    const open = all.filter((c) => c.status !== "done"), done = all.filter((c) => c.status === "done");
    box.replaceChildren(...(open.length ? CAREER_PRIO.map((p) => {
      const l = open.filter((c) => c.prio === p);
      if (!l.length) return null;
      const more = l.length > PRIO_SHOW && !prioOpen.has(p);
      return h("section", { class: `course-group prio-${p}`, "data-k": "cg:" + p },
        h("header", { class: "course-group-head" },
          h("h2", null, h("span", { class: `prio-pill prio-${p}` }, PRIO_LABEL[p]), h("span", { class: "count" }, l.length)),
          h("p", { class: "muted" }, PRIO_HINT[p])),
        h("div", { class: "routine-grid course-grid" }, ...(more ? l.slice(0, PRIO_SHOW) : l).map(courseCard)),
        l.length > PRIO_SHOW ? h("button", { type: "button", class: "btn course-more", on: { click: () => {
          if (prioOpen.has(p)) prioOpen.delete(p); else prioOpen.add(p);
          renderCareer();
        } } }, more ? `Ukázat dalších ${l.length - PRIO_SHOW}` : "Ukázat méně") : null);
    }).filter(Boolean) : [h("p", { class: "muted" }, "Všechny kurzy máš hotové.")]));
    $("course-done").hidden = !done.length;
    $("course-done-n").textContent = done.length;
    $("course-done-list").replaceChildren(...done.map(courseCard));
  }

  $("career-goal").addEventListener("change", () => {
    const text = $("career-goal").value.trim().slice(0, 400);
    commit((s) => {
      s.career = s.career || [];
      const g = s.career.find((x) => x.id === "goal");
      if (g) { g.text = text; delete g.deleted; } else s.career.push({ id: "goal", kind: "goal", text, updated_at: nowIso() });
    });
  });

  let courseEditId = null;
  function openCourseDialog(id) {
    courseEditId = id || null;
    const c = id ? liveCourses().find((x) => x.id === id) : null;
    const p = c || { name: "", provider: "", url: "", price: 0, paid: 0, saved: 0, prep_n: 0, prep_unit: "w", status: "plan", prio: "should", next: "", note: "" };
    $("co-title").textContent = c ? "Upravit kurz" : "Nový kurz";
    $("co-name").value = p.name; $("co-provider").value = p.provider; $("co-url").value = p.url;
    $("co-status").replaceChildren(...CAREER_STATUS.map((v) => h("option", Object.assign({ value: v }, v === p.status ? { selected: true } : {}), STATUS_LABEL[v])));
    $("co-prio").replaceChildren(...CAREER_PRIO.map((v) => h("option", Object.assign({ value: v }, v === p.prio ? { selected: true } : {}), PRIO_LABEL[v])));
    $("co-price").value = p.price || ""; $("co-paid").value = p.paid || ""; $("co-saved").value = p.saved || "";
    $("co-prep").value = p.prep_n || "";
    $("co-unit").replaceChildren(...PREP_UNITS.map((u) => h("option", Object.assign({ value: u }, u === p.prep_unit ? { selected: true } : {}), UNIT_FORMS[u][2])));
    $("co-next").value = p.next; $("co-note").value = p.note;
    $("co-error").textContent = "";
    $("co-delete").hidden = !c;
    closeSide();
    $("course-dialog").showModal();
    $("co-name").focus();
  }

  $("course-new").addEventListener("click", () => openCourseDialog());

  $("course-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const err = (m, el) => { $("co-error").textContent = m; el.focus(); };
    const name = $("co-name").value.trim();
    if (!name) return err("Napiš název kurzu.", $("co-name"));
    const price = parseKc($("co-price").value), paid = parseKc($("co-paid").value), saved = parseKc($("co-saved").value);
    if (Number.isNaN(price)) return err("Cenu napiš jako číslo v Kč, třeba 12 500.", $("co-price"));
    if (Number.isNaN(paid)) return err("Zaplacenou částku napiš jako číslo v Kč.", $("co-paid"));
    if (Number.isNaN(saved)) return err("Našetřenou částku napiš jako číslo v Kč.", $("co-saved"));
    if (price && paid > price) return err("Zaplaceno je víc než cena kurzu. Zkontroluj částky.", $("co-paid"));
    const prepRaw = $("co-prep").value.trim(), prep_n = prepRaw ? Math.round(Number(prepRaw.replace(",", "."))) : 0;
    if (!Number.isFinite(prep_n) || prep_n < 0) return err("Délku přípravy napiš jako číslo.", $("co-prep"));
    let url = $("co-url").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    const fields = nCareer({
      id: courseEditId || uuid(), name, provider: $("co-provider").value.trim(), url, price, paid, saved, prep_n,
      prep_unit: $("co-unit").value, status: $("co-status").value, prio: $("co-prio").value, next: $("co-next").value.trim(), note: $("co-note").value.trim(), pos: Date.now(),
    });
    commit((s) => {
      s.career = s.career || [];
      const old = courseEditId ? s.career.find((x) => x.id === courseEditId) : null;
      if (old) { const pos = old.pos; Object.assign(old, fields, { pos, updated_at: old.updated_at }); }
      else s.career.push(Object.assign(fields, { updated_at: nowIso() }));
    });
    $("course-dialog").close();
    toast(courseEditId ? "Kurz uložen." : `Kurz „${name}“ přidán.`);
  });

  $("co-delete").addEventListener("click", () => {
    const id = courseEditId, c = liveCourses().find((x) => x.id === id);
    if (!c) return;
    commit((s) => { s.career.find((x) => x.id === id).deleted = true; }, `Kurz „${c.name}“ smazán.`);
    $("course-dialog").close();
  });

  let moneyId = null;
  function openMoneyDialog(id) {
    const c = liveCourses().find((x) => x.id === id);
    if (!c) return;
    moneyId = id;
    $("mo-title").textContent = c.name;
    $("mo-info").textContent = `Cena ${kc(c.price)} · zaplaceno ${kc(c.paid)} · našetřeno ${kc(c.saved)} · chybí ${kc(missingOf(c))}`;
    $("mo-amount").value = "";
    $("mo-kind-save").checked = true;
    $("mo-from-saved").checked = true;
    $("mo-from-wrap").hidden = true;
    $("mo-error").textContent = "";
    $("money-dialog").showModal();
    $("mo-amount").focus();
  }
  for (const id of ["mo-kind-save", "mo-kind-pay"]) $(id).addEventListener("change", () => { $("mo-from-wrap").hidden = !$("mo-kind-pay").checked; });

  $("money-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = liveCourses().find((x) => x.id === moneyId);
    if (!c) { $("money-dialog").close(); return; }
    const amt = parseKc($("mo-amount").value);
    if (!amt) { $("mo-error").textContent = "Napiš částku v Kč, třeba 2 000."; $("mo-amount").focus(); return; }
    const pay = $("mo-kind-pay").checked, fromSaved = $("mo-from-saved").checked;
    if (pay && c.price && c.paid + amt > c.price) { $("mo-error").textContent = `Do plné ceny zbývá zaplatit jen ${kc(c.price - c.paid)}.`; $("mo-amount").focus(); return; }
    commit((s) => {
      const x = s.career.find((y) => y.id === moneyId);
      if (pay) { x.paid += amt; if (fromSaved) x.saved = Math.max(0, x.saved - amt); }
      else x.saved += amt;
    }, pay ? `Zapsáno: zaplaceno ${kc(amt)}.` : `Zapsáno: našetřeno ${kc(amt)}.`);
    $("money-dialog").close();
  });

  function nextToBacklog(id) {
    const c = liveCourses().find((x) => x.id === id);
    if (!c || !c.next) return;
    const cats = liveCats();
    if (!cats.length) { toast("Nejdřív vytvoř kategorii."); openCatDialog(); return; }
    const cat = cats.find((k) => k.name.trim().toLowerCase() === "kariéra") || cats.find((k) => k.id === store.get(K.lastcat, "")) || cats[0];
    const text = `${c.name}: ${c.next}`.slice(0, 200);
    if (liveTasks().some((t) => t.status !== "done" && t.text === text)) { toast("Tenhle krok už v úkolech máš."); return; }
    commit((s) => {
      s.tasks.push({ id: uuid(), category_id: cat.id, text, status: "backlog", done_at: null, pos: Date.now(), effort: "medium", lane: "fire", steps: [], updated_at: nowIso() });
    }, `Krok přidán do kategorie ${cat.name}.`, { action: { label: "Otevřít", fn: () => { location.hash = "#/kat/" + cat.id; } } });
  }

  /* ---------- Směr: priority týdne a kam mířím ---------- */
  const WEEK_LIMIT = 3;
  /** Pondělí plánovaného týdne. Od soboty se plánuje už ten příští. */
  function planMonday(now = new Date()) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  const weekId = () => dayKey(planMonday());
  const weekTasks = () => { const w = weekId(); return liveTasks().filter((t) => t.week === w).sort(byPos); };
  const dShort = (d) => `${d.getDate()}. ${d.getMonth() + 1}.`;

  function setWeek(id, on) {
    if (on && weekTasks().length >= WEEK_LIMIT) { toast("Tři priority stačí. Nejdřív jednu odeber."); return; }
    commit((s) => {
      const t = s.tasks.find((x) => x.id === id);
      if (on) t.week = weekId(); else delete t.week;
    }, on ? "Přidáno do priorit týdne." : "Odebráno z priorit týdne.");
  }

  /** Řádek priority: stav, text a jedno tlačítko „Na dnes“. */
  function weekRow(t, removable) {
    const done = t.status === "done";
    return h("li", { class: `dir-row${done ? " is-done" : ""}` },
      h("button", { type: "button", class: "check", "data-k": "wcheck:" + t.id, "aria-label": `${done ? "Vrátit mezi otevřené" : "Hotovo"}: ${t.text}`,
        on: { click: (e) => (done ? act.reopen(t.id) : act.complete(t.id, e.currentTarget)) } }, icon(done ? "check-filled" : "circle")),
      h("span", { class: "dir-text" }, t.text),
      t.status === "backlog" ? h("button", { type: "button", class: "pill pill-sm", "data-k": "wtoday:" + t.id, on: { click: () => act.toToday(t.id) } }, "Na dnes") : null,
      t.status === "today" ? h("span", { class: "chip" }, "dnes") : null,
      removable ? h("button", { type: "button", class: "icon-btn", "aria-label": `Odebrat z priorit týdne: ${t.text}`, title: "Odebrat z priorit", on: { click: () => setWeek(t.id, false) } }, icon("x")) : null);
  }

  /** Na stránce Dnes: priority týdne, které ještě nejsou na dnešku ani hotové. */

  function studyDigest() {
    const open = [], out = [];
    for (const st of liveStudies()) {
      for (const sj of st.subjects || []) {
        if (sj.grade && sj.grade !== "F") continue;
        for (const r of sj.reqs || []) if (!r.done && r.due) open.push({ title: r.title, label: sj.code || sj.name, due: r.due });
      }
      for (const r of (st.thesis && st.thesis.tasks) || []) if (!r.done && r.due) open.push({ title: r.title, label: studyThesisLabel(st), due: r.due });
      const got = (st.subjects || []).filter((s) => s.grade && s.grade !== "F").reduce((a, s) => a + (Number(s.credits) || 0), 0);
      const min = Number(st.minCredits) || (st.subjects || []).reduce((a, s) => a + (Number(s.credits) || 0), 0);
      if (min) out.push({ name: st.name, got, min });
    }
    const today = dayKey(), lim = new Date(); lim.setDate(lim.getDate() + 14);
    open.sort((a, b) => (a.due < b.due ? -1 : 1));
    return { soon: open.filter((x) => x.due >= today && x.due <= dayKey(lim)), waiting: open.filter((x) => x.due < today).length, credits: out };
  }

  function renderCompass() {
    renderGoals();
    const mon = planMonday(), sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    $("week-range").textContent = `Týden ${dShort(mon)} až ${dShort(sun)}`;

    const picks = weekTasks();
    $("week-n").textContent = `${picks.length}/${WEEK_LIMIT}`;
    $("week-list").replaceChildren(...(picks.length ? picks.map((t) => weekRow(t, true))
      : [h("li", { class: "muted" }, "Vyber nejvýš 3 věci, které tenhle týden posunou nejvíc.")]));
    const free = liveTasks().filter((t) => t.status !== "done" && t.week !== weekId());
    const sel = $("week-add");
    sel.replaceChildren(h("option", { value: "" }, free.length ? "+ Vybrat z úkolů…" : "Nejdřív přidej úkol"),
      ...liveCats().map((c) => {
        const l = free.filter((t) => t.category_id === c.id).sort(byPos);
        return l.length ? h("optgroup", { label: c.name }, ...l.map((t) => h("option", { value: t.id }, t.text))) : null;
      }).filter(Boolean));
    $("week-add-wrap").hidden = picks.length >= WEEK_LIMIT;

    const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - 6);
    const done = liveTasks().filter((t) => t.status === "done" && t.done_at && new Date(t.done_at) >= from);
    const byCat = liveCats().map((c) => [c.name, done.filter((t) => t.category_id === c.id).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
    $("week-done").textContent = done.length
      ? `Za posledních 7 dní hotovo ${done.length}: ${byCat.map(([n, k]) => `${n} ${k}`).join(", ")}.`
      : "Za posledních 7 dní zatím nic odškrtnutého.";

    const sd = studyDigest(), study = [];
    if (sd.soon.length) study.push(h("ul", { class: "dir-list" }, ...sd.soon.slice(0, 3).map((x) => h("li", { class: "dir-row" },
      h("span", { class: "dir-date" }, dShort(new Date(x.due + "T00:00:00"))), h("span", { class: "dir-text" }, `${x.label}: ${x.title}`)))));
    else study.push(h("p", { class: "muted" }, liveStudies().length ? "V příštích 14 dnech žádný termín." : "Zatím tu nemáš žádné studium."));
    const more = [];
    if (sd.soon.length > 3) more.push(`do 14 dnů ještě ${sd.soon.length - 3}`);
    if (sd.waiting) more.push(`čeká na dořešení ${sd.waiting}`);
    if (more.length) study.push(h("p", { class: "muted dir-note" }, capitalize(more.join(", ")) + "."));
    for (const c of sd.credits) study.push(h("p", { class: "muted dir-note" }, `${c.name}: ${c.got} z ${c.min} kreditů`));
    $("dir-study").replaceChildren(...study);

    const goal = (state.career || []).find((x) => x.id === "goal" && !x.deleted);
    const active = liveCourses().filter((c) => c.status === "prep" || c.status === "plan");
    const career = [h("p", { class: "dir-goal" }, goal && goal.text ? goal.text : "Cíl zatím nemáš zapsaný.")];
    if (active.length) career.push(h("ul", { class: "dir-list" }, ...active.slice(0, 3).map((c) => h("li", { class: "dir-row" },
      h("span", { class: "dir-text" }, c.name, c.next ? h("small", null, c.next) : null),
      c.next ? h("button", { type: "button", class: "pill pill-sm", "data-k": "cnext:" + c.id, on: { click: () => nextToBacklog(c.id) } }, "Do úkolů") : null))));
    else career.push(h("p", { class: "muted" }, "Žádný kurz není ve stavu Chci udělat ani Připravuju se."));
    if (active.length > 3) career.push(h("p", { class: "muted dir-note" }, `A další ${active.length - 3}.`));
    $("dir-career").replaceChildren(...career);
  }

  $("week-add").addEventListener("change", (e) => { if (e.target.value) setWeek(e.target.value, true); });

  const liveMind = () => (state.mind || []).filter((x) => !x.deleted).sort(byPos);
  const editMind = (id, fn, msg) => commit((s) => { const x = (s.mind || []).find((y) => y.id === id); if (x) fn(x); }, msg);

  /* ---------- Vision board: sen + obrázek ---------- */
  const VISION_LIMIT = 30;
  const VISION_ROT = [-1.6, 1.1, -0.7, 1.8, -1.2, 0.8];
  const VISION_TINTS = [["#564ade", "#6155f5"], ["#008932", "#34c759"], ["#c55300", "#ff8d28"], ["#008198", "#00c3d0"], ["#e9152d", "#ff3838"], ["#008575", "#0088ff"]];
  const visionUi = { editId: null, img: "" };
  const visions = () => liveMind().filter((x) => x.kind === "vision").sort((a, b) => b.pos - a.pos);
  const tintOf = (id) => VISION_TINTS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % VISION_TINTS.length];

  function visionTile(v) {
    const [c1, c2] = tintOf(v.id);
    const img = v.img ? h("img", { src: v.img, alt: "", draggable: "false" }) : null;
    const media = h("span", { class: "vmedia" }, img, v.done ? h("span", { class: "vstamp" }, icon("tick"), "Splněno") : null);
    const el = h("button", {
      type: "button", class: `vtile${v.done ? " is-done" : ""}${v.img ? "" : " no-img"}`, "data-id": v.id, "data-k": "vision:" + v.id,
      "aria-label": `Sen: ${v.text}${v.done ? ", splněno" : ""}`, style: `--t1:${c1};--t2:${c2}`,
    }, media, h("span", { class: "vcap" }, h("strong", null, v.text)));
    el.addEventListener("click", () => openVisionView(v.id));
    if (img) img.decode().then(() => fitVision(img, media)).catch(() => {});
    return el;
  }

  /** Logo nebo grafika (rohy mají stejnou barvu) se ukáže celé na své barvě, fotka vyplní okno. */
  function fitVision(img, media) {
    const c = document.createElement("canvas"); c.width = c.height = 24;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 24, 24);
    const corners = [[0, 0], [23, 0], [0, 23], [23, 23]].map(([x, y]) => g.getImageData(x, y, 1, 1).data);
    const flat = corners.every((p) => [0, 1, 2].every((i) => Math.abs(p[i] - corners[0][i]) < 14));
    if (!flat) return;
    media.classList.add("is-logo");
    media.style.background = `rgb(${corners[0][0]},${corners[0][1]},${corners[0][2]})`;
  }

  function renderVision() {
    const list = visions(), open = list.filter((v) => !v.done), done = list.filter((v) => v.done);
    const board = $("vision-board");
    board.className = `vision-board${list.length ? "" : " is-empty"}`;
    $("vision-more").hidden = $("vision-add").hidden = !list.length;
    if (!list.length) {
      board.replaceChildren(h("div", { class: "vision-empty" },
        h("strong", null, "Tady bude tvoje vize"),
        h("p", null, "Začni jedním snem a fotkou, u které si ho hned představíš."),
        h("button", { class: "btn btn-primary", type: "button", on: { click: () => openVision() } }, icon("plus"), "Přidat první sen")));
      return;
    }
    const grid = (items) => h("div", { class: "vgrid" }, ...items.map(visionTile));
    board.replaceChildren(...[
      open.length ? grid(open) : null,
      done.length ? h("h2", { class: "vsec" }, `Splněno (${done.length})`) : null,
      done.length ? grid(done) : null,
    ].filter(Boolean));
  }

  /* Detail snu: nejdřív si ho prohlédnout, úpravy až na vyžádání. */
  let viewId = null;
  function openVisionView(id) {
    const list = visions(), v = list.find((x) => x.id === id);
    if (!v) return;
    viewId = id;
    const [c1, c2] = tintOf(id), media = $("vview-media");
    media.className = `vview-media${v.img ? "" : " no-img"}`;
    media.style.cssText = `--t1:${c1};--t2:${c2}`;
    media.replaceChildren(...(v.img ? [h("img", { src: v.img, alt: "" })] : []));
    $("vview-title").textContent = v.text;
    $("vview-done").textContent = v.done ? "Vrátit mezi aktivní" : "Splněno";
    const main = list.find((x) => !x.done);
    $("vview-top").hidden = Boolean(v.done) || (main && main.id === id);
    $("vision-view").showModal();
  }
  $("vview-done").addEventListener("click", () => {
    const v = visions().find((x) => x.id === viewId);
    $("vision-view").close();
    if (v) editMind(v.id, (x) => { if (v.done) delete x.done; else x.done = true; }, v.done ? "Vráceno mezi aktivní." : "Splněno. Gratuluju.");
  });
  $("vview-top").addEventListener("click", () => {
    const top = Math.max(Date.now(), ...visions().map((x) => x.pos + 1));
    $("vision-view").close();
    editMind(viewId, (x) => { x.pos = top; }, "Teď je nahoře.");
  });
  $("vview-edit").addEventListener("click", () => { $("vision-view").close(); openVision(viewId); });

  /** Zmenší fotku a uloží ji jako JPEG, aby se vešla do dat a synchronizace zůstala rychlá. */
  function readVisionImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        try {
          for (const [max, q] of [[800, 0.72], [640, 0.65], [480, 0.6]]) {
            const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
            const g = c.getContext("2d");
            g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
            g.drawImage(img, 0, 0, c.width, c.height);
            const out = c.toDataURL("image/jpeg", q);
            if (out.length <= 400000) { URL.revokeObjectURL(url); resolve(out); return; }
          }
          URL.revokeObjectURL(url); reject(new Error("big"));
        } catch (err) { URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad")); };
      img.src = url;
    });
  }

  function paintVisionPreview() {
    const has = Boolean(visionUi.img);
    $("vision-preview").hidden = !has;
    if (has) $("vision-preview").src = visionUi.img;
    $("vision-drop-t").hidden = has;
    $("vision-clear").hidden = !has;
    $("vision-pick").textContent = has ? "Vybrat jiný obrázek" : "Vybrat obrázek";
  }

  function openVision(id) {
    const v = id ? visions().find((x) => x.id === id) : null;
    if (!v && visions().length >= VISION_LIMIT) { toast(`Víc než ${VISION_LIMIT} snů se na board nevejde. Nějaký splněný smaž.`); return; }
    visionUi.editId = v ? v.id : null;
    visionUi.img = v && v.img ? v.img : "";
    $("vision-title").textContent = v ? "Upravit sen" : "Nový sen";
    $("vision-text").value = v ? v.text : "";
    $("vision-delete").hidden = !v;
    paintVisionPreview();
    const dlg = $("vision-dialog");
    if (!dlg.open) dlg.showModal();
    if (!v) $("vision-text").focus(); else document.activeElement.blur();
  }

  async function takeVisionFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast("Tohle není obrázek."); return; }
    try { visionUi.img = await readVisionImage(file); paintVisionPreview(); }
    catch (err) { toast(err && err.message === "big" ? "Obrázek je moc velký, zkus menší." : "Obrázek se nepodařilo načíst."); }
  }

  $("vision-add").addEventListener("click", () => openVision());
  $("vision-pick").addEventListener("click", () => $("vision-file").click());
  $("vision-drop").addEventListener("click", () => $("vision-file").click());
  $("vision-file").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; takeVisionFile(f); });
  $("vision-clear").addEventListener("click", () => { visionUi.img = ""; paintVisionPreview(); });
  const drop = $("vision-drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); takeVisionFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });
  $("vision-dialog").addEventListener("paste", (e) => {
    const f = [...((e.clipboardData && e.clipboardData.files) || [])].find((x) => /^image\//.test(x.type));
    if (f) { e.preventDefault(); takeVisionFile(f); }
  });

  $("vision-more").addEventListener("click", () => $("vision-menu").showModal());
  $("vision-text").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("vision-form").requestSubmit(); } });
  $("vision-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("vision-text").value.trim().slice(0, 200);
    if (!text) { $("vision-text").focus(); return; }
    const img = visionUi.img, id = visionUi.editId;
    if (id) {
      editMind(id, (x) => { x.text = text; if (img) x.img = img; else delete x.img; }, "Sen uložen.");
    } else {
      // Nový sen se řadí na konec, aby nepřebil ten hlavní.
      const pos = Math.min(Date.now(), ...visions().map((x) => x.pos - 1));
      commit((s) => { s.mind = s.mind || []; const x = { id: uuid(), kind: "vision", text, pos, updated_at: nowIso() }; if (img) x.img = img; s.mind.push(x); }, "Sen přidán na board.");
    }
    $("vision-dialog").close();
  });
  $("vision-delete").addEventListener("click", () => {
    const id = visionUi.editId;
    if (!id) return;
    editMind(id, (x) => { x.deleted = true; }, "Sen smazán.");
    $("vision-dialog").close();
  });

  /* Stažení boardu jako obrázku (tapeta do mobilu, na plochu, čtverec). Všechny obrázky jsou vlastní data, takže plátno nezůstane zablokované. */
  const VISION_SIZES = { phone: [1080, 1920, "mobil"], desktop: [1920, 1080, "plocha"], square: [1080, 1080, "ctverec"] };
  function roundRectPath(g, x, y, w, hh, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function wrapLines(g, text, maxW, maxLines) {
    const words = String(text).split(/\s+/), lines = [];
    let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (g.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + "…"; }
    return lines;
  }
  const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  async function exportVision(kind) {
    const spec = VISION_SIZES[kind], all = visions(), active = all.filter((v) => !v.done), list = active.length ? active : all;
    if (!spec || !list.length) return;
    const [W, H, label] = spec;
    const imgs = await Promise.all(list.map((v) => (v.img ? loadImg(v.img) : null)));
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#008575"); bg.addColorStop(1, "#006e60");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const M = Math.round(Math.min(W, H) * 0.05), titleH = Math.round(Math.min(W, H) * 0.1), gap = Math.round(Math.min(W, H) * 0.014);
    g.fillStyle = "#fff"; g.textBaseline = "middle"; g.font = `800 ${Math.round(titleH * 0.5)}px system-ui, sans-serif`;
    const phone = kind === "phone";
    if (!phone) g.fillText("Moje vize", M, M + titleH / 2);
    const ax = M, ay = phone ? Math.round(H * 0.28) : M + titleH, aw = W - 2 * M, ah = H - ay - (phone ? Math.round(H * 0.11) : M), n = list.length;
    let best = { cols: 1, area: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols), cw = (aw - (cols - 1) * gap) / cols, ch = (ah - (rows - 1) * gap) / rows;
      const score = cw * ch * Math.min(cw / ch, ch / cw) ** 2 * (n / (cols * rows));
      if (cw > 0 && ch > 0 && score > best.area) best = { cols, area: score };
    }
    const cols = best.cols, rows = Math.ceil(n / cols), cw = (aw - (cols - 1) * gap) / cols, ch = (ah - (rows - 1) * gap) / rows;
    list.forEach((v, i) => {
      const r = Math.floor(i / cols), inRow = r === rows - 1 ? n - r * cols : cols;
      const x = ax + (aw - (inRow * cw + (inRow - 1) * gap)) / 2 + (i % cols) * (cw + gap), y = ay + r * (ch + gap);
      g.save(); roundRectPath(g, x, y, cw, ch, Math.min(cw, ch) * 0.06); g.clip();
      const im = imgs[i];
      if (im) {
        const k = Math.max(cw / im.naturalWidth, ch / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k;
        g.drawImage(im, x + (cw - dw) / 2, y + (ch - dh) / 2, dw, dh);
      } else {
        const [t1, t2] = tintOf(v.id), gr = g.createLinearGradient(x, y, x + cw, y + ch); gr.addColorStop(0, t1); gr.addColorStop(1, t2);
        g.fillStyle = gr; g.fillRect(x, y, cw, ch);
      }
      const fs = Math.max(16, Math.min(44, Math.round(Math.min(cw, ch) * 0.1)));
      g.font = `700 ${fs}px system-ui, sans-serif`;
      const lines = wrapLines(g, v.text, cw - fs * 1.2, 3), bh = lines.length * fs * 1.25 + fs * 1.1;
      const sh = g.createLinearGradient(0, y + ch - bh * 1.4, 0, y + ch); sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,.72)");
      g.fillStyle = sh; g.fillRect(x, y + ch - bh * 1.4, cw, bh * 1.4);
      g.fillStyle = "#fff"; g.textBaseline = "top";
      lines.forEach((ln, li) => g.fillText(ln, x + fs * 0.6, y + ch - bh + fs * 0.4 + li * fs * 1.25));
      if (v.done) {
        const rr = fs * 0.9; g.fillStyle = "#008575"; g.beginPath(); g.arc(x + cw - rr * 1.3, y + rr * 1.3, rr, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#fff"; g.lineWidth = Math.max(3, rr * 0.18); g.lineCap = "round"; g.lineJoin = "round";
        g.beginPath(); g.moveTo(x + cw - rr * 1.3 - rr * 0.45, y + rr * 1.3); g.lineTo(x + cw - rr * 1.3 - rr * 0.1, y + rr * 1.3 + rr * 0.35); g.lineTo(x + cw - rr * 1.3 + rr * 0.5, y + rr * 1.3 - rr * 0.35); g.stroke();
      }
      g.restore(); g.textBaseline = "middle";
    });
    c.toBlob((blob) => {
      if (!blob) { toast("Obrázek se nepodařilo vytvořit."); return; }
      const a = h("a", { href: URL.createObjectURL(blob), download: `vision-board-${label}.png` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      toast("Vision board je stažený.");
    }, "image/png");
  }
  qa("#vision-export button").forEach((b) => b.addEventListener("click", () => { $("vision-menu").close(); exportVision(b.dataset.size); }));

  /* ---------- Kam mířím ---------- */
  const GOAL_LIMIT = 3;
  function renderGoals() {
    const goals = liveMind().filter((x) => x.kind === "goal");
    $("goal-list").replaceChildren(...goals.map((g) => {
      const next = h("input", { class: "mind-input", type: "text", maxlength: "200", autocomplete: "off", "data-k": "gnext:" + g.id, "aria-label": `Další krok k cíli: ${g.text}`, placeholder: "Další krok" });
      next.value = g.next || "";
      next.addEventListener("change", () => editMind(g.id, (x) => { x.next = next.value.trim().slice(0, 200); }));
      return h("li", { class: "goal-item" },
        h("div", { class: "goal-top" }, h("strong", { class: "dir-text" }, g.text),
          h("button", { type: "button", class: "icon-btn", "aria-label": `Smazat cíl: ${g.text}`, title: "Smazat cíl", on: { click: () => editMind(g.id, (x) => { x.deleted = true; }, "Cíl smazán.") } }, icon("x"))),
        h("div", { class: "goal-next" }, next,
          h("button", { type: "button", class: "pill pill-sm", "data-k": "gtask:" + g.id, on: { mousedown: (e) => e.preventDefault(), click: () => { const v = next.value; next.value = ""; if (!goalToTask(g.id, v)) next.value = v; } } }, "Do úkolů")));
    }));
    $("goal-form").hidden = goals.length >= GOAL_LIMIT;
  }

  function goalToTask(id, value) {
    const text = String(value || "").trim().slice(0, 200), cat = liveCats()[0];
    if (!text) { toast("Nejdřív napiš další krok."); return false; }
    if (!cat) { toast("Nejdřív si přidej kategorii."); return false; }
    commit((s) => {
      s.tasks.push(nTask({ id: uuid(), category_id: cat.id, text, status: "backlog", lane: "fire", pos: Date.now(), effort: "light", updated_at: nowIso() }));
      const g = s.mind.find((x) => x.id === id); if (g) g.next = "";
    }, `Přidáno do zásobníku (${cat.name}).`);
    return true;
  }

  $("goal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("goal-text").value.trim().slice(0, 200);
    if (!text) return;
    $("goal-text").value = "";
    commit((s) => { s.mind = s.mind || []; s.mind.push({ id: uuid(), kind: "goal", text, next: "", pos: Date.now(), updated_at: nowIso() }); }, "Cíl uložen.");
  });

  /* ---------- Přehled: historie, statistiky, odhad ---------- */
  const svgEl = (tag, attrs, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v);
    e.append(...kids.flat().filter((x) => x != null));
    return e;
  };
  const fmtDM = (s) => { const d = parseDay(s); return `${d.getDate()}. ${d.getMonth() + 1}.`; };
  const C_ENERGY = "#008575", C_LOAD = "#6d5fb0";
  const CONF = { none: "Zatím málo dat", low: "Orientačně, zatím málo dní", mid: "Předběžný odhad", high: "Odhad s nalezeným cyklem" };

  function lineChart(st) {
    const W = 680, H = 230, pl = 34, pr = 12, pt = 14, pb = 28, span = 36;
    const todayN = Stats.dn(dayKey()), n0 = todayN - 29;
    const x = (n) => pl + ((n - n0) / (span - 1)) * (W - pl - pr);
    const y = (v) => pt + (1 - v / 100) * (H - pt - pb);
    const recent = st.rows.filter((r) => Stats.dn(r.date) >= n0);
    const avg = (k) => (recent.length ? Math.round(recent.reduce((s, r) => s + r[k], 0) / recent.length) : 0);
    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img",
      "aria-label": `Graf energie a vytížení za posledních 30 dní a odhad na 7 dní. Zadáno ${recent.length} dní, průměrná energie ${avg("energy")} %, průměrné vytížení ${avg("load")} %.`,
    });
    for (const g of [0, 50, 100]) {
      svg.append(svgEl("line", { x1: pl, x2: W - pr, y1: y(g), y2: y(g), class: "ch-grid" }), svgEl("text", { x: pl - 6, y: y(g) + 4, class: "ch-t", "text-anchor": "end" }, String(g)));
    }
    svg.append(svgEl("rect", { x: x(todayN), y: pt, width: x(todayN + 6) - x(todayN) + 8, height: H - pt - pb, class: "ch-fc" }),
      svgEl("text", { x: x(todayN) + 6, y: pt + 12, class: "ch-t" }, "odhad"));
    for (let k = 0; k < span; k += 7) if (Math.abs(n0 + k - todayN) > 3) svg.append(svgEl("text", { x: x(n0 + k), y: H - 8, class: "ch-t", "text-anchor": "middle" }, fmtDM(Stats.ds(n0 + k))));
    svg.append(svgEl("text", { x: x(todayN), y: H - 8, class: "ch-t ch-today", "text-anchor": "middle" }, "dnes"));
    const byN = new Map(recent.map((r) => [Stats.dn(r.date), r]));
    for (const [key, color, shape] of [["load", C_LOAD, "sq"], ["energy", C_ENERGY, "ci"]]) {
      let seg = [];
      const flush = () => { if (seg.length > 1) svg.append(svgEl("polyline", { points: seg.map((p) => p.join(",")).join(" "), fill: "none", stroke: color, "stroke-width": 2.5, "stroke-linejoin": "round" })); seg = []; };
      for (let n = n0; n <= todayN; n++) {
        const r = byN.get(n);
        if (!r) { flush(); continue; }
        seg.push([x(n).toFixed(1), y(r[key]).toFixed(1)]);
      }
      flush();
      for (const [n, r] of byN) {
        svg.append(shape === "ci" ? svgEl("circle", { cx: x(n), cy: y(r[key]), r: 3.6, fill: color })
          : svgEl("rect", { x: x(n) - 3.3, y: y(r[key]) - 3.3, width: 6.6, height: 6.6, fill: color }));
      }
      if (st.forecast.length) {
        svg.append(svgEl("polyline", { points: st.forecast.map((f, i) => `${x(todayN + i).toFixed(1)},${y(f[key].v).toFixed(1)}`).join(" "), fill: "none", stroke: color, "stroke-width": 2.5, "stroke-dasharray": "2 6", "stroke-linecap": "round" }));
      }
    }
    return svg;
  }

  function cycleChart(cy) {
    const W = 680, H = 150, pl = 12, pr = 12, pt = 14, pb = 24, L = cy.curve.length;
    const m = Math.max(10, ...cy.curve.map(Math.abs));
    const x = (i) => pl + (i / (L - 1)) * (W - pl - pr), y = (v) => pt + (1 - (v + m) / (2 * m)) * (H - pt - pb);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": `Křivka tvého cyklu o délce ${L} dní. Dnes je ${cy.day}. den, energie je zde ${cy.level === "high" ? "nadprůměrná" : cy.level === "low" ? "podprůměrná" : "průměrná"}.` });
    svg.append(svgEl("line", { x1: pl, x2: W - pr, y1: y(0), y2: y(0), class: "ch-grid" }),
      svgEl("polyline", { points: cy.curve.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), fill: "none", stroke: C_ENERGY, "stroke-width": 3, "stroke-linejoin": "round" }),
      svgEl("line", { x1: x(cy.phaseNow), x2: x(cy.phaseNow), y1: pt, y2: H - pb, class: "ch-now" }),
      svgEl("circle", { cx: x(cy.phaseNow), cy: y(cy.curve[cy.phaseNow]), r: 5, fill: "#fff", stroke: C_ENERGY, "stroke-width": 3 }),
      svgEl("text", { x: Math.min(W - 30, Math.max(30, x(cy.phaseNow))), y: H - 6, class: "ch-t ch-today", "text-anchor": "middle" }, "dnes"),
      svgEl("text", { x: pl, y: H - 6, class: "ch-t" }, "začátek"), svgEl("text", { x: W - pr, y: H - 6, class: "ch-t", "text-anchor": "end" }, `${L}. den`));
    return svg;
  }

  function statPanel(title, ...kids) {
    return h("section", { class: "panel stat-panel" }, h("header", { class: "panel-head" }, h("h2", null, title)), ...kids);
  }

  function renderStats() {
    const st = stats(), box = $("stats-body"), parts = [];
    const todayStr = dayKey();

    if (st.n < Stats.CFG.minRows) {
      parts.push(statPanel("Zatím sbírám data",
        h("p", { class: "muted" }, `Zadáno ${st.n} ze ${Stats.CFG.minRows} dní. Energii a vytížení zadáváš v záložce Plán a energie ve Stavu dne. Každý den se uloží sám. Po ${Stats.CFG.minRows} dnech ukážu první odhad, po 14 dnech týdenní rytmus a po několika týdnech případně i tvůj vlastní cyklus.`),
        h("div", { class: "meter" }, h("div", { class: "meter-bar", role: "img", "aria-label": `${st.n} ze ${Stats.CFG.minRows} dní` }, h("span", { style: `width:${Math.min(100, (st.n / Stats.CFG.minRows) * 100)}%` })), h("span", { class: "meter-txt" }, `${st.n} / ${Stats.CFG.minRows}`)),
        h("a", { class: "btn btn-primary", href: "#/plan" }, "Zadat dnešek"),
        h("span", { class: "muted small" }, " Zapomněla jsi na některé dny? Použij Doplnit den nahoře.")));
    } else {
      // odhad
      const cards = st.forecast.map((f, i) => h("div", { class: "fc-card" + (i === 0 ? " is-today" : "") },
        h("b", null, i === 0 ? "Dnes" : f.label), h("span", { class: "fc-date" }, fmtDM(f.date)),
        ...[["Energie", f.energy, "e"], ["Vytížení", f.load, "l"]].map(([lbl, p, k]) => h("div", { class: "fc-m fc-" + k },
          h("div", { class: "fc-row" }, h("span", null, lbl), h("b", null, p.v + " %")),
          h("div", { class: "fc-bar", "aria-hidden": "true" }, h("span", { class: "fc-range", style: `left:${p.lo}%;width:${Math.max(2, p.hi - p.lo)}%` }), h("i", { style: `left:${p.v}%` })),
          h("small", null, `${p.lo}–${p.hi} %`)))));
      parts.push(statPanel("Odhad na dnes a dalších 6 dní",
        h("p", { class: "conf conf-" + st.confidence }, CONF[st.confidence]),
        h("div", { class: "fc-grid" }, cards),
        h("p", { class: "muted small" }, "Z tvých zadaných dnů. Světlý pruh je pravděpodobné rozmezí. Ve Stavu dne je podle odhadu předvyplněno, ale rozhoduješ vždy ty.")));
    }

    // graf
    if (st.n) {
      parts.push(statPanel("Posledních 30 dní",
        h("div", { class: "legend" }, h("span", null, h("i", { class: "lg lg-e" }), "Energie"), h("span", null, h("i", { class: "lg lg-l" }), "Vytížení"), st.forecast.length ? h("span", { class: "muted" }, "tečkovaně: odhad") : null),
        lineChart(st)));
    }

    // týdenní rytmus
    if (st.n >= Stats.CFG.weekdayRows) {
      parts.push(statPanel("Týdenní rytmus",
        h("p", { class: "muted small" }, "Průměr podle dne v týdnu."),
        h("div", { class: "wk" }, st.weekday.map((w) => h("div", { class: "wk-col" },
          h("div", { class: "wk-bars", role: "img", "aria-label": `${w.label}: energie ${w.energy ?? "?"} %, vytížení ${w.load ?? "?"} %, zadáno ${w.count} dní` },
            h("i", { class: "wk-e", style: `height:${w.energy ?? 0}%` }), h("i", { class: "wk-l", style: `height:${w.load ?? 0}%` })),
          h("b", null, w.label), h("small", null, w.energy == null ? "–" : w.energy + " %"))))));
    }

    // cyklus
    const cyBody = [];
    const marks = liveDays().filter((d) => d.cycle_start).map((d) => d.date).sort();
    if (st.cycle) {
      const cy = st.cycle, lvl = { high: "vyšší než obvykle", mid: "průměrná", low: "nižší než obvykle" }[cy.level];
      cyBody.push(h("p", null, cy.kind === "anchors"
        ? `Podle tebou označených začátků trvá tvůj cyklus zhruba ${cy.length} dní. Dnes je ${cy.day}. den a energie bývá v téhle části ${lvl}.`
        : `V tvých datech se energie opakuje zhruba po ${cy.length} dnech. Dnes jsi asi v části, kde je energie ${lvl}.`),
        h("p", { class: "muted" }, `Čekám to takhle: vyšší energie kolem ${fmtDM(cy.nextHigh)}, nižší kolem ${fmtDM(cy.nextLow)} (rozdíl mezi nejlepší a nejhorší částí je zhruba ${cy.amplitude} procentních bodů).`),
        cycleChart(cy));
    } else if (st.n < Stats.CFG.lagMinRows && marks.length < 2) {
      cyBody.push(h("p", { class: "muted" }, `Cyklus se dá hledat zhruba od ${Stats.CFG.lagMinRows} zadaných dní (asi 6 týdnů). Zatím máš ${st.n}. Nic nepřehaduji, dokud na to nemám dost dat.`));
    } else {
      cyBody.push(h("p", { class: "muted" }, "V datech zatím nevidím zřetelné opakování. To je v pořádku: buď žádný pravidelný cyklus není, nebo je potřeba víc dní. Odhad se opírá jen o týdenní rytmus a poslední dny."));
    }
    cyBody.push(h("div", { class: "cycle-tools" },
      h("button", { type: "button", class: "btn btn-sm", id: "cycle-mark", on: { click: toggleCycleToday } }, dayRec(todayStr) && dayRec(todayStr).cycle_start ? "Zrušit označení dneška" : "Dnes začíná nový cyklus"),
      h("span", { class: "muted small" }, marks.length ? `Označené začátky: ${marks.slice(-4).map(fmtDM).join(", ")}${marks.length > 4 ? "…" : ""}` : "Volitelné: když sleduješ nějaký svůj pravidelný cyklus, označ jeho začátek (stačí 2×) a odhad bude přesnější.")));
    cyBody.push(h("p", { class: "muted small" }, "Je to statistický odhad z tvých vlastních záznamů, ne měření a ne zdravotní pomůcka. Když ti nesedí, klidně ho ignoruj."));
    parts.push(statPanel("Tvůj cyklus (experimentální)", ...cyBody));

    // výkon podle energie
    parts.push(statPanel("Kolik zvládneš při jaké energii",
      st.bands.length
        ? h("div", { class: "bands" }, st.bands.map((b) => h("div", { class: "band" },
            h("b", null, b.label), h("span", null, `${b.avgTasks} ${plural(Math.round(b.avgTasks), "úkol", "úkoly", "úkolů")} denně, ${b.avgPoints} b`), h("small", null, `z ${b.days} dní`))))
        : h("p", { class: "muted" }, "Zatím nemám dost údajů. Potřebuji splněné úkoly (odškrtávej je v aplikaci) a aspoň 3 dny v každém pásmu energie."),
      h("p", { class: "muted small" }, "Body: lehký úkol 1, střední 2, náročný 4. Počítají se úkoly odškrtnuté v daný den. Pomůže to doladit, kolik si na dnešek plánovat.")));

    // historie
    const hist = liveDays().filter((d) => d.set).sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 14);
    if (hist.length) {
      parts.push(statPanel("Poslední záznamy",
        h("ul", { class: "hist" }, hist.map((d) => h("li", null,
          h("span", { class: "hist-d" }, `${Stats.WD[Stats.wdOf(Stats.dn(d.date))]} ${fmtDM(d.date)}`),
          h("span", null, `energie ${d.energy} %, vytížení ${d.load} %`), d.cycle_start ? h("span", { class: "chip" }, "začátek cyklu") : null,
          h("button", { type: "button", class: "btn btn-sm btn-ghost", on: { click: () => openDayDialog(d.date) } }, "Upravit"))))));
    }
    box.replaceChildren(...parts);
  }

  function toggleCycleToday() {
    const k = dayKey();
    commit((s) => {
      const cur = s.days.find((d) => d.date === k);
      if (cur) { if (cur.cycle_start) delete cur.cycle_start; else cur.cycle_start = true; delete cur.deleted; }
      else { const v = dayValues(); s.days.push({ id: k, date: k, energy: v.energy, load: v.load, set: false, cycle_start: true, updated_at: nowIso() }); }
    }, "Označeno. Odhad se přepočítá.");
  }

  let dayEditDate = null;
  function fillDayDialog(date) {
    dayEditDate = date;
    const r = dayRec(date);
    $("day-energy").value = r ? r.energy : 55;
    $("day-load").value = r ? r.load : 40;
    $("day-cycle").checked = Boolean(r && r.cycle_start);
    $("day-delete").hidden = !r;
    $("day-error").textContent = "";
    paintDaySliders();
  }
  function paintDaySliders() {
    for (const [id, out] of [["day-energy", "day-energy-v"], ["day-load", "day-load-v"]]) {
      $(out).textContent = $(id).value + " %"; er_style($(id), +$(id).value);
    }
  }
  function openDayDialog(date) {
    $("day-date").max = dayKey();
    $("day-date").value = date || dayKey();
    fillDayDialog($("day-date").value);
    closeSide();
    $("day-dialog").showModal();
    $("day-energy").focus();
  }
  $("day-add").addEventListener("click", () => openDayDialog());
  $("day-date").addEventListener("change", () => { if ($("day-date").value) fillDayDialog($("day-date").value); });
  $("day-energy").addEventListener("input", paintDaySliders);
  $("day-load").addEventListener("input", paintDaySliders);
  $("day-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const date = $("day-date").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > dayKey()) { $("day-error").textContent = "Vyber den, který už nastal."; return; }
    const energy = +$("day-energy").value, load = +$("day-load").value, cyc = $("day-cycle").checked;
    commit((s) => {
      const cur = s.days.find((d) => d.date === date);
      if (cur) { cur.energy = energy; cur.load = load; cur.set = true; delete cur.deleted; if (cyc) cur.cycle_start = true; else delete cur.cycle_start; }
      else s.days.push(Object.assign({ id: date, date, energy, load, set: true, updated_at: nowIso() }, cyc ? { cycle_start: true } : {}));
    }, `Uloženo: ${fmtDM(date)}.`);
    $("day-dialog").close();
  });
  $("day-delete").addEventListener("click", () => {
    const date = dayEditDate;
    commit((s) => { const cur = s.days.find((d) => d.date === date); if (cur) cur.deleted = true; }, `Záznam ${fmtDM(date)} smazán.`);
    $("day-dialog").close();
  });

  /* ---------- Úložiště ---------- */
  function renderStoreStatus() {
    const box = $("st-status");
    if (!box) return;
    const connected = Boolean(gh);
    $("st-connected-block").hidden = !connected;
    $("st-logout").hidden = !USER;
    $("st-conn-note").textContent = "Odhlášení smaže z tohoto zařízení místní kopii dat. V cloudu zůstávají.";
    const [txt, cls] = SYNC[syncKind];
    box.className = "st-status " + cls;
    box.replaceChildren(h("span", { class: "dot-s" }),
      h("div", null,
        h("strong", null, connected ? txt : "Data jsou jen v tomto zařízení"),
        connected ? h("p", null, `Přihlášena jako ${(gh && gh.label) || ""}`) : h("p", null, "Přihlas se a úkoly budou na všech zařízeních."),
        syncDetail ? h("p", { class: "st-detail" }, syncDetail) : null));
  }

  function openStore() {
    renderStoreStatus();
    closeSide();
    $("store-dialog").showModal();
  }
  $("sync").addEventListener("click", openStore);
  $("sync-mini").addEventListener("click", openStore);

  $("store-form").addEventListener("submit", (e) => e.preventDefault());
  $("st-sync").addEventListener("click", () => { sync(); });

  $("st-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ app: "stickies", v: 3, exported_at: nowIso(), ...state }, null, 1)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `stickies-zaloha-${dayKey()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  $("st-import").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      if (!raw || !Array.isArray(raw.tasks) || !Array.isArray(raw.categories)) throw new Error("bad");
      const incoming = normalize(raw);
      const before = liveTasks().length;
      const beforeC = (state.career || []).filter((x) => x.kind === "course" && !x.deleted).length;
      state = merge(state, incoming);
      reconcileStudyLinks();
      version++; meta.dirty = true; persist(); render(); scheduleSave();
      $("store-dialog").close();
      const addC = Math.max(0, (state.career || []).filter((x) => x.kind === "course" && !x.deleted).length - beforeC);
      toast(`Záloha načtena. Přibylo ${Math.max(0, liveTasks().length - before)} úkolů${addC ? ` a ${addC} ${plural(addC, "kurz", "kurzy", "kurzů")}` : ""}.`);
    } catch {
      $("st-error").textContent = "Tenhle soubor nevypadá jako záloha ze Stickies.";
    }
  });

  /* =====================================================================
     Stav dne (posuvníky)
     ===================================================================== */
  for (const id of ["energy-range", "load-range"]) {
    const el = $(id);
    el.addEventListener("input", () => paintEnergy(+$("energy-range").value, +$("load-range").value));
    el.addEventListener("change", () => {
      const energy = +$("energy-range").value, load = +$("load-range").value;
      commit((s) => {
        const k = dayKey(), cur = s.days.find((d) => d.date === k);
        if (cur) { cur.energy = energy; cur.load = load; cur.set = true; delete cur.deleted; }
        else s.days.push({ id: k, date: k, energy, load, set: true, updated_at: nowIso() });
      });
    });
  }

  /* =====================================================================
     Pohodlí a vzhled (nastavení tohoto zařízení)
     ===================================================================== */
  const FS_OPTIONS = [[1, "Normální"], [1.15, "Větší"], [1.3, "Velký"], [1.6, "Největší"], [2, "200 %"]];
  const prefs = Object.assign({ fs: 1, calm: false, still: false, sound: true, theme: "system", board: "columns", home: "ted" }, store.get(K.pref, {}));
  const reduceMotion = () => prefs.still || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function applyPrefs() {
    const r = document.documentElement;
    r.style.setProperty("--fs", String(prefs.fs));
    r.dataset.calm = prefs.calm ? "1" : "0";
    r.dataset.still = prefs.still ? "1" : "0";
    applyTheme();
  }
  const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
  function resolvedTheme() { return prefs.theme === "dark" || (prefs.theme !== "light" && darkMq.matches) ? "dark" : "light"; }
  function applyTheme() {
    const t = resolvedTheme();
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("stickies:theme", prefs.theme); } catch { /* bez uložení */ }
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "dark" ? "#000000" : "#f2f2f7");
    const d = studyFrame && studyFrame.contentDocument;
    if (d) d.documentElement.dataset.theme = t;
  }
  darkMq.addEventListener("change", () => { if (prefs.theme === "system") applyTheme(); });
  function savePrefs() { store.set(K.pref, prefs); applyPrefs(); syncStudyFrame(); }
  function buildPrefs() {
    $("pref-fs").replaceChildren(...FS_OPTIONS.map(([v, label]) => h("label", { class: "seg" },
      h("input", Object.assign({ type: "radio", name: "pref-fs", value: String(v) }, prefs.fs === v ? { checked: true } : {})),
      h("span", null, label))));
    $("pref-fs").addEventListener("change", (e) => { prefs.fs = +e.target.value; savePrefs(); });
    $("pref-theme").replaceChildren(...[["system", "Podle systému"], ["light", "Světlý"], ["dark", "Tmavý"]].map(([v, label]) => h("label", { class: "seg" },
      h("input", Object.assign({ type: "radio", name: "pref-theme", value: v }, prefs.theme === v ? { checked: true } : {})),
      h("span", null, label))));
    $("pref-theme").addEventListener("change", (e) => { prefs.theme = e.target.value; savePrefs(); });
    $("pref-board").replaceChildren(...[["columns", "Sloupce"], ["capacity", "Kapacita hlavy"]].map(([v, label]) => h("label", { class: "seg" },
      h("input", Object.assign({ type: "radio", name: "pref-board", value: v }, prefs.board === v ? { checked: true } : {})),
      h("span", null, label))));
    $("pref-board").addEventListener("change", (e) => { prefs.board = e.target.value; savePrefs(); render(); });
    $("pref-home").replaceChildren(...[["ted", "Teď (plán dne)"], ["nastenka", "Nástěnka"]].map(([v, label]) => h("label", { class: "seg" },
      h("input", Object.assign({ type: "radio", name: "pref-home", value: v }, prefs.home === v ? { checked: true } : {})),
      h("span", null, label))));
    $("pref-home").addEventListener("change", (e) => { prefs.home = e.target.value; savePrefs(); });
    for (const [id, key] of [["pref-calm", "calm"], ["pref-still", "still"], ["pref-sound", "sound"]]) {
      $(id).checked = Boolean(prefs[key]);
      $(id).addEventListener("change", () => { prefs[key] = $(id).checked; savePrefs(); });
    }
  }
  $("open-prefs").addEventListener("click", () => { closeSide(); $("prefs-dialog").showModal(); });
  $("open-print").addEventListener("click", () => { closeSide(); $("print-dialog").showModal(); });

  /* ---------- Boční nabídka: sbalení do lišty s ikonami a rozbalení kategorií ---------- */
  const sideUi = { min: store.get("stickies:sidemin", false) === true, cats: store.get("stickies:catsopen", true) !== false };
  function applySide() {
    document.body.classList.toggle("side-min", sideUi.min);
    const b = $("side-collapse"), t = sideUi.min ? "Rozbalit boční nabídku" : "Sbalit boční nabídku";
    b.setAttribute("aria-expanded", String(!sideUi.min)); b.setAttribute("aria-label", t); b.title = t;
    $("side-cats-toggle").setAttribute("aria-expanded", String(sideUi.cats));
    $("side-cats").hidden = !sideUi.cats;
    for (const a of qa("#sidebar .nav-item")) { const l = a.querySelector("span:not(.dot):not(.nav-n)"); a.title = sideUi.min && l ? l.textContent : ""; }
    for (const f of qa("#sidebar .foot-btn")) f.title = sideUi.min ? f.textContent.trim() : "";
  }
  $("side-collapse").addEventListener("click", () => { sideUi.min = !sideUi.min; store.set("stickies:sidemin", sideUi.min); applySide(); });
  $("side-cats-toggle").addEventListener("click", () => { sideUi.cats = !sideUi.cats; store.set("stickies:catsopen", sideUi.cats); applySide(); });

  $("plan-calshow").addEventListener("click", () => {
    if (!calList().length) { openCalDialog(); return; }
    setCalShown(!calShown());
  });
  $("plan-cals").addEventListener("click", openCalDialog);
  $("cal-master").addEventListener("change", (e) => setCalShown(e.target.checked));
  $("cal-refresh").addEventListener("click", () => { ensureCalendars(true); renderCalDialog(); });
  $("cal-add").addEventListener("submit", (e) => {
    e.preventDefault();
    const url = $("cal-url").value.trim();
    const name = $("cal-name").value.trim() || "Kalendář";
    if (!/^(https|webcals?):\/\/(calendar\.google\.com|[a-z0-9-]+\.icloud\.com|outlook\.(live|office365|office)\.com)\//i.test(url)) {
      $("cal-err").textContent = "Podporuju odkazy z Google Kalendáře, iCloudu (Apple) a Outlooku. Zkopíruj adresu ve formátu iCal / webcal.";
      return;
    }
    if (calList().some((c) => c.url === url)) { $("cal-err").textContent = "Tenhle kalendář už máš přidaný."; return; }
    $("cal-err").textContent = "";
    const color = calUi.newColor;
    calUi.newColor = CAL_COLORS[(CAL_COLORS.indexOf(color) + 1) % CAL_COLORS.length];
    commit((st) => { st.mind = st.mind || []; st.mind.push({ id: uuid(), kind: "calendar", text: name.slice(0, 200), url, color, pos: Date.now(), updated_at: nowIso() }); }, "Kalendář přidán.");
    $("cal-url").value = ""; $("cal-name").value = "";
    if (!calShown()) { planSet.cal = true; savePlanSet(); }
    renderCalDialog();
    if (ROUTE.name === "plan") renderPlan(); else ensureCalendars();
  });
  $("print-go").addEventListener("click", () => { const d = $("print-done").checked, s = $("print-steps").checked; $("print-dialog").close(); printTasks(d, s); });

  /* =====================================================================
     Soustředění: jeden úkol, viditelný čas
     ===================================================================== */
  const FOCUS_DEFAULT = { light: 10, medium: 25, hard: 25 };
  const FOCUS_PRESETS = [5, 15, 25, 45];
  const CIRC = 628.32;
  const focus = { id: null, dur: 0, left: 0, endAt: 0, running: false, finished: false, kind: "work", timer: null, msg: "" };
  const fmtClock = (ms) => { const s = Math.ceil(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
  let audio = null;

  function unlockAudio() {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch { /* bez zvuku */ }
  }
  function beep() {
    if (!prefs.sound || !audio) return;
    try {
      const t0 = audio.currentTime;
      [660, 880].forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain(), t = t0 + i * 0.28;
        o.frequency.value = f; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        o.start(t); o.stop(t + 0.28);
      });
    } catch { /* nic */ }
  }

  function pageTitle() {
    return ROUTE.name === "ted" ? "Teď · Stickies" : ROUTE.name === "kat" && catById(ROUTE.id) ? `${catById(ROUTE.id).name} · Stickies` : ROUTE.name === "nastenka" ? "Nástěnka · Stickies" : ROUTE.name === "rutiny" ? "Rutiny · Stickies" : ROUTE.name === "prehled" ? "Přehled · Stickies" : ROUTE.name === "kariera" ? "Kariéra · Stickies" : ROUTE.name === "smer" ? "Směr · Stickies" : ROUTE.name === "aplikace" ? "Aplikace · Stickies" : ROUTE.name === "vize" ? "Vision board · Stickies" : ROUTE.name === "studium" ? "Studium · Stickies" : ROUTE.name === "plan" ? "Plán a energie · Stickies" : ROUTE.name === "dnes" ? "Dnes · Stickies" : "Nástěnka · Stickies";
  }
  function setTitle() { document.title = focus.running ? `⏱ ${fmtClock(focus.left)} · Stickies` : pageTitle(); }

  function updateClock() {
    $("focus-time").textContent = fmtClock(focus.left);
    $("focus-ring").style.strokeDashoffset = String(CIRC * (1 - (focus.dur ? focus.left / focus.dur : 0)));
    setTitle();
  }

  function renderFocus() {
    setTitle();
    const d = $("focus-dialog");
    if (!d.open) return;
    const t = taskById(focus.id);
    if (!t || t.status === "done") { d.close(); return; }
    const c = catById(t.category_id) || { color: "violet", name: "" };
    d.className = `focus c-${c.color}`;
    $("focus-title").textContent = t.text;
    $("focus-cat").textContent = c.name;
    $("focus-kind").textContent = focus.kind === "break" ? "Pauza" : "Soustředění";
    updateClock();

    $("focus-presets").replaceChildren(...FOCUS_PRESETS.map((m) => h("button", {
      type: "button", class: "preset", "aria-pressed": String(focus.kind === "work" && focus.dur === m * 60000),
      on: { click: () => setFocusDur(m) },
    }, `${m} min`)));

    const tog = $("focus-toggle");
    tog.hidden = focus.finished;
    tog.replaceChildren(icon(focus.running ? "pause" : "play"), focus.running ? "Pauza" : focus.left < focus.dur ? "Pokračovat" : "Začít");
    $("focus-more").hidden = !(focus.finished && focus.kind === "work");
    $("focus-break").hidden = !(focus.finished && focus.kind === "work");

    $("focus-msg").textContent = focus.finished ? "Čas vypršel. Co dál?"
      : focus.running ? (focus.kind === "break" ? "Odpočívej. Vstaň, napij se, protáhni se." : "Dělej jen tohle. Zbytek počká.")
      : focus.left < focus.dur ? "Pozastaveno."
      : focus.msg || "Stačí začít. Klidně jen na 5 minut.";

    $("focus-steps").replaceChildren(...t.steps.map((s) => h("li", { class: "step-li" },
      h("button", {
        type: "button", class: "step" + (s.done ? " is-done" : ""), "data-k": "fstep:" + s.id, "aria-pressed": String(s.done),
        on: { click: () => act.step(t.id, s.id) },
      }, h("span", { class: "box" }, icon("tick")), h("span", { class: "st-text" }, s.text)))));
  }

  function tick() {
    if (!focus.running) return;
    focus.left = Math.max(0, focus.endAt - Date.now());
    if (focus.left === 0) finishFocus(); else updateClock();
  }
  function startTimer() {
    unlockAudio();
    focus.running = true; focus.finished = false;
    focus.endAt = Date.now() + focus.left;
    clearInterval(focus.timer);
    focus.timer = setInterval(tick, 250);
    renderFocus();
  }
  function pauseTimer() { tick(); focus.running = false; clearInterval(focus.timer); renderFocus(); }
  function stopFocus() { clearInterval(focus.timer); focus.running = false; focus.finished = false; focus.id = null; setTitle(); }
  function setFocusDur(m) {
    focus.kind = "work"; focus.dur = m * 60000; focus.left = focus.dur; focus.finished = false;
    if (focus.running) focus.endAt = Date.now() + focus.left;
    renderFocus();
  }
  function finishFocus() {
    clearInterval(focus.timer);
    focus.running = false; focus.left = 0;
    beep();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    const t = taskById(focus.id);
    if (focus.kind === "break") {
      const mins = t ? FOCUS_DEFAULT[t.effort] : 25;
      Object.assign(focus, { kind: "work", dur: mins * 60000, left: mins * 60000, finished: false, msg: "Pauza skončila. Jdeš dál?" });
    } else focus.finished = true;
    if (!$("focus-dialog").open) {
      toast(focus.kind === "work" && !focus.finished ? "Pauza skončila." : `Čas vypršel: ${t ? t.text : ""}`,
        { action: t ? { label: "Otevřít", fn: () => openFocus(focus.id, true) } : null, ms: 20000 });
    }
    renderFocus();
  }

  function openFocus(id, keep) {
    const t = taskById(id);
    if (!t) return;
    if (!(keep && focus.id === id)) {
      clearInterval(focus.timer);
      Object.assign(focus, { id, kind: "work", dur: FOCUS_DEFAULT[t.effort] * 60000, running: false, finished: false, msg: "" });
      focus.left = focus.dur;
    }
    const d = $("focus-dialog");
    if (!d.open) d.showModal();
    renderFocus();
    $("focus-toggle").focus();
  }

  $("focus-toggle").addEventListener("click", () => (focus.running ? pauseTimer() : startTimer()));
  $("focus-more").addEventListener("click", () => { focus.kind = "work"; focus.dur = 10 * 60000; focus.left = focus.dur; startTimer(); });
  $("focus-break").addEventListener("click", () => { focus.kind = "break"; focus.dur = 5 * 60000; focus.left = focus.dur; startTimer(); });
  $("focus-close").addEventListener("click", () => $("focus-dialog").close());
  $("focus-dialog").addEventListener("close", () => {
    if (focus.running) toast("Časovač běží dál na pozadí.", { action: { label: "Otevřít", fn: () => openFocus(focus.id, true) } });
  });
  $("focus-done").addEventListener("click", () => {
    const id = focus.id;
    if (!id) return;
    const rect = $("focus-done").getBoundingClientRect();
    stopFocus();
    $("focus-dialog").close();
    act.complete(id, { getBoundingClientRect: () => rect });
  });

  /* =====================================================================
     Teď: appka sama sestaví plán dne podle energie, vytížení a kalendáře.
     Vidět je jeden úkol a fronta „Potom“. Nic se nemusí vybírat.
     ===================================================================== */
  const SWEEP_MAX = 5, AWAY_DAYS = 3, DAY_END = 21 * 60;
  const PLAN_MIN = { light: 15, medium: 30, hard: 60 };      // odhad, když úkol vlastní nemá
  const LEVELS = [["low", "Málo", 25, 120], ["mid", "Normálně", 55, 240], ["high", "Hodně", 85, 360]];   // id, popis, energie, minuty práce
  const PLAN_LEAST = 4, PLAN_MOST = 14;
  const nowUi = { sweep: false, draft: "", building: false };
  // přestávka delší než pár dní: přivítat bez výčitek
  const away = (() => {
    const last = store.get("stickies:lastseen", 0), t = Date.now();
    store.set("stickies:lastseen", t);
    return last > 0 && t - last > AWAY_DAYS * 86400000;
  })();

  const openTask = (t) => t.status !== "done" && Boolean(catById(t.category_id));
  const picksToday = () => liveTasks().filter((t) => t.now && t.now.d === dayKey() && catById(t.category_id)).sort((a, b) => a.now.n - b.now.n);
  const planMin = (t) => t.est || PLAN_MIN[t.effort];
  const levelOf = () => { const e = dayValues().energy; return LEVELS[e < 40 ? 0 : e < 70 ? 1 : 2]; };
  const nowPool = () => starterQueue().filter((t) => openTask(t) && !t.worry && !isDeferred(t) && t.skip !== dayKey() && !(t.now && t.now.d === dayKey()));

  /** Kolik minut práce se do dneška ještě vejde: energie, vytížení nebo události z kalendáře a hodiny do večera. */
  function budgetMin() {
    const level = levelOf(), v = dayValues(), clock = new Date(), from = clock.getHours() * 60 + clock.getMinutes();
    const events = calEventsFor(dayKey()).filter((e) => !e.ad && e.e > from);
    const busy = events.reduce((n, e) => n + e.e - Math.max(e.s, from), 0);
    const byEnergy = events.length ? level[3] : level[3] * (1 - v.load / 200);
    return Math.round(Math.max(45, Math.min(byEnergy, DAY_END - from - busy)));
  }

  /** Vybere úkoly do daného počtu minut a seřadí je: lehký rozjezd, potom to těžké, dál se střídají kategorie. */
  function buildPlan(minutes, least) {
    const level = levelOf()[0];
    const score = (t) => (t.back && t.back <= dayKey() ? 6 : 0) + (t.status === "today" ? 8 : 0) + (t.week === weekId() ? 7 : 0)
      + ({ fire: 5, doing: 6, wait: 1 }[laneOf(t)] || 0) + (level === "low" && t.effort === "light" ? 4 : 0);
    const pool = nowPool().sort((a, b) => score(b) - score(a) || planMin(a) - planMin(b) || byPos(a, b));
    const hardMax = { low: 0, mid: 1, high: 2 }[level];
    const chosen = [];
    let used = 0, hard = 0;
    for (const t of pool) {
      if (chosen.length >= PLAN_MOST) break;
      if (t.effort === "hard" && hard >= hardMax) continue;
      if (used + planMin(t) > minutes && chosen.length >= least) continue;
      chosen.push(t); used += planMin(t); if (t.effort === "hard") hard++;
    }
    const rest = [...chosen], out = [];
    const take = (t) => { if (t) { out.push(t); rest.splice(rest.indexOf(t), 1); } };
    take(rest.find((t) => t.effort === "light"));
    take(rest.find((t) => t.effort === "hard") || (level === "high" ? rest[0] : null));
    while (rest.length) { const prev = out[out.length - 1]; take(rest.find((t) => !prev || t.category_id !== prev.category_id) || rest[0]); }
    return out;
  }

  /** Zapíše úkoly na konec dnešního plánu; s replace nejdřív vyprázdní nehotové. */
  function putPlan(tasks, replace) {
    const d = dayKey(), base = picksToday().reduce((m, t) => Math.max(m, t.now.n + 1), 0);
    const ids = tasks.map((t) => t.id);
    commit((s) => {
      for (const x of s.tasks) {
        if (replace && x.now && x.now.d === d && x.status !== "done") delete x.now;
        const i = ids.indexOf(x.id);
        if (i >= 0) x.now = { d, n: base + i };
      }
    });
  }

  function setLevel(id) {
    const level = LEVELS.find((l) => l[0] === id), d = dayKey(), load = dayValues().load;
    commit((s) => {
      s.days = s.days || [];
      const rec = s.days.find((x) => x.date === d);
      if (rec) Object.assign(rec, { energy: level[2], set: true }); else s.days.push({ id: d, date: d, energy: level[2], load, set: true, updated_at: nowIso() });
      for (const x of s.tasks) if (x.now && x.now.d === d && x.status !== "done") delete x.now;
    });
    const plan = buildPlan(budgetMin(), PLAN_LEAST);
    if (plan.length) putPlan(plan);
    pendingFocus = "level:" + id;
    render();
  }

  function later(id) {
    const end = picksToday().reduce((m, t) => Math.max(m, t.now.n + 1), 0);
    commit((s) => { const x = s.tasks.find((y) => y.id === id); if (x) x.now = { d: dayKey(), n: end }; }, "Posunuto na konec.");
  }

  /** „Nejde to“: dnes pryč a na jeho místo jiný, kratší. */
  function cantDo(id) {
    const old = taskById(id);
    if (!old) return;
    const n = old.now.n, next = nowPool().find((t) => t.id !== id && planMin(t) <= planMin(old));
    commit((s) => {
      for (const x of s.tasks) {
        if (x.id === id) { x.skip = dayKey(); delete x.now; }
        else if (next && x.id === next.id) x.now = { d: dayKey(), n };
      }
    }, next ? "Vyměněno. Dnes už ho nenabídnu." : "Dnes už ho nenabídnu.");
  }

  /* ---------- Úklid: staré karty po jedné ---------- */
  const staleTasks = () => liveTasks().filter((t) => openTask(t) && !isDeferred(t) && !(t.now && t.now.d === dayKey()) && t.kept !== dayKey()
    && Date.now() - Date.parse(t.updated_at) >= STALE_DAYS * 86400000).sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at));
  const sweptToday = () => state.tasks.filter((t) => !t.deleted && (t.kept === dayKey() || (t.let_go && t.let_at && isToday(t.let_at)))).length;

  function sweepDecide(id, keep) {
    pendingFocus = keep ? "sweep-keep" : "sweep-drop";
    commit((s) => { const x = s.tasks.find((y) => y.id === id); if (!x) return; if (keep) x.kept = dayKey(); else letIt(x); },
      keep ? null : `Puštěno. Za ${LET_DAYS} dní se smaže.`);
  }

  /* ---------- nová věc: appka sama odhadne kategorii a náročnost ---------- */
  const stems = (v) => new Set(normTxt(v).split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 5)));
  function guessLike(text) {
    const words = stems(text);
    let best = null, top = 0;
    for (const t of liveTasks()) {
      if (!catById(t.category_id)) continue;
      let n = 0;
      for (const w of stems(t.text)) if (words.has(w)) n++;
      if (n > top) { top = n; best = t; }
    }
    return best;
  }

  function addFromHead(raw) {
    const r = readThought(raw.trim());
    if (!r.text) return;
    const cats = liveCats();
    if (!cats.length) { openCatDialog(); return; }
    const like = guessLike(r.text);
    const cat = (like && catById(like.category_id)) || catById(store.get(K.lastcat, "")) || cats[0];
    const task = { id: uuid(), category_id: cat.id, text: r.text.slice(0, 200), status: "backlog", done_at: null, pos: Date.now(), effort: like ? like.effort : "medium", lane: r.urgent ? "fire" : "wait", steps: [], updated_at: nowIso() };
    if (like && like.est) task.est = like.est;
    if (r.worry) task.worry = true;
    if (r.back) task.back = r.back;
    // vykřičník = hned další na řadě
    const open = picksToday().filter((t) => t.status !== "done");
    if (r.urgent) task.now = { d: dayKey(), n: open.length ? open[0].now.n + 0.5 : 0 };
    nowUi.draft = ""; pendingFocus = "now-add";
    commit((s) => { s.tasks.push(task); }, r.back ? `Vrátí se ${dayLabel(r.back)}.` : r.urgent ? "Zařazeno jako další na řadě." : `Zapsáno do: ${cat.name}.`);
  }

  /* ---------- vykreslení ---------- */
  const doneBtn = (t, cls) => h("button", { type: "button", class: cls, "data-k": "nowdone:" + t.id, "aria-label": `Hotovo: ${t.text}`, on: { click: (e) => act.complete(t.id, e.currentTarget) } }, cls === "ted-done" ? "Hotovo" : icon("circle"));
  const textBtn = (t) => h("button", { type: "button", class: "ted-text", "data-k": "nowopen:" + t.id, on: { click: () => openEdit(t.id) } }, t.text);
  const alt = (label, key, fn) => h("button", { type: "button", class: "ted-alt", "data-k": key, on: { click: fn } }, label);

  function heroCard(t) {
    const c = catById(t.category_id), step = t.steps.find((x) => !x.done);
    return h("article", { class: `ted-hero c-${c.color}` },
      h("span", { class: "ted-cat" }, h("span", { class: "dot" }), `${c.name} · asi ${fmtDur(planMin(t))}`),
      textBtn(t),
      step ? h("p", { class: "ted-step" }, "Začni tímhle: ", h("strong", null, step.text))
        : t.effort === "hard" ? h("p", { class: "ted-step" }, "Velké sousto? ", h("button", { type: "button", class: "ted-inline", "data-k": "nowsplit:" + t.id, on: { click: () => openEdit(t.id) } }, "Rozděl ho na kroky")) : null,
      doneBtn(t, "ted-done"),
      h("div", { class: "ted-alts" }, alt("Později", "nowlater:" + t.id, () => later(t.id)), alt("Nejde to", "nowcant:" + t.id, () => cantDo(t.id))));
  }

  function rowCard(t) {
    const c = catById(t.category_id);
    return h("li", { class: `ted-row c-${c.color}` }, doneBtn(t, "ted-check"), textBtn(t), h("span", { class: "ted-min" }, fmtDur(planMin(t))));
  }

  function renderSweep() {
    const left = SWEEP_MAX - sweptToday();
    const t = left > 0 ? staleTasks()[0] : null;
    const back = h("button", { type: "button", class: "ted-link", "data-k": "sweep-end", on: { click: () => { nowUi.sweep = false; render(); } } }, "Zpět na Teď");
    if (!t) return [h("h1", { class: "ted-title", id: "h-now" }, "Pro dnešek uklizeno."), h("p", { class: "ted-sub" }, "Další karty počkají na jindy."), h("div", { class: "ted-foot" }, back)];
    const c = catById(t.category_id), weeks = Math.floor((Date.now() - Date.parse(t.updated_at)) / 604800000);
    return [
      h("h1", { class: "ted-title", id: "h-now" }, "Ještě to chceš?"),
      h("p", { class: "ted-sub" }, `Karta ${SWEEP_MAX - left + 1} z nejvýš ${SWEEP_MAX}. Leží beze změny ${weeks} ${plural(weeks, "týden", "týdny", "týdnů")}.`),
      h("article", { class: `ted-hero c-${c.color}` }, h("span", { class: "ted-cat" }, h("span", { class: "dot" }), c.name), h("p", { class: "ted-text" }, t.text)),
      h("div", { class: "ted-actions" },
        h("button", { type: "button", class: "btn", "data-k": "sweep-drop", on: { click: () => sweepDecide(t.id, false) } }, "Pustit"),
        h("button", { type: "button", class: "btn btn-primary", "data-k": "sweep-keep", on: { click: () => sweepDecide(t.id, true) } }, "Nechat")),
      h("div", { class: "ted-foot" }, back),
    ];
  }

  function renderNow() {
    const box = $("now-body");
    if (nowUi.sweep) { box.replaceChildren(...renderSweep()); return; }
    ensureCalendars();

    const mine = picksToday();
    const open = mine.filter((t) => t.status !== "done"), done = mine.length - open.length;
    // dnešní plán ještě není: sestavit (po prvním stažení dat, ať se na dvou zařízeních neperou)
    const startedKey = "stickies:planned:" + (USER || "local");
    if (!mine.length && (!gh || synced || !navigator.onLine) && store.get(startedKey, "") !== dayKey() && !nowUi.building) {
      const plan = buildPlan(budgetMin(), PLAN_LEAST);
      if (plan.length) {
        nowUi.building = true;
        setTimeout(() => { nowUi.building = false; store.set(startedKey, dayKey()); if (!picksToday().length) putPlan(plan); }, 0);
      }
    }

    const level = levelOf()[0], v = dayValues();
    const kids = [
      h("p", { class: "ted-date" }, new Date().toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "long" })),
      h("div", { class: "ted-energy", role: "group", "aria-label": "Kolik máš dnes energie" }, h("span", null, v.set ? "Energie" : "Energie (odhad)"),
        LEVELS.map(([id, label]) => h("button", { type: "button", "aria-pressed": String(level === id), "data-k": "level:" + id, on: { click: () => setLevel(id) } }, label))),
    ];
    const title = (text, sub) => kids.push(h("h1", { class: "ted-title", id: "h-now" }, text), sub ? h("p", { class: "ted-sub" }, sub) : null);
    const more = (label) => h("div", { class: "ted-actions" }, h("button", { type: "button", class: "btn btn-primary ted-more", "data-k": "nowmore", on: { click: () => { const p = buildPlan(60, 2); if (p.length) putPlan(p); else toast("Nic dalšího tu není."); } } }, label));

    if (open.length) {
      const mins = open.reduce((n, t) => n + planMin(t), 0);
      title("Teď tohle.", (away && !done ? "Nic nemusíš dohánět. " : "") + `Hotovo ${done} z ${mine.length} · zbývá asi ${fmtDur(mins)}`);
      const bar = h("div", { class: "ted-bar", "aria-hidden": "true" }, h("span"));
      bar.firstChild.style.width = (done / mine.length) * 100 + "%";
      kids.push(bar, heroCard(open[0]));
      if (open.length > 1) kids.push(h("h2", { class: "ted-h2" }, "Potom"), h("ul", { class: "ted-queue" }, open.slice(1).map(rowCard)));
    } else if (done) {
      title("Plán je hotový.", `Dnes máš za sebou ${done} ${plural(done, "věc", "věci", "věcí")}.`);
      if (nowPool().length) kids.push(more("Jedu dál"));
    } else if (gh && !synced && navigator.onLine) title("Skládám ti den…");
    else if (nowPool().length) { title("Dnes zatím nic v plánu."); kids.push(more("Sestav mi plán")); }
    else title("Nic tu nečeká.", "Když tě něco napadne, zapiš to níž.");

    for (const r of dueRoutines().slice(0, 2)) kids.push(h("div", { class: "ted-routine" }, h("span", null, `Na řadě je rutina ${r.name}.`),
      alt("Přidat", "nowrut:" + r.id, () => addRoutine(r.id)), alt("Zítra", "nowsnz:" + r.id, () => snoozeRoutine(r.id))));

    const input = h("input", { type: "text", class: "ted-input", "data-k": "now-add", maxlength: "200", placeholder: "Něco tě napadlo? Vysyp to sem.", "aria-label": "Nová věc z hlavy", enterkeyhint: "done", value: nowUi.draft,
      on: { input: (e) => { nowUi.draft = e.target.value; } } });
    kids.push(h("form", { class: "ted-add", on: { submit: (e) => { e.preventDefault(); const val = input.value; input.value = ""; addFromHead(val); } } }, input));
    kids.push(h("div", { class: "ted-foot" },
      h("a", { class: "ted-link", href: "#/nastenka", "data-k": "nowboard" }, "Všechny úkoly"),
      h("a", { class: "ted-link", href: "#/aplikace", "data-k": "nowapps" }, "Aplikace"),
      staleTasks().length && sweptToday() < SWEEP_MAX ? h("button", { type: "button", class: "ted-link", "data-k": "nowsweep", on: { click: () => { nowUi.sweep = true; render(); } } }, "Úklid na 2 minuty") : null));
    box.replaceChildren(...kids.filter(Boolean));
  }

  /* =====================================================================
     Přihlášení (Supabase: e-mail + heslo)
     ===================================================================== */
  const Cloud = window.StickiesCloud;
  let loginMode = "in";

  const LOGIN_TXT = {
    in:    { title: "Přihlášení", submit: "Přihlásit se", alt: "Vytvořit účet", pass: "current-password" },
    up:    { title: "Nový účet", submit: "Vytvořit účet", alt: "Už mám účet", pass: "new-password" },
    reset: { title: "Nové heslo", submit: "Poslat odkaz e-mailem", alt: "Zpět na přihlášení", pass: "current-password" },
    newpw: { title: "Nastav nové heslo", submit: "Uložit heslo", alt: "", pass: "new-password" },
  };

  function setLoginMode(m) {
    loginMode = m;
    const t = LOGIN_TXT[m];
    $("login-title").textContent = t.title;
    $("login-submit").textContent = t.submit;
    $("login-mode-up").textContent = t.alt;
    $("login-mode-up").hidden = !t.alt;
    $("login-forgot").hidden = m !== "in";
    $("login-pass-wrap").hidden = m === "reset";
    $("login-email-wrap").hidden = m === "newpw";
    $("login-pass").autocomplete = t.pass;
    $("login-error").textContent = "";
    $("login-info").textContent = "";
  }

  function showLogin(msg) {
    $("app").hidden = true;
    $("login").hidden = false;
    if (loginMode === "newpw") setLoginMode("in");
    $("login-error").textContent = msg || "";
    $("login-info").textContent = "";
    (($("login-email").value ? $("login-pass") : $("login-email"))).focus();
  }

  function loginMsg(e) {
    const m = String((e && e.message) || "");
    if (/invalid login/i.test(m)) return "Špatný e-mail nebo heslo.";
    if (/not confirmed/i.test(m)) return "E-mail ještě není potvrzený. Otevři odkaz v potvrzovacím e-mailu.";
    if (/already registered|already been registered/i.test(m)) return "Na tenhle e-mail už účet existuje. Přihlas se.";
    if (/Database error|pozvání/i.test(m)) return "Pro tenhle e-mail není pozvánka. Napiš správci, ať ho přidá.";
    if (/rate limit|too many|security purposes/i.test(m)) return "Moc pokusů za sebou. Zkus to za chvíli.";
    if (/at least|weak|short/i.test(m)) return "Heslo musí mít aspoň 8 znaků.";
    if (e && e.status === 0) return "Server není dostupný. Zkontroluj připojení.";
    return m || "Přihlášení se nepovedlo. Zkus to prosím znovu.";
  }

  /** Starší verze (GitHub) držela místní kopii dat pod jménem. Převezmeme ji, ať se neztratí změny z offline zařízení. */
  function adoptLegacy(uid) {
    const old = store.get(K.session, null);
    const name = old && old.user;
    const target = `stickies:v3:u:${uid}:`;
    if (name && store.get(target + "data", null) == null) {
      const src = `stickies:v3:u:${name}:`;
      const d = store.get(src + "data", null);
      if (d) {
        store.set(target + "data", d);
        store.set(target + "seeded", true);
        const lc = store.get(src + "lastcat", null);
        if (lc != null) store.set(target + "lastcat", lc);
        store.set(target + "meta", { sha: null, dirty: true });
      }
    }
    if (old) store.del(K.session);   // starý GitHub token na tomhle zařízení už není potřeba
  }

  function enter() {
    const s = Cloud.session();
    adoptLegacy(s.user.id);
    start(s.user.id, s.user.email);
  }

  $("login-mode-up").addEventListener("click", () => setLoginMode(loginMode === "in" ? "up" : "in"));
  $("login-forgot").addEventListener("click", () => setLoginMode("reset"));

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("login-error"), info = $("login-info"), btn = $("login-submit");
    err.textContent = ""; info.textContent = "";
    const email = $("login-email").value.trim().toLowerCase();
    const pass = $("login-pass").value;
    if (loginMode !== "newpw" && !/^\S+@\S+\.\S+$/.test(email)) { err.textContent = "Napiš svůj e-mail."; $("login-email").focus(); return; }
    if (loginMode !== "reset" && !pass) { err.textContent = "Napiš heslo."; $("login-pass").focus(); return; }
    if ((loginMode === "up" || loginMode === "newpw") && pass.length < 8) { err.textContent = "Heslo musí mít aspoň 8 znaků."; $("login-pass").focus(); return; }
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = "Chvilku…";
    try {
      if (loginMode === "in") { await Cloud.signIn(email, pass); $("login-pass").value = ""; enter(); }
      else if (loginMode === "up") {
        const r = await Cloud.signUp(email, pass);
        $("login-pass").value = "";
        if (r.session) enter();
        else { setLoginMode("in"); info.textContent = "Poslali jsme ti potvrzovací e-mail. Otevři odkaz v něm a potom se přihlas."; }
      } else if (loginMode === "reset") {
        await Cloud.resetPassword(email);
        setLoginMode("in");
        info.textContent = "Pokud k tomu e-mailu existuje účet, přišel na něj odkaz pro nastavení hesla.";
      } else if (loginMode === "newpw") {
        await Cloud.setPassword(pass);
        $("login-pass").value = "";
        setLoginMode("in");
        enter();
      }
    } catch (ex) {
      err.textContent = loginMsg(ex);
    } finally {
      btn.disabled = false; btn.textContent = LOGIN_TXT[loginMode].submit;
    }
  });

  async function logout() {
    if (gh && meta.dirty) await sync();
    if (meta.dirty && !confirm("Některé změny se ještě neuložily do cloudu a po odhlášení se ztratí. Odhlásit se přesto?")) return;
    ["data", "meta", "seeded", "lastcat"].forEach((k) => store.del(`stickies:v3:u:${USER}:${k}`));
    store.del(K.session);
    await Cloud.signOut();
    location.reload();
  }
  $("side-logout").addEventListener("click", logout);
  $("st-logout").addEventListener("click", logout);

  /* =====================================================================
     Start
     ===================================================================== */
  let bound = false;

  function start(user, label) {
    setNamespace(user);
    loadLocal();
    if (user) gh = { label };
    $("login").hidden = true;
    $("app").hidden = false;
    $("side-logout").hidden = !user;
    $("side-logout-t").textContent = user ? `Odhlásit se (${label})` : "Odhlásit se";
    buildSeg($("add-effort"), "add-effort", "medium");
    buildPresets();
    if (needsSeed()) {
      state = { categories: [], tasks: [], routines: [], days: [], studies: [], career: [], mind: [] };
      seedDefaults();
    }
    if (reconcileStudyLinks()) { version++; meta.dirty = true; persist(); }
    ROUTE = parseRoute();
    if (ROUTE.fix) { ROUTE = { name: "nastenka" }; history.replaceState(null, "", "#/nastenka"); }
    setComposerDefaults();
    setSync(gh ? (navigator.onLine ? (meta.dirty ? "pending" : "ok") : "offline") : "local");
    render();
    purgeLetGo();
    if (gh) sync();

    if (bound) return;
    bound = true;
    window.addEventListener("hashchange", () => applyRoute(false));
    window.addEventListener("online", () => { refresh(); });
    window.addEventListener("offline", () => { if (gh) setSync("offline"); });
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); render(); tick(); } });
    setInterval(() => { if (gh && !document.hidden && !meta.dirty) sync(); }, POLL_MS);
    let lastDay = dayKey();
    setInterval(() => { if (dayKey() !== lastDay) { lastDay = dayKey(); render(); purgeLetGo(); } }, 60000);

    const vv = window.visualViewport;
    if (vv) {
      const upd = () => document.documentElement.style.setProperty("--kb", Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + "px");
      vv.addEventListener("resize", upd);
      vv.addEventListener("scroll", upd);
    }

    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("sw.js").catch(() => { /* bez offline režimu to jde taky */ });
    }
  }

  function boot() {
    applyPrefs();
    buildPrefs();
    if (!Cloud) { start(null, null); return; }
    const link = Cloud.consumeHash();
    if (link && link.type === "recovery") { showLogin(); setLoginMode("newpw"); return; }
    if (link && link.error) { showLogin(link.error); return; }
    const sess = Cloud.session();
    if (sess && sess.user) { adoptLegacy(sess.user.id); start(sess.user.id, sess.user.email); }
    else showLogin();
  }

  boot();
})();
