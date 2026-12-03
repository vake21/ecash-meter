// Read-only filter in front of a zSide node's JSON-RPC, for use behind an SSH
// tunnel. The node's RPC has no password and includes wallet commands (create
// a withdrawal, set the seed, stop the node), so it must never be tunnelled
// directly. This passes only the calls the zSide indexer makes, rebuilt from
// their parsed parts; everything else gets 403. Listens on loopback only.
//
//   node proxy.mjs     (ZSIDE_PROXY_PORT, default 6198; ZSIDE_UPSTREAM)

import http from "node:http";
import { pathToFileURL } from "node:url";

const UPSTREAM = process.env.ZSIDE_UPSTREAM ?? "http://127.0.0.1:6098";
const MAX_BODY = 4096;
const isHash = (v) => typeof v === "string" && /^[0-9a-fA-F]{64}$/.test(v);
const none = (p) => p.length === 0;

/** Method → check of its params. */
export const ALLOWED = new Map([
  ["getblockcount", none],
  ["get_block_hash", (p) => p.length === 1 && Number.isSafeInteger(p[0]) && p[0] >= 0],
  ["get_block", (p) => p.length === 2 && isHash(p[0]) && p[1] === true],
  ["list_utxos", none],
  ["sidechain_wealth", none],
  ["pending_withdrawal_bundle", none],
  ["latest_failed_withdrawal_bundle_height", none],
]);

/** The request to forward, or null to refuse. */
export function sanitize(text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (m === null || typeof m !== "object" || Array.isArray(m)) return null;
  const params = m.params ?? [];
  if (typeof m.method !== "string" || !Array.isArray(params)) return null;
  if (!ALLOWED.get(m.method)?.(params)) return null;
  return JSON.stringify({ jsonrpc: "2.0", id: 1, method: m.method, params });
}

export function createProxy(upstream = UPSTREAM) {
  return http.createServer(async (req, res) => {
    const reply = (code, text) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(text);
    };
    try {
      if (req.method !== "POST") return reply(405, "{}");
      let text = "";
      for await (const chunk of req) {
        text += chunk;
        if (text.length > MAX_BODY) return reply(413, "{}");
      }
      const body = sanitize(text);
      if (body === null) return reply(403, '{"error":"method not allowed"}');
      const r = await fetch(upstream, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      reply(r.status, await r.text());
    } catch {
      if (!res.headersSent) reply(502, "{}");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createProxy().listen(Number(process.env.ZSIDE_PROXY_PORT ?? 6198), "127.0.0.1");
}
