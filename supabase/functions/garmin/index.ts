// Supabase Edge Function: garmin
// Čte Body Battery, spánek a cyklus z Garmin Connect Personal API. Klíč zůstává na serveru (tabulka garmin_link).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

const GARMIN = "https://personal.connectapi.garmin.com";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CACHE_MS = 10 * 60 * 1000;

// Podpis tokenu ověřuje brána (verify_jwt), tady jen čteme, komu patří.
function userId(req: Request): string | null {
  try {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const p = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return p.role === "authenticated" && /^[0-9a-f-]{36}$/.test(p.sub) ? p.sub : null;
  } catch { return null; }
}

async function db(path: string, init: RequestInit = {}) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/" + path, {
    ...init, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error("db");
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function exchange(apiKey: string) {
  const res = await fetch(GARMIN + "/personalapitoken-service/personal-api/personal-api-key/token", {
    method: "POST", headers: { Accept: "*/*", Authorization: "ApiKey " + apiKey }, signal: AbortSignal.timeout(10000),
  });
  if (res.status === 401 || res.status === 403) throw new Error("bad-key");
  if (!res.ok) throw new Error("garmin-" + res.status);
  const token = (await res.text()).trim();
  const exp = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp;
  return { token, token_exp: Number(exp) };
}

async function get(path: string, token: string): Promise<unknown> {
  const res = await fetch(GARMIN + path, { headers: { Accept: "application/json", Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
  if (res.status === 401 || res.status === 403) throw new Error("bad-key");
  if (!res.ok) throw new Error("garmin-" + res.status);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// deno-lint-ignore no-explicit-any
type Any = any;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rows = (x: Any): Any[] => (Array.isArray(x) ? x : Array.isArray(x?.data) ? x.data : x ? [x] : []);
const HOURS = [7, 10, 12, 14, 17, 20];
const prague = (t: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(t).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
};
/** Aktuální Body Battery a čas, do kterého sahají data z hodinek. */
export function reading(summaries: Any, date: string) {
  const day = rows(summaries).find((r) => (r?.calendarDate || r?.values?.calendarDate) === date);
  const s = day?.values || day;
  const v = num(s?.bodyBattery?.latestValue) ?? num(s?.bodyBatteryMostRecentValue);
  const end = String(s?.wellnessChronology?.endTimestampGmt || "");
  const asOf = end ? Date.parse(/Z|[+]\d\d:?\d\d$/.test(end) ? end : end + "Z") : NaN;
  return v == null ? null : { v, asOf: Number.isFinite(asOf) ? asOf : null };
}

/** Pravidelné měření pro všechny připojené hodinky. Spouští ho cron v databázi. */
async function tick(now = new Date()) {
  const { date, hour } = prague(now);
  if (!HOURS.includes(hour)) return 0;
  let done = 0;
  for (const row of await db("garmin_link?select=*")) {
    try {
      const where = "garmin_link?user_id=eq." + row.user_id;
      let { token, token_exp } = row;
      if (!token || token_exp - Date.now() / 1000 < 600) ({ token, token_exp } = await exchange(row.api_key));
      const r = reading(await get(`/usersummary-service/v2/dailysummaries?startDate=${date}&endDate=${date}`, token), date);
      const pts = { ...(row.readings?.date === date ? row.readings.pts : {}) };
      // data starší než 2 hodiny nejsou měření v tuhle hodinu
      if (r && (r.asOf == null || now.getTime() - r.asOf < 2 * 3600000)) { pts[hour] = r.v; done++; }
      await db(where, { method: "PATCH", body: JSON.stringify({ token, token_exp, readings: { date, pts } }) });
    } catch (e) { console.error("tick", (e as Error).message); }
  }
  return done;
}

/** Začátek cyklu v odpovědi Garminu: objekt se startDate, který vypadá jako cyklus (ne predikce). */
export function cycleStart(x: Any, depth = 0): string | null {
  if (!x || typeof x !== "object" || depth > 4) return null;
  if (!Array.isArray(x) && DATE_RE.test(x.startDate || "") && x.predictedCycle !== true && ["periodLength", "dayInCycle", "cycleType", "currentPhase", "predictedCycleLength"].some((k) => k in x)) return x.startDate;
  for (const v of Object.values(x)) { const s = cycleStart(v, depth + 1); if (s) return s; }
  return null;
}

/** Ranní Body Battery po dnech za delší období. */
export function readHistory(summaries: Any, battery: Any) {
  const out = new Map<string, number>();
  const dates = new Set<string>([...rows(summaries).map((r) => r?.calendarDate || r?.values?.calendarDate), ...rows(battery).map((r) => r?.date)].filter((d) => DATE_RE.test(d || "")));
  for (const d of dates) {
    const sum = rows(summaries).filter((r) => (r?.calendarDate || r?.values?.calendarDate) === d);
    const bb = rows(battery).filter((r) => r?.date === d);
    const { wake } = read(sum.length ? sum : null, bb.length ? bb : null, null, d);
    if (wake != null && wake > 0) out.set(d, Math.round(wake));
  }
  return [...out].map(([date, wake]) => ({ date, wake }));
}

/** Body Battery během dne: { datum: [[hodina místního času, úroveň], …] }. */
export function readCurve(battery: Any) {
  const out: Record<string, number[][]> = {};
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (const r of rows(battery)) {
    if (!DATE_RE.test(r?.date || "")) continue;
    const list = r.bodyBatteryValueDescriptorDTOList || r.bodyBatteryValueDescriptorsDTOList || [];
    const index = (re: RegExp) => list.find((d: Any) => re.test(d?.bodyBatteryValueDescriptorKey || ""))?.bodyBatteryValueDescriptorIndex;
    const ti = index(/timestamp/i) ?? 0, li = index(/level/i) ?? 1;
    const pts: number[][] = [];
    for (const p of r.bodyBatteryValuesArray || []) {
      const t = num(p?.[ti]), v = num(p?.[li]);
      if (t == null || t < 1e12 || v == null || v < 0 || v > 100) continue;
      const [h, m] = clock.format(new Date(t)).split(":").map(Number);
      pts.push([Math.round((h + m / 60) * 10) / 10, v]);
    }
    if (pts.length) out[r.date] = pts.sort((a, b) => a[0] - b[0]);
  }
  return out;
}

/** Jen názvy polí, žádné hodnoty: pomůže doladit čtení, kdyby Garmin vracel jiný tvar. */
const shape = (x: Any, depth = 0): Any => Array.isArray(x) ? (x.length ? [shape(x[0], depth + 1)] : []) : x && typeof x === "object" && depth < 4
  ? Object.fromEntries(Object.keys(x).map((k) => [k, shape(x[k], depth + 1)])) : typeof x;

// deno-lint-ignore no-explicit-any
export function read(summaries: Any, battery: Any, sleep: Any, date: string) {
  const day = rows(summaries).find((r) => (r?.calendarDate || r?.values?.calendarDate) === date) || rows(summaries)[0] || {};
  const s = day.values || day;
  const bb = rows(battery).find((r) => r?.date === date) || rows(battery)[0] || {};
  const at = (bb.bodyBatteryValueDescriptorDTOList || bb.bodyBatteryValueDescriptorsDTOList || [])
    .find((d: Any) => /level/i.test(d?.bodyBatteryValueDescriptorKey || ""))?.bodyBatteryValueDescriptorIndex;
  const levels = (bb.bodyBatteryValuesArray || [])
    .map((p: Any[]) => num(p?.[at ?? p.length - 1])).filter((v: number | null) => v !== null && v >= 0 && v <= 100) as number[];
  const dto = sleep?.dailySleepDTO || sleep || {};
  const sec = num(dto.sleepTimeSeconds);
  return {
    date,
    wake: num(s.bodyBatteryAtWakeTime) ?? num(s.bodyBatteryHighestValue) ?? num(s.bodyBattery?.maxValue) ?? (levels.length ? Math.max(...levels) : null),
    now: num(s.bodyBatteryMostRecentValue) ?? num(s.bodyBattery?.latestValue) ?? (levels.length ? levels[levels.length - 1] : null),
    sleepMin: sec ? Math.round(sec / 60) : null,
    score: num(dto.sleepScores?.overall?.value),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: { action?: string; key?: string; date?: string; from?: string; force?: boolean; secret?: string };
  try { body = await req.json(); } catch { return json({ error: "bad-json" }, 400); }
  if (body.action === "tick") {
    try {
      const want = (await db("garmin_cron?select=secret"))[0]?.secret;
      if (!want || body.secret !== want) return json({ error: "auth" }, 401);
      return json({ done: await tick() });
    } catch { return json({ error: "failed" }, 500); }
  }
  const uid = userId(req);
  if (!uid) return json({ error: "auth" }, 401);

  try {
    const where = "garmin_link?user_id=eq." + uid;
    if (body.action === "disconnect") { await db(where, { method: "DELETE" }); return json({ connected: false }); }
    if (body.action === "connect") {
      const api_key = String(body.key || "").trim();
      if (api_key.length < 10 || api_key.length > 4000 || /\s/.test(api_key)) return json({ error: "bad-key" }, 400);
      const tok = await exchange(api_key);
      await db("garmin_link?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ user_id: uid, api_key, ...tok, last: null, synced_at: null }) });
      return json({ connected: true });
    }
    const row = (await db(where + "&select=*"))[0];
    if (!row) return json({ connected: false });
    if (body.action === "history") {
      const from = body.from || "", to = body.date || "";
      const span = (Date.parse(to) - Date.parse(from)) / 86400000;
      if (!DATE_RE.test(from) || !DATE_RE.test(to) || !(span >= 0 && span <= 30)) return json({ error: "bad-range" }, 400);
      let { token, token_exp } = row;
      if (!token || token_exp - Date.now() / 1000 < 600) {
        ({ token, token_exp } = await exchange(row.api_key));
        await db(where, { method: "PATCH", body: JSON.stringify({ token, token_exp }) });
      }
      const q = `startDate=${from}&endDate=${to}`;
      const got = await Promise.allSettled([
        get("/usersummary-service/v2/dailysummaries?" + q, token),
        get("/wellness-service/wellness/bodyBattery/reports/daily?" + q, token),
      ]);
      const fail = got.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      if (got.every((r) => r.status === "rejected")) throw fail!.reason;
      const [sum, bb] = got.map((r) => (r.status === "fulfilled" ? r.value : null));
      const days = readHistory(sum, bb);
      return json({ connected: true, days });
    }
    if (body.action === "curve") {
      const from = body.from || "", to = body.date || "";
      const span = (Date.parse(to) - Date.parse(from)) / 86400000;
      if (!DATE_RE.test(from) || !DATE_RE.test(to) || !(span >= 0 && span <= 30)) return json({ error: "bad-range" }, 400);
      let { token, token_exp } = row;
      if (!token || token_exp - Date.now() / 1000 < 600) {
        ({ token, token_exp } = await exchange(row.api_key));
        await db(where, { method: "PATCH", body: JSON.stringify({ token, token_exp }) });
      }
      return json({ connected: true, curve: readCurve(await get(`/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`, token)) });
    }
    if (body.action === "cycles") {
      let day = body.date || "";
      if (!DATE_RE.test(day)) return json({ error: "bad-date" }, 400);
      const today = day;
      let { token, token_exp } = row;
      if (!token || token_exp - Date.now() / 1000 < 600) {
        ({ token, token_exp } = await exchange(row.api_key));
        await db(where, { method: "PATCH", body: JSON.stringify({ token, token_exp }) });
      }
      // od dneška zpátky, cyklus po cyklu
      const starts: string[] = [];
      let misses = 0;
      for (let i = 0; i < 36 && misses < 3; i++) {
        let res: unknown = null;
        try { res = await get("/periodichealth-service/menstrualcycle/summary/" + day, token); }
        catch (e) { if ((e as Error).message === "bad-key" && !i) break; }
        const start = cycleStart(res);
        if (!i && !start) await db(where, { method: "PATCH", body: JSON.stringify({ debug: { cycle: shape(res) } }) });
        const ok = start && start <= today && !starts.includes(start);
        if (ok) { starts.push(start); misses = 0; } else misses++;
        const back = new Date((ok ? start : day) + "T12:00:00Z");
        back.setUTCDate(back.getUTCDate() - (ok ? 1 : 30));
        day = back.toISOString().slice(0, 10);
      }
      return json({ connected: true, starts });
    }
    const date = body.date || "";
    if (!DATE_RE.test(date)) return json({ error: "bad-date" }, 400);
    if (!body.force && row.last?.date === date && row.last?.wake != null && Date.now() - Date.parse(row.synced_at) < CACHE_MS) return json({ connected: true, ...row.last, pts: row.readings?.date === date ? row.readings.pts : {} });

    let { token, token_exp } = row;
    if (!token || token_exp - Date.now() / 1000 < 600) ({ token, token_exp } = await exchange(row.api_key));
    const q = `startDate=${date}&endDate=${date}`;
    const safe = (p: Promise<unknown>) => p.catch((e) => { if (e.message === "bad-key") throw e; return null; });
    const [sum, bb, sleep] = await Promise.all([
      safe(get("/usersummary-service/v2/dailysummaries?" + q, token)),
      safe(get("/wellness-service/wellness/bodyBattery/reports/daily?" + q, token)),
      safe(get("/sleep-service/sleep/dailySleep?date=" + date, token)),
    ]);
    if (!sum && !bb && !sleep) return json({ error: "garmin-empty" }, 502);
    const out = read(sum, bb, sleep, date) as Record<string, unknown>;
    out.curve = readCurve(bb)[date] || [];
    if (out.wake == null) out.shape = { sum: shape(sum), bb: shape(bb), sleep: shape(sleep) };
    await db(where, { method: "PATCH", body: JSON.stringify({ token, token_exp, last: out, synced_at: new Date().toISOString() }) });
    return json({ connected: true, ...out, pts: row.readings?.date === date ? row.readings.pts : {} });
  } catch (e) {
    const m = String((e as Error).message || e);
    return json({ error: m === "bad-key" || m.startsWith("garmin-") ? m : "failed" }, m === "bad-key" ? 400 : 502);
  }
});
