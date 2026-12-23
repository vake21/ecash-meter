// The read-only filter in front of a tunnelled zSide node.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createProxy, sanitize } from "../deploy/zside-tunnel/proxy.mjs";

const req = (method: unknown, params?: unknown) => JSON.stringify({ jsonrpc: "2.0", id: 9, method, params });

test("sanitize passes the indexer's calls and nothing else", () => {
  const hash = "a".repeat(64);
  for (const [m, p] of [
    ["getblockcount", []], ["get_block_hash", [3]], ["get_block", [hash, true]],
    ["list_utxos", []], ["sidechain_wealth", []], ["get_withdrawal_bundle", [hash]],
  ] as const) assert.ok(sanitize(req(m, p)), m);
  for (const m of ["create_withdrawal", "stop", "set_seed_from_mnemonic", "mine", "constructor", "__proto__"])
    assert.equal(sanitize(req(m, [])), null, m);
  assert.equal(sanitize(req("get_block", [{ x: 1 }, true])), null);
  assert.equal(sanitize(req("list_utxos", ["extra"])), null);
  assert.equal(sanitize(req("get_withdrawal_bundle", ["not a hash"])), null);
  assert.equal(sanitize(`[${req("getblockcount", [])}]`), null, "no batches");
  assert.equal(sanitize("not json"), null);
  // Duplicate keys: what is checked is what is forwarded.
  const dup = '{"method":"stop","method":"getblockcount","params":[]}';
  assert.equal(JSON.parse(sanitize(dup)!).method, "getblockcount");
  assert.doesNotMatch(sanitize(dup)!, /stop/);
});

test("the proxy forwards allowed calls and never contacts the node for others", async () => {
  const seen: string[] = [];
  const listen = (s: http.Server) =>
    new Promise<string>((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
  const node = http.createServer(async (q, r) => {
    let t = "";
    for await (const c of q) t += c;
    seen.push(JSON.parse(t).method);
    r.end('{"result":7}');
  });
  const proxy = createProxy(await listen(node));
  const url = await listen(proxy);
  const post = (body: string) => fetch(url, { method: "POST", body, headers: { connection: "close" } });
  try {
    assert.equal((await (await post(req("getblockcount", []))).json()).result, 7);
    assert.equal((await post(req("create_withdrawal", []))).status, 403);
    assert.deepEqual(seen, ["getblockcount"]);
  } finally {
    proxy.closeAllConnections(); proxy.close(); node.closeAllConnections(); node.close();
  }
});
