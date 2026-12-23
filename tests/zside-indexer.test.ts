// zSide indexer (lib/zside-indexer.ts) against a scripted fake zSide node and an
// in-memory SQLite DB: incremental runs, reorgs, a lagging node, snapshots and
// L1 dating.

process.env.ECASH_METER_DB = ":memory:"; // must be set before db.ts opens a connection

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { runZsideIndexer, type ZsideIndexerDeps } from "../lib/zside-indexer";
import { mapPool } from "../lib/rpc";
import { closeDb, all, get, run, ensureSchema, setMeta } from "../lib/db";
import type { ZsideUtxo, ZsideVerboseBlock } from "../lib/zside";

/**
 * A zSide chain where block h's bundle balance is `balances.get(h)` (absent =
 * no bundle). A block's hash is `tag:height`; a reorg re-tags heights ≥ from.
 */
class FakeZside {
  balances = new Map<number, number>();
  utxos: ZsideUtxo[] = [{ output: { content: { Value: 1_000 } } }];
  wealth = 1_000;
  pendingBundle: unknown = null;
  bundles = new Map<string, unknown>();
  private segments: { from: number; tag: string }[] = [{ from: 0, tag: "a" }];
  constructor(public tip: number) {}

  hashAt(h: number): string | null {
    if (h < 0 || h > this.tip) return null;
    let tag = "a";
    for (const s of this.segments) if (s.from <= h) tag = s.tag;
    return `${tag}:${h}`;
  }
  reorg(from: number, tag: string) {
    this.segments.push({ from, tag });
  }
  rpc = async <T,>(method: string, params: unknown[] = []): Promise<T> => {
    switch (method) {
      case "getblockcount":
        return (this.tip + 1) as T;
      case "get_block_hash":
        return this.hashAt(params[0] as number) as T;
      case "get_block": {
        const hash = params[0] as string;
        const h = Number(hash.split(":")[1]);
        if (this.hashAt(h) !== hash) return null as T;
        const bal = this.balances.get(h);
        const block: ZsideVerboseBlock = {
          header: { prev_side_hash: this.hashAt(h - 1), prev_main_hash: `main:${h}` },
          body: { transactions: bal == null ? [] : [{ orchard_bundle: { balance: bal } }] },
        };
        return block as T;
      }
      case "list_utxos":
        return this.utxos as T;
      case "sidechain_wealth":
        return this.wealth as T;
      case "pending_withdrawal_bundle":
        return this.pendingBundle as T;
      case "get_withdrawal_bundle":
        return (this.bundles.get(params[0] as string) ?? null) as T;
      case "latest_failed_withdrawal_bundle_height":
        return null as T;
      default:
        throw new Error(`unexpected method ${method}`);
    }
  };
}

function deps(node: FakeZside, extra: Partial<ZsideIndexerDeps> = {}): ZsideIndexerDeps {
  let clock = 1_800_000_000;
  return {
    zside: node.rpc as ZsideIndexerDeps["zside"],
    mapPool,
    chunkSize: 3,
    now: () => clock++,
    ...extra,
  };
}

const shielded = () =>
  get<{ s: number }>("SELECT COALESCE(SUM(shield_delta_sats), 0) AS s FROM zside_blocks")!.s;

beforeEach(() => {
  closeDb();
});

test("indexes from genesis, then only new blocks", async () => {
  const node = new FakeZside(4);
  node.balances.set(2, -500); // shield 500
  node.balances.set(4, 100); // unshield 100
  node.wealth = 1_400;
  const first = await runZsideIndexer(deps(node));
  assert.equal(first.status, "ok");
  assert.equal(first.blocksInserted, 5);
  assert.equal(first.shieldedSats, 400);
  assert.equal(first.transparentSats, 1_000);

  node.tip = 6;
  node.balances.set(6, -50);
  const second = await runZsideIndexer(deps(node));
  assert.equal(second.blocksInserted, 2);
  assert.equal(shielded(), 450);
});

test("a reorg drops the replaced blocks and re-indexes the new branch", async () => {
  const node = new FakeZside(5);
  node.balances.set(4, -300);
  await runZsideIndexer(deps(node));
  assert.equal(shielded(), 300);

  // Heights 3.. replaced; the new branch has no shield at 4 but one at 5.
  node.reorg(3, "b");
  node.balances.delete(4);
  node.balances.set(5, -70);
  const r = await runZsideIndexer(deps(node));
  assert.equal(r.reorgDepth, 3);
  assert.equal(r.blocksInserted, 3);
  assert.equal(shielded(), 70);
  assert.equal(get<{ hash: string }>("SELECT hash FROM zside_blocks WHERE height = 5")!.hash, "b:5");
});

test("refuses while the node is behind the store, keeping stored blocks", async () => {
  const node = new FakeZside(5);
  await runZsideIndexer(deps(node));
  node.tip = 2;
  const r = await runZsideIndexer(deps(node));
  assert.equal(r.status, "refused");
  assert.equal(r.reason, "node-syncing");
  assert.equal(all("SELECT height FROM zside_blocks").length, 6);
});

test("an unchanged re-check moves the snapshot forward instead of adding a row", async () => {
  const node = new FakeZside(2);
  await runZsideIndexer(deps(node, { now: () => 100 }));
  await runZsideIndexer(deps(node, { now: () => 200 }));
  let rows = all<{ taken_at: number }>("SELECT taken_at FROM zside_snapshots");
  assert.deepEqual(rows.map((r) => r.taken_at), [200]);

  node.tip = 3;
  await runZsideIndexer(deps(node, { now: () => 300 }));
  rows = all<{ taken_at: number }>("SELECT taken_at FROM zside_snapshots ORDER BY taken_at");
  assert.deepEqual(rows.map((r) => r.taken_at), [200, 300]);
});

test("dates blocks from the L1 store, then the L1 node; failures log once and fill in later", async () => {
  ensureSchema();
  run("INSERT INTO blocks (height, hash, time) VALUES (1, 'main:0', 1111)");
  const node = new FakeZside(2);
  const logs: string[] = [];
  let l1Calls = 0;
  const failingL1 = async <T,>(): Promise<T> => {
    l1Calls++;
    throw new Error("HTTP 401");
  };
  await runZsideIndexer(deps(node, { l1: failingL1, log: (m) => logs.push(m) }));
  assert.equal(l1Calls, 1, "stops asking L1 after the first failure");
  assert.equal(logs.filter((m) => m.includes("can't date")).length, 1);
  const undated = () =>
    get<{ n: number }>("SELECT COUNT(*) AS n FROM zside_blocks WHERE main_time IS NULL")!.n;
  assert.equal(undated(), 2); // block 0 dated from the store

  const workingL1 = async <T,>(_m: string, p: unknown[] = []): Promise<T> =>
    ({ time: 2000 + Number(String(p[0]).split(":")[1]) }) as T;
  await runZsideIndexer(deps(node, { l1: workingL1 }));
  assert.equal(undated(), 0);
  assert.deepEqual(
    all<{ main_time: number }>("SELECT main_time FROM zside_blocks ORDER BY height").map(
      (r) => r.main_time,
    ),
    [1111, 2001, 2002],
  );
});

test("logs when wealth and shielded + transparent disagree", async () => {
  const node = new FakeZside(1);
  node.wealth = 5_000;
  const logs: string[] = [];
  await runZsideIndexer(deps(node, { log: (m) => logs.push(m) }));
  assert.ok(logs.some((m) => m.includes("differs") && m.includes("4000")));
});

test("loadZside: hidden with no data, null before a snapshot, then totals and daily series", async () => {
  const { loadZside } = await import("../lib/store");
  ensureSchema();
  const dates = ["2023-11-14", "2023-11-15"];
  assert.equal(loadZside(dates), undefined);

  run(
    `INSERT INTO zside_blocks (height, hash, prev_hash, main_hash, main_time, shield_delta_sats)
     VALUES (0, 'a:0', NULL, 'm0', 1700000000, 300), (1, 'a:1', 'a:0', 'm1', 1700090000, -100)`,
  );
  assert.equal(loadZside(dates), null);

  run(
    `INSERT INTO zside_snapshots (taken_at, sidechain_height, shielded_sats, transparent_sats, wealth_sats)
     VALUES (1700090500, 1, 200, 800, 1000)`,
  );
  const view = loadZside(dates)!;
  assert.equal(view.shieldedSats, 200);
  assert.equal(view.transparentSats, 800);
  assert.equal(view.sidechainHeight, 1);
  assert.deepEqual(view.series, [
    { date: "2023-11-14", shieldedSats: 300 },
    { date: "2023-11-15", shieldedSats: 200 },
  ]);
  // A dashboard window running past the last read ends at that read, so days
  // nobody has looked at aren't drawn as quiet ones.
  const late = loadZside(["2023-11-16", "2023-11-17"])!;
  assert.deepEqual(late.series, view.series);
  assert.deepEqual(late.days.map((d) => d.date), dates);
});

test("stores per-transaction rows and chain-wide summaries", async () => {
  const node = new FakeZside(2);
  node.balances.set(1, -1024); // a melt-sized shield
  node.utxos = [
    { outpoint: { Deposit: "aa:0" }, output: { address: "A", content: { Value: 700 } } },
    { outpoint: { Regular: {} }, output: { address: "B", content: { Value: 300 } } },
  ];
  node.wealth = 2_024;
  node.pendingBundle = {
    spend_utxos: [[{}, { content: { Withdrawal: { value: 500, main_fee: 20 } } }]],
  };
  await runZsideIndexer(deps(node));
  const txs = all<{ height: number; balance_sats: number | null }>(
    "SELECT height, balance_sats FROM zside_txs ORDER BY height",
  );
  assert.deepEqual(txs.map((t) => [t.height, t.balance_sats]), [[1, -1024]]);
  const state = (k: string) =>
    JSON.parse(get<{ json: string }>("SELECT json FROM zside_state WHERE key = ?", k)!.json);
  assert.equal(state("holdings").origins.deposit.sats, 700);
  assert.equal(state("holdings").addresses, 2);
  assert.deepEqual(state("withdrawals"), {
    pendingBundle: { count: 1, sats: 520 },
    votingBundles: [],
    lastFailedHeight: null,
  });
});

test("a withdrawal waiting for a bundle doesn't stop the run", async () => {
  const node = new FakeZside(1);
  // As the node really writes it.
  node.utxos = [
    { output: { content: { Withdrawal: { value: 10_000_000, main_fee: 10_000, main_address: "bc1q" } } } },
  ];
  node.wealth = 10_010_000;
  const r = await runZsideIndexer(deps(node));
  assert.equal(r.status, "ok");
  assert.equal(r.transparentSats, 10_010_000);
});

test("a bundle being voted on is looked up by id, and shown with its votes", async () => {
  const { loadActivation, loadZside, loadPendingWithdrawals } = await import("../lib/store");
  ensureSchema();
  // Voted in from the fork block on, as an empty slot needs (1,816 acks).
  const FORK = 973_728;
  const addBlock = (h: number) =>
    run("INSERT INTO blocks (height, hash, time) VALUES (?, ?, 1700000000)", h, `h${h}`);
  addBlock(FORK);
  run(
    "INSERT INTO sidechain_proposals (height, vout, slot, description_hex, hash) VALUES (?, 0, 98, '00', ?)",
    FORK,
    "aa".repeat(32),
  );
  for (let h = FORK + 1; h <= FORK + 1_816; h++) {
    addBlock(h);
    run("INSERT INTO sidechain_acks (height, slot, hash) VALUES (?, 98, ?)", h, "aa".repeat(32));
  }
  const { activated } = loadActivation(FORK + 1_816, FORK);
  assert.deepEqual(activated.map((a) => a.slot), [98]);
  // The node no longer calls it pending; L1 has the proposal. L1 stores the id
  // in internal order; the node and the main page use the reverse.
  const internal = "1d".repeat(31) + "e1";
  const shown = "e1" + "1d".repeat(31);
  addBlock(987_887);
  addBlock(987_890);
  setMeta("bundles_from", "973728");
  run("INSERT INTO bundle_proposals (height, vout, slot, m6id) VALUES (987887, 1, 98, ?)", internal);
  const node = new FakeZside(2);
  node.bundles.set(shown, {
    info: {
      Known: {
        spend_utxos: [
          [{}, { content: { Withdrawal: { value: 10_000_000, main_fee: 10_000, main_address: "bc1q" } } }],
        ],
      },
    },
    status: "Submitted",
  });
  await runZsideIndexer(deps(node));
  const voting = loadPendingWithdrawals(987_890, activated);
  const view = loadZside(["2023-11-14"], [], voting)!;
  assert.deepEqual(view.withdrawals!.votingBundles, [{ m6id: shown, count: 1, sats: 10_010_000 }]);
  assert.deepEqual(view.voting!.map((b) => [b.m6id, b.votes]), [[shown, 1]]);

  // A node that doesn't know it: the run carries on, without the contents.
  node.bundles.clear();
  assert.equal((await runZsideIndexer(deps(node))).status, "ok");
  assert.deepEqual(loadZside(["2023-11-14"], [], voting)!.withdrawals!.votingBundles, []);
});
