// returns.93.fyi Worker. Every /api request must carry a valid Cloudflare Access
// token for an allowed email, on top of the Access app in front of the hostname.
const STATUSES = new Set(["keep", "return", "returned", ""]);
let certCache = { at: 0, keys: null, domain: "" };

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });

function b64urlBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function accessKeys(domain) {
  if (certCache.keys && certCache.domain === domain && Date.now() - certCache.at < 3600e3) return certCache.keys;
  const r = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error("certs");
  const { keys } = await r.json();
  certCache = { at: Date.now(), keys, domain };
  return keys;
}

async function allowedEmail(req, env) {
  const domain = (env.ACCESS_TEAM_DOMAIN || "").trim();
  const allowed = (env.ALLOWED_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!domain || !allowed.length) return null;
  let token = req.headers.get("cf-access-jwt-assertion");
  if (!token) {
    const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
    token = m && m[1];
  }
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
    if (header.alg !== "RS256") return null;
    const jwk = (await accessKeys(domain)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
    if (!ok) return null;
    const now = Date.now() / 1000;
    if (payload.iss !== `https://${domain}` || !(payload.exp > now)) return null;
    const email = String(payload.email || "").toLowerCase();
    return allowed.includes(email) ? email : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (!(await allowedEmail(req, env))) return json({ error: "forbidden" }, 403);

    if (url.pathname === "/api/items" && req.method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM items ORDER BY order_date DESC, store, item").all();
      const meta = await env.DB.prepare("SELECT k, v FROM meta").all();
      return json({ items: results, meta: Object.fromEntries(meta.results.map((r) => [r.k, r.v])) });
    }

    const m = url.pathname.match(/^\/api\/items\/([^/]+)$/);
    if (m && req.method === "POST") {
      if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json only" }, 415);
      const body = await req.json().catch(() => ({}));
      const status = String(body.user_status ?? "");
      if (!STATUSES.has(status)) return json({ error: "bad status" }, 400);
      const note = body.user_note == null ? null : String(body.user_note).slice(0, 500);
      const r = await env.DB.prepare(
        "UPDATE items SET user_status = ?1, user_note = COALESCE(?2, user_note), updated_at = ?3 WHERE id = ?4"
      ).bind(status || null, note, new Date().toISOString(), decodeURIComponent(m[1])).run();
      return json({ ok: r.meta.changes === 1 });
    }
    return json({ error: "not found" }, 404);
  },
};
