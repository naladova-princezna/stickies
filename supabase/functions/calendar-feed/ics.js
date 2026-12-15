// Čtení kalendářů ve formátu iCalendar (.ics) včetně opakovaných událostí.
// Čistý JavaScript bez závislostí: běží v Deno (Supabase Edge Function) i v Node (testy).

const DAY = 86400000;
const MAX_EVENTS = 600;
const MAX_LOOP_DAYS = 40000;

/* ---------- odkazy ---------- */

const ALLOWED_HOSTS = [
  /^calendar\.google\.com$/,
  /^[a-z0-9-]+\.icloud\.com$/,
  /^outlook\.(live|office365|office)\.com$/,
];

/** webcal:// → https://, jen známí poskytovatelé kalendářů, žádné porty ani přihlašovací údaje v adrese. */
export function normalizeFeedUrl(raw) {
  let s = String(raw || "").trim();
  if (!s || s.length > 800) return { ok: false };
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:/i, "https:");
  let u;
  try { u = new URL(s); } catch { return { ok: false }; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return { ok: false };
  if (!ALLOWED_HOSTS.some((r) => r.test(u.hostname.toLowerCase()))) return { ok: false };
  return { ok: true, url: u.toString() };
}

/* ---------- řádky ---------- */

export function unfold(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}
const unescapeText = (v) => String(v).replace(/\\[nN]/g, "\n").replace(/\\,/g, ",").replace(/\;/g, ";").replace(/\\\\/g, "\\");

function splitOutsideQuotes(s, ch) {
  const out = [];
  let cur = "", q = false;
  for (const c of s) {
    if (c === '"') q = !q;
    if (c === ch && !q) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}

export function parseLine(line) {
  let q = false, at = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ":" && !q) { at = i; break; }
  }
  if (at < 0) return null;
  const head = splitOutsideQuotes(line.slice(0, at), ";");
  const params = {};
  for (const p of head.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: head[0].toUpperCase(), params, value: line.slice(at + 1) };
}

/* ---------- časová pásma ---------- */

const WIN_ZONES = {
  "W. Europe Standard Time": "Europe/Berlin", "Central Europe Standard Time": "Europe/Budapest", "Central European Standard Time": "Europe/Warsaw",
  "Romance Standard Time": "Europe/Paris", "GMT Standard Time": "Europe/London", "E. Europe Standard Time": "Europe/Bucharest",
  "FLE Standard Time": "Europe/Kiev", "UTC": "UTC", "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver", "Pacific Standard Time": "America/Los_Angeles",
};
const zoneOk = new Map();
function validZone(tz) {
  if (!zoneOk.has(tz)) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); zoneOk.set(tz, true); } catch { zoneOk.set(tz, false); } }
  return zoneOk.get(tz);
}
function normZone(tz, fallback) {
  if (!tz) return fallback;
  let z = String(tz).trim();
  if (WIN_ZONES[z]) z = WIN_ZONES[z];
  if (z.includes("/") && z.split("/").length > 2) z = z.split("/").slice(-2).join("/");
  return validZone(z) ? z : fallback;
}
const fmts = new Map();
function offsetAt(ms, tz) {
  if (tz === "UTC") return 0;
  let f = fmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }); fmts.set(tz, f); }
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
/** Místní čas v pásmu → epoch ms. */
export function wallToMs(y, m, d, hh, mm, ss, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm, ss);
  if (tz === "UTC") return guess;
  let ms = guess - offsetAt(guess, tz);
  ms = guess - offsetAt(ms, tz);
  return ms;
}

/* ---------- dny ---------- */

const toDay = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY);
const fromDay = (n) => { const x = new Date(n * DAY); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
const dowOf = (n) => (((n + 4) % 7) + 7) % 7;               // 0 = neděle
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const dayStr = (n) => { const x = fromDay(n); return `${x.y}-${String(x.m).padStart(2, "0")}-${String(x.d).padStart(2, "0")}`; };

/* ---------- hodnoty ---------- */

/** DTSTART/DTEND/EXDATE/UNTIL → { allDay, y, m, d, hh, mm, ss, utc, tz } */
function parseTime(value, params, defTz) {
  const v = String(value).trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return { allDay: true, y: +m[1], m: +m[2], d: +m[3], hh: 0, mm: 0, ss: 0, utc: false, tz: defTz };
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(v);
  if (!m) return null;
  const utc = Boolean(m[7]);
  return { allDay: false, y: +m[1], m: +m[2], d: +m[3], hh: +m[4], mm: +m[5], ss: +(m[6] || 0), utc, tz: utc ? "UTC" : normZone(params.TZID, defTz) };
}
const timeMs = (t) => wallToMs(t.y, t.m, t.d, t.hh, t.mm, t.ss, t.tz);
const timeDay = (t) => toDay(t.y, t.m, t.d);

function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(v).trim());
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + (+m[4] || 0) * 3600000 + (+m[5] || 0) * 60000 + (+m[6] || 0) * 1000);
}

const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function parseRrule(value, defTz) {
  const r = { freq: "", interval: 1, count: 0, until: null, byday: [], bymonthday: [], bymonth: [] };
  for (const part of String(value).split(";")) {
    const [k, v] = part.split("=");
    if (!k || v === undefined) continue;
    const K = k.toUpperCase();
    if (K === "FREQ") r.freq = v.toUpperCase();
    else if (K === "INTERVAL") r.interval = Math.max(1, parseInt(v, 10) || 1);
    else if (K === "COUNT") r.count = Math.max(0, parseInt(v, 10) || 0);
    else if (K === "UNTIL") r.until = parseTime(v, {}, defTz);
    else if (K === "BYDAY") for (const x of v.split(",")) { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(x.trim()); if (m) r.byday.push({ n: m[1] ? parseInt(m[1], 10) : 0, d: WD[m[2].toUpperCase()] }); }
    else if (K === "BYMONTHDAY") r.bymonthday = v.split(",").map((x) => parseInt(x, 10)).filter((x) => x);
    else if (K === "BYMONTH") r.bymonth = v.split(",").map((x) => parseInt(x, 10)).filter((x) => x >= 1 && x <= 12);
  }
  return ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.freq) ? r : null;
}

/* ---------- opakování ---------- */

function nthOk(n, y, m, d) {
  if (!n) return true;
  if (n > 0) return Math.floor((d - 1) / 7) + 1 === n;
  return Math.floor((dim(y, m) - d) / 7) + 1 === -n;
}
function dayMatchesMonthRule(rule, y, m, d, dow, sd) {
  if (rule.bymonthday.length) return rule.bymonthday.some((x) => (x > 0 ? x === d : dim(y, m) + x + 1 === d));
  if (rule.byday.length) return rule.byday.some((b) => b.d === dow && nthOk(b.n, y, m, d));
  return d === sd;
}
function matches(rule, n, startDay, sy, sm, sd) {
  const { y, m, d } = fromDay(n), dow = dowOf(n);
  switch (rule.freq) {
    case "DAILY":
      if ((n - startDay) % rule.interval) return false;
      if (rule.byday.length && !rule.byday.some((b) => b.d === dow)) return false;
      if (rule.bymonthday.length && !rule.bymonthday.includes(d)) return false;
      return true;
    case "WEEKLY": {
      const wk = (x) => Math.floor((x - ((dowOf(x) + 6) % 7)) / 7);
      if ((wk(n) - wk(startDay)) % rule.interval) return false;
      const days = rule.byday.length ? rule.byday.map((b) => b.d) : [dowOf(startDay)];
      return days.includes(dow);
    }
    case "MONTHLY":
      if (((y - sy) * 12 + (m - sm)) % rule.interval) return false;
      return dayMatchesMonthRule(rule, y, m, d, dow, sd);
    case "YEARLY":
      if ((y - sy) % rule.interval) return false;
      if (!(rule.bymonth.length ? rule.bymonth : [sm]).includes(m)) return false;
      return dayMatchesMonthRule(rule, y, m, d, dow, sd);
    default: return false;
  }
}

/* ---------- události ---------- */

function readEvents(lines, defTz) {
  const events = [];
  let cur = null, name = "";
  for (const line of lines) {
    if (!line) continue;
    if (line === "BEGIN:VEVENT") { cur = { exdates: [], rrule: null, status: "" }; continue; }
    if (line === "END:VEVENT") { if (cur && cur.start) events.push(cur); cur = null; continue; }
    const p = parseLine(line);
    if (!p) continue;
    if (!cur) { if (p.name === "X-WR-CALNAME" && !name) name = unescapeText(p.value); continue; }
    if (p.name === "UID") cur.uid = p.value;
    else if (p.name === "SUMMARY") cur.title = unescapeText(p.value);
    else if (p.name === "LOCATION") cur.location = unescapeText(p.value);
    else if (p.name === "STATUS") cur.status = p.value.toUpperCase();
    else if (p.name === "DTSTART") cur.start = parseTime(p.value, p.params, defTz);
    else if (p.name === "DTEND") cur.end = parseTime(p.value, p.params, defTz);
    else if (p.name === "DURATION") cur.dur = parseDuration(p.value);
    else if (p.name === "RRULE") cur.rrule = parseRrule(p.value, defTz);
    else if (p.name === "RECURRENCE-ID") cur.recId = parseTime(p.value, p.params, defTz);
    else if (p.name === "EXDATE") for (const v of p.value.split(",")) { const t = parseTime(v, p.params, defTz); if (t) cur.exdates.push(t); }
  }
  return { events, name };
}

/** Klíč výskytu: čas v ms u událostí s hodinou, číslo dne u celodenních. */
const occKey = (t, allDay) => (allDay ? timeDay(t) : timeMs(t));

export function parseCalendar(text, { from, to, tz = "Europe/Prague" }) {
  const defTz = validZone(tz) ? tz : "Europe/Prague";
  const [fy, fm, fd] = from.split("-").map(Number), [ty, tm, td] = to.split("-").map(Number);
  const fromDayN = toDay(fy, fm, fd), toDayN = toDay(ty, tm, td);
  const fromMs = wallToMs(fy, fm, fd, 0, 0, 0, defTz), toMs = wallToMs(ty, tm, td, 0, 0, 0, defTz);
  const { events, name } = readEvents(unfold(text), defTz);

  const overrides = new Map();             // uid → množina klíčů původních výskytů
  for (const e of events) if (e.recId && e.uid) { if (!overrides.has(e.uid)) overrides.set(e.uid, new Set()); overrides.get(e.uid).add(occKey(e.recId, e.start.allDay)); }

  const out = [];
  const push = (e, startT, durMs, durDays) => {
    if (e.status === "CANCELLED") return;
    if (startT.allDay) {
      const s = timeDay(startT), end = s + Math.max(1, durDays);
      if (s < toDayN && end > fromDayN) out.push({ id: `${e.uid || e.title}:${s}`, t: e.title || "(bez názvu)", l: e.location || "", ad: true, d: dayStr(s), d2: dayStr(end), _k: s * DAY });
    } else {
      const s = timeMs(startT), en = s + Math.max(0, durMs);
      if (s < toMs && (en > fromMs || (en === s && s >= fromMs))) out.push({ id: `${e.uid || e.title}:${s}`, t: e.title || "(bez názvu)", l: e.location || "", ad: false, s, e: en, _k: s });
    }
  };

  for (const e of events) {
    const st = e.start, allDay = st.allDay;
    let durMs = 0, durDays = 1;
    if (e.end) { if (allDay) durDays = Math.max(1, timeDay(e.end) - timeDay(st)); else durMs = Math.max(0, timeMs(e.end) - timeMs(st)); }
    else if (e.dur != null) { if (allDay) durDays = Math.max(1, Math.round(e.dur / DAY)); else durMs = Math.max(0, e.dur); }

    if (!e.rrule || e.recId) { push(e, st, durMs, durDays); continue; }

    const rule = e.rrule, startDay = timeDay(st), skip = new Set(e.exdates.map((x) => occKey(x, allDay)));
    const over = (e.uid && overrides.get(e.uid)) || new Set();
    const untilDay = rule.until ? timeDay(rule.until) : Infinity;
    const untilMs = rule.until && !rule.until.allDay ? timeMs(rule.until) : Infinity;
    const lastDay = Math.min(untilDay, toDayN + 1);
    let count = 0;
    for (let n = startDay, guard = 0; n <= lastDay && guard < MAX_LOOP_DAYS; n++, guard++) {
      if (!matches(rule, n, startDay, st.y, st.m, st.d)) continue;
      const { y, m, d } = fromDay(n);
      const occ = { ...st, y, m, d };
      const k = allDay ? n : timeMs(occ);
      if (k > untilMs) break;
      if (rule.count && ++count > rule.count) break;
      if (skip.has(k) || over.has(k)) continue;
      push(e, occ, durMs, durDays);
    }
  }

  out.sort((a, b) => a._k - b._k);
  const truncated = out.length > MAX_EVENTS;
  return { name, events: out.slice(0, MAX_EVENTS).map(({ _k, ...rest }) => rest), truncated };
}
