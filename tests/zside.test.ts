// zSide parsing and accounting (lib/zside.ts), checked against real responses
// captured from the zSide node (tests/fixtures/zside, see summary.json).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  dailyShielded,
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
