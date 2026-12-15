// Supabase Edge Function: calendar-feed
// Stáhne kalendář (iCal odkaz z Googlu, iCloudu, Outlooku), rozbalí opakování a vrátí události pro zvolené období.
// Přístup jen pro přihlášené uživatele (verify_jwt) a jen na známé kalendářové servery.
import { normalizeFeedUrl, parseCalendar } from "./ics.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

const MAX_BYTES = 6 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isAuthenticated(req: Request): boolean {
  try {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const payload = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.role === "authenticated";
  } catch { return false; }
}

async function fetchFeed(startUrl: string): Promise<string> {
  let url = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "text/calendar, text/plain, */*", "User-Agent": "Stickies-calendar/1.0" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("redirect");
      const next = normalizeFeedUrl(new URL(loc, url).toString());
      if (!next.ok) throw new Error("redirect-host");
      url = next.url!;
      continue;
    }
    if (!res.ok) throw new Error("http-" + res.status);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) throw new Error("too-big");
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) { await reader.cancel(); throw new Error("too-big"); }
      chunks.push(value);
    }
    const all = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    return new TextDecoder("utf-8").decode(all);
  }
  throw new Error("too-many-redirects");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!isAuthenticated(req)) return json({ error: "auth" }, 401);

  let body: { url?: string; from?: string; to?: string; tz?: string };
  try { body = await req.json(); } catch { return json({ error: "bad-json" }, 400); }

  const feed = normalizeFeedUrl(body.url || "");
  if (!feed.ok) return json({ error: "bad-url" }, 400);
  if (!DATE_RE.test(body.from || "") || !DATE_RE.test(body.to || "")) return json({ error: "bad-range" }, 400);
  const span = (Date.parse(body.to!) - Date.parse(body.from!)) / 86400000;
  if (!(span > 0 && span <= 62)) return json({ error: "bad-range" }, 400);

  try {
    const text = await fetchFeed(feed.url!);
    if (!/BEGIN:VCALENDAR/i.test(text)) return json({ error: "not-ics" }, 422);
    const out = parseCalendar(text, { from: body.from!, to: body.to!, tz: body.tz || "Europe/Prague" });
    return json(out);
  } catch (e) {
    const m = String((e as Error).message || e);
    if (m === "too-big") return json({ error: "too-big" }, 413);
    if (m.startsWith("http-")) return json({ error: m }, 502);
    return json({ error: "fetch-failed" }, 502);
  }
});
