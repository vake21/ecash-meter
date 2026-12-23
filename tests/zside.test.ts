// zSide parsing and accounting (lib/zside.ts), checked against real responses
// captured from the zSide node (tests/fixtures/zside, see summary.json).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  classifyBundle,
  dailyActivity,
  dailyShielded,
  shieldingTotalsOf,
  summarizeUtxos,
  parseZsideBlock,
  sumTransparent,
  type ZsideUtxo,
  type ZsideVerboseBlock,
} from "../lib/zside";

const FIX = join(import.meta.dirname, "fixtures", "zside");
const load = <T>(name: string): T => JSON.parse(readFileSync(join(FIX, name), "utf8")) as T;
const block = (h: number) => load<ZsideVerboseBlock>(`block-${h}.json`);

test("a block with no transactions shields nothing", () => {
  const r = parseZsideBlock(0, "aa", block(0));
  assert.equal(r.shieldDeltaSats, 0);
  assert.equal(r.prevHash, null);
  assert.match(r.mainHash, /^[0-9a-f]{64}$/);
});

test("a transparent-only transaction (orchard_bundle null) shields nothing", () => {
  assert.equal(parseZsideBlock(12, "bb", block(12)).shieldDeltaSats, 0);
});

test("a shield moves value into the pool; an unshield moves it out", () => {
  // Real bundles: block 20 balance −869,999,000 (shield), block 14 +4,195,304 (unshield).
  assert.equal(parseZsideBlock(20, "cc", block(20)).shieldDeltaSats, 869_999_000);
  assert.equal(parseZsideBlock(14, "dd", block(14)).shieldDeltaSats, -4_195_304);
});

test("parser rejects a non-integer balance and an unexpected shape", () => {
  const bad: ZsideVerboseBlock = {
    header: { prev_side_hash: null, prev_main_hash: "00" },
    body: { transactions: [{ orchard_bundle: { balance: 1.5 } }] },
  };
  assert.throws(() => parseZsideBlock(1, "x", bad), /not an integer/);
  assert.throws(() => parseZsideBlock(1, "x", {} as ZsideVerboseBlock), /unexpected shape/);
});

test("transparent total from list_utxos matches the live node", () => {
  const utxos = load<ZsideUtxo[]>("list_utxos.json");
  const summary = load<{ sidechain_wealth: number }>("summary.json");
  const transparent = sumTransparent(utxos);
  assert.equal(transparent, 10_447_090_184);
  // With the shielded pool from all 21 blocks, the two add up to the node's
  // own wealth figure exactly.
  assert.equal(transparent + 870_022_000, summary.sidechain_wealth);
});

test("a withdrawal output counts as payout plus mainchain fee", () => {
  const utxos: ZsideUtxo[] = [
    { output: { content: { Value: 1_000 } } },
    { output: { content: { Withdrawal: { value_sats: 50_000, main_fee_sats: 700 } } } },
  ];
  assert.equal(sumTransparent(utxos), 51_700);
  assert.throws(
    () => sumTransparent([{ output: { content: { Mystery: 1 } } } as unknown as ZsideUtxo]),
    /unknown content/,
  );
});

test("dailyShielded carries the running pool forward by day", () => {
  const day = (d: number) => Date.UTC(2026, 10, d) / 1000;
  const toDate = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
  const blocks = [
    { height: 0, shieldDeltaSats: 0, time: day(20) },
    { height: 1, shieldDeltaSats: 500, time: day(21) },
    { height: 2, shieldDeltaSats: 200, time: null }, // undated: counted at the next dated block
    { height: 3, shieldDeltaSats: -100, time: day(23) },
  ];
  const dates = ["2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23"];
  assert.deepEqual(dailyShielded(blocks, dates, toDate), [0, 0, 500, 500, 600]);
});

test("parser records each transaction and the fees the block producer claimed", () => {
  const r = parseZsideBlock(20, "cc", block(20));
  assert.equal(r.coinbaseSats, 1_000);
  assert.equal(r.txs.length, 1);
  assert.equal(r.txs[0].balanceSats, -869_999_000);
  assert.equal(r.txs[0].actions, 2);
  const t12 = parseZsideBlock(12, "bb", block(12)).txs[0];
  assert.equal(t12.balanceSats, null);
  assert.equal(t12.outputs, 2);
});

test("classifyBundle spots melt and cast pieces by their sizes", () => {
  assert.equal(classifyBundle(null), null);
  assert.equal(classifyBundle(0), "private");
  assert.equal(classifyBundle(-(2 ** 30)), "melt");
  assert.equal(classifyBundle(-(2 ** 40)), "melt"); // above 2^31: no bitwise overflow
  assert.equal(classifyBundle(-869_999_000), "shield");
  // Real cast piece from block 14: 2^22 sats out plus the standard 1,000-sat fee.
  assert.equal(classifyBundle(4_195_304), "cast");
  assert.equal(classifyBundle(95_803_696), "unshield");
});

test("summarizeUtxos splits transparent coins by origin and address", () => {
  const h = summarizeUtxos(load<ZsideUtxo[]>("list_utxos.json"));
  const total = h.origins.deposit.sats + h.origins.reward.sats + h.origins.payment.sats;
  assert.equal(total, 10_447_090_184);
  assert.ok(h.addresses > 0 && h.top10Sats <= total && h.largestSats <= h.top10Sats);
});

test("dailyActivity buckets transactions, actions, blocks and fees by day", () => {
  const day = (d: number) => Date.UTC(2026, 10, d, 12) / 1000;
  const toDate = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
  const days = dailyActivity(
    [
      { height: 1, time: day(20), coinbaseSats: 1_000 },
      { height: 2, time: day(21), coinbaseSats: 2_000 },
      { height: 3, time: null, coinbaseSats: 5_000 }, // undated: left out
    ],
    [
      { height: 1, balanceSats: -1024, actions: 2 }, // melt
      { height: 1, balanceSats: null, actions: 0 }, // transparent
      { height: 2, balanceSats: 4_195_304, actions: 2 }, // cast
      { height: 3, balanceSats: -5, actions: 2 },
    ],
    ["2026-11-20", "2026-11-21"],
    toDate,
  );
  assert.deepEqual(
    days.map((d) => [d.blocks, d.txs, d.shieldedTxs, d.actions, d.feesSats]),
    [
      [1, 2, 1, 2, 1_000],
      [1, 1, 1, 2, 2_000],
    ],
  );
  assert.equal(days[0].shieldInSats, 1024);
  assert.equal(days[0].meltSats, 1024);
  assert.equal(days[1].shieldOutSats, 4_195_304);
  assert.equal(days[1].castSats, 4_195_304);
});

test("shieldingTotalsOf totals the last 7 and 30 days separately", () => {
  const daily = Array.from({ length: 30 }, (_, i) => ({
    date: `d${i}`,
    // Oldest day first: only the last seven days count toward 7 days.
    shieldInSats: i === 0 ? 1_000 : i === 22 ? 100 : i === 23 ? 10 : i === 29 ? 1 : 0,
    shieldOutSats: i === 5 ? 7 : i === 28 ? 2 : 0,
    meltSats: i === 0 ? 1_000 : 0,
    castSats: i === 28 ? 2 : 0,
    txs: 0,
    shieldedTxs: 0,
    actions: 0,
    blocks: 0,
    feesSats: 0,
  }));
  assert.deepEqual(shieldingTotalsOf(daily), [
    { days: 7, shieldInSats: 11, shieldOutSats: 2, meltSats: 0, castSats: 2 },
    { days: 30, shieldInSats: 1_111, shieldOutSats: 9, meltSats: 1_000, castSats: 2 },
  ]);
});
