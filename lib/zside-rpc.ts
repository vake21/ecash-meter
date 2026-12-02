// JSON-RPC 2.0 client for the zSide sidechain node (thunder-orchard, slot 98).
// Used only by the zSide indexer (scripts/index-zside.ts); the website never
// talks to a node.
//
// thunder-orchard serves jsonrpsee over plain HTTP with no auth, bound to
// localhost by default (127.0.0.1:6000 + slot = 6098). Method names are bare
// snake_case (`getblockcount`, `get_block`, `list_utxos`, `sidechain_wealth`).
//
// Config is read per call, like lib/rpc.ts, so the script can load .env.local
// after this module is imported.
//   ZSIDE_RPC_URL         (default http://127.0.0.1:6098)
//   ZSIDE_RPC_TIMEOUT_MS  (default 30000)

const DEFAULT_URL = "http://127.0.0.1:6098";
const DEFAULT_TIMEOUT_MS = 30_000;

export function getZsideRpcUrl(): string {
  const url = process.env.ZSIDE_RPC_URL ?? DEFAULT_URL;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid ZSIDE_RPC_URL: ${JSON.stringify(url)} is not a valid URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Invalid ZSIDE_RPC_URL: expected an http(s) URL, got protocol "${parsed.protocol}".`,
    );
  }
  return url;
}

export async function zsideRpc<T = unknown>(
  method: string,
  params: unknown[] = [],
): Promise<T> {
  const url = getZsideRpcUrl();
  const timeoutMs = Number(process.env.ZSIDE_RPC_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  const host = new URL(url).host;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "TimeoutError"
        ? `timed out after ${timeoutMs}ms`
        : "connection failed";
    throw new Error(`zSide RPC ${method} to ${host} ${reason}. Is the zSide node running?`);
  }
  if (!res.ok) {
    throw new Error(`zSide RPC ${method} HTTP ${res.status} ${res.statusText}`);
  }
  const json = (await res.json()) as { result?: T; error?: unknown };
  if (json.error) {
    throw new Error(`zSide RPC ${method} error: ${JSON.stringify(json.error)}`);
  }
  return json.result as T;
}
