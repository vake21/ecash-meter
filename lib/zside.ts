// zSide (slot 98, thunder-orchard) — pure parsing and accounting. No DB, no RPC.
//
// zSide holds coins in two places:
//   - transparent: ordinary UTXOs, readable in full via `list_utxos`;
//   - shielded: the Orchard pool, whose notes are encrypted.
// No RPC returns the chain-wide shielded total and the node doesn't store one,
// but every Orchard bundle publishes its signed value balance (sats): negative
// when value moves INTO the pool (shield), positive when it leaves (unshield).
// Coinbase can't carry a bundle, so the pool is exactly
//     shielded = −Σ orchard_bundle.balance   over every transaction ever,
// the same way Zcash computes its chain value pools. The indexer stores each
// block's sum and the reader adds them up.
//
// Cross-check: `sidechain_wealth` (net value pegged in) = shielded + transparent,
// to the sat, when no fees were left unclaimed and no withdrawal is in flight.

/** zSide's BIP 300 slot. */
export const ZSIDE_SLOT = 98;

/**
 * Bump when parsing changes what is stored per block; the zSide indexer then
 * rebuilds its tables from block 0 (cheap: the chain is small and local).
 * 2: per-transaction rows, coinbase (fees claimed) per block.
 */
export const ZSIDE_PARSER_VERSION = 2;

/**
 * The fixed fee every melt and cast transaction pays (thunder-orchard's
 * wallet::STANDARD_FEE). Shared by all users so it can't link a user's pieces.
 */
export const MELT_CAST_FEE_SATS = 1_000;

/**
 * A withdrawal's payout and the L1 fee it pays, in sats. The node writes these
 * as `value` and `main_fee`; its API schema calls them `value_sats` and
 * `main_fee_sats`, so both are read.
 */
export type ZsideWithdrawalContent =
  | { value: number; main_fee: number; main_address?: string }
  | { value_sats: number; main_fee_sats: number; main_address?: string };

/** Output content: `{Value: sats}` or `{Withdrawal: {...}}`. */
export type ZsideOutputContent =
  | { Value: number }
  | { Withdrawal: ZsideWithdrawalContent };

/** The parts of a `get_block(hash, true)` response we read. */
export interface ZsideVerboseBlock {
  header: { prev_side_hash: string | null; prev_main_hash: string };
  body: {
    coinbase?: { outputs?: { content: ZsideOutputContent }[] } | null;
    transactions: {
      inputs?: unknown[];
      outputs?: unknown[];
      orchard_bundle?: { balance: number; actions?: unknown[] } | null;
    }[];
  };
}

/** One transaction of a zSide block (the coinbase excluded). */
export interface ZsideTxRow {
  height: number;
  txIndex: number;
  /** Orchard bundle value balance (sats; negative = shield), null if none. */
  balanceSats: number | null;
  /** Orchard actions in the bundle (0 without one). */
  actions: number;
  inputs: number;
  outputs: number;
}

/** One row of `zside_blocks`, plus its transactions. */
export interface ZsideBlockRow {
  height: number;
  hash: string;
  prevHash: string | null;
  /** The L1 block this zSide block builds on (its header's prev_main_hash). */
  mainHash: string;
  /** Net sats moved into the shielded pool by this block (−Σ bundle balance). */
  shieldDeltaSats: number;
  /** Sats the block producer paid itself: the fees it claimed. */
  coinbaseSats: number;
  txs: ZsideTxRow[];
}

/** Value of one output, counting a withdrawal as payout + mainchain fee. */
export function outputValue(content: ZsideOutputContent | undefined): number {
  const c = content as Record<string, unknown> | undefined;
  let v: number;
  if (c && "Value" in c) {
    v = c.Value as number;
  } else if (c && "Withdrawal" in c) {
    const w = c.Withdrawal as ZsideWithdrawalContent;
    v = "value" in w ? w.value + w.main_fee : w.value_sats + w.main_fee_sats;
  } else {
    throw new Error(`zSide output with unknown content: ${JSON.stringify(c)}`);
  }
  if (!Number.isSafeInteger(v) || v < 0) {
    throw new Error(`zSide output value is not a non-negative integer: ${v}`);
  }
  return v;
}

export function parseZsideBlock(
  height: number,
  hash: string,
  block: ZsideVerboseBlock,
): ZsideBlockRow {
  if (!block?.header || !Array.isArray(block.body?.transactions)) {
    throw new Error(`zSide block ${height} (${hash}): unexpected shape`);
  }
  let delta = 0;
  const txs: ZsideTxRow[] = block.body.transactions.map((tx, txIndex) => {
    const b = tx.orchard_bundle;
    if (b != null && !Number.isSafeInteger(b.balance)) {
      throw new Error(`zSide block ${height}: orchard balance is not an integer`);
    }
    if (b != null) delta -= b.balance;
    return {
      height,
      txIndex,
      balanceSats: b == null ? null : b.balance,
      actions: b?.actions?.length ?? 0,
      inputs: tx.inputs?.length ?? 0,
      outputs: tx.outputs?.length ?? 0,
    };
  });
  const coinbaseSats = (block.body.coinbase?.outputs ?? []).reduce(
    (sum, o) => sum + outputValue(o.content),
    0,
  );
  return {
    height,
    hash,
    prevHash: block.header.prev_side_hash ?? null,
    mainHash: block.header.prev_main_hash,
    shieldDeltaSats: delta,
    coinbaseSats,
    txs,
  };
}

/** True for 1, 2, 4, 8, … (safe for amounts above 2^31, unlike bitwise tricks). */
function isPowerOfTwo(n: number): boolean {
  return Number.isSafeInteger(n) && n > 0 && 2 ** Math.round(Math.log2(n)) === n;
}

/**
 * What a bundle's value balance says about the transaction:
 *  - "melt":    shields exactly 2^n sats (a melt piece);
 *  - "cast":    unshields exactly 2^n + the standard fee (a cast piece);
 *  - "shield" / "unshield": any other amount in / out;
 *  - "private": moves nothing in or out (a fully shielded transfer);
 *  - null:      no Orchard bundle (transparent-only).
 * Melt/cast is a heuristic: a hand-made shield of exactly 2^n sats looks the
 * same, so totals built on it are labelled estimates.
 */
export type ZsideTxKind = "melt" | "cast" | "shield" | "unshield" | "private";

export function classifyBundle(balanceSats: number | null): ZsideTxKind | null {
  if (balanceSats == null) return null;
  if (balanceSats === 0) return "private";
  if (balanceSats < 0) return isPowerOfTwo(-balanceSats) ? "melt" : "shield";
  return isPowerOfTwo(balanceSats - MELT_CAST_FEE_SATS) ? "cast" : "unshield";
}

/** One entry of `list_utxos`. Output content is `{Value: sats}` or `{Withdrawal: {...}}`. */
export interface ZsideUtxo {
  /** `{Deposit: "txid:vout"}`, `{Coinbase: {...}}` or `{Regular: {...}}`. */
  outpoint?: Record<string, unknown>;
  output: { address?: string; content: ZsideOutputContent };
}

/**
 * Total transparent value. A withdrawal output counts as payout + mainchain fee,
 * matching the node's own GetValue: both leave the treasury when it is paid.
 */
export function sumTransparent(utxos: ZsideUtxo[]): number {
  return utxos.reduce((sum, u) => sum + outputValue(u.output?.content), 0);
}

/**
 * Shielded pool at the end of each of `dates` (ascending ISO dates). Blocks
 * whose time is unknown are skipped for dating but still counted once a later
 * dated block passes them, since the running total is cumulative by height.
 */
export function dailyShielded(
  blocks: { height: number; shieldDeltaSats: number; time: number | null }[],
  dates: string[],
  toDate: (unixSeconds: number) => string,
): number[] {
  const sorted = [...blocks].sort((a, b) => a.height - b.height);
  // Running total after each block, tagged with the date it became visible.
  const points: { date: string; total: number }[] = [];
  let total = 0;
  for (const b of sorted) {
    total += b.shieldDeltaSats;
    if (b.time != null) points.push({ date: toDate(b.time), total });
  }
  let i = 0;
  let balance = 0;
  return dates.map((d) => {
    while (i < points.length && points[i].date <= d) balance = points[i++].total;
    return balance;
  });
}

/** One day of zSide activity. Amounts in sats; counts are transactions/blocks. */
export interface ZsideDay {
  date: string;
  /** Sats moved into the shielded pool (gross, all shields). */
  shieldInSats: number;
  /** Sats moved out of the shielded pool (gross, all unshields incl. their fee). */
  shieldOutSats: number;
  /** Of shieldInSats, the part in melt-sized pieces (estimate). */
  meltSats: number;
  /** Of shieldOutSats, the part in cast-sized pieces (estimate). */
  castSats: number;
  /** Transactions (coinbase excluded). */
  txs: number;
  /** Of txs, those with an Orchard bundle. */
  shieldedTxs: number;
  /** Orchard actions across the day's bundles. */
  actions: number;
  blocks: number;
  /** Fees claimed by block producers (coinbase totals). */
  feesSats: number;
}

/**
 * Bucket blocks and their transactions into `dates` by the block's L1 anchor
 * time. Undated blocks, and days outside `dates`, are left out.
 */
export function dailyActivity(
  blocks: { height: number; time: number | null; coinbaseSats: number }[],
  txs: { height: number; balanceSats: number | null; actions: number }[],
  dates: string[],
  toDate: (unixSeconds: number) => string,
): ZsideDay[] {
  const days = dates.map(
    (date): ZsideDay => ({
      date,
      shieldInSats: 0,
      shieldOutSats: 0,
      meltSats: 0,
      castSats: 0,
      txs: 0,
      shieldedTxs: 0,
      actions: 0,
      blocks: 0,
      feesSats: 0,
    }),
  );
  const index = new Map(dates.map((d, i) => [d, i]));
  const dayOfHeight = new Map<number, ZsideDay>();
  for (const b of blocks) {
    if (b.time == null) continue;
    const i = index.get(toDate(b.time));
    if (i == null) continue;
    const day = days[i];
    day.blocks++;
    day.feesSats += b.coinbaseSats;
    dayOfHeight.set(b.height, day);
  }
  for (const t of txs) {
    const day = dayOfHeight.get(t.height);
    if (!day) continue;
    day.txs++;
    const kind = classifyBundle(t.balanceSats);
    if (kind == null) continue;
    day.shieldedTxs++;
    day.actions += t.actions;
    const bal = t.balanceSats!;
    if (bal < 0) day.shieldInSats += -bal;
    if (bal > 0) day.shieldOutSats += bal;
    if (kind === "melt") day.meltSats += -bal;
    if (kind === "cast") day.castSats += bal;
  }
  return days;
}

/** The periods, in days, that shielding activity is totalled over. */
export const SHIELDING_PERIODS = [7, 30] as const;

/** Coins moved into and out of the shielded pool over the last `days` days. */
export interface ShieldingTotals
  extends Pick<ZsideDay, "shieldInSats" | "shieldOutSats" | "meltSats" | "castSats"> {
  days: number;
}

/** Totals for each period, from consecutive days ending with the latest. */
export function shieldingTotalsOf(daily: ZsideDay[]): ShieldingTotals[] {
  return SHIELDING_PERIODS.map((days) => {
    const total = { days, shieldInSats: 0, shieldOutSats: 0, meltSats: 0, castSats: 0 };
    for (const d of daily.slice(-days)) {
      total.shieldInSats += d.shieldInSats;
      total.shieldOutSats += d.shieldOutSats;
      total.meltSats += d.meltSats;
      total.castSats += d.castSats;
    }
    return total;
  });
}

/** Where transparent coins came from, and how they're spread across addresses. */
export interface ZsideHoldings {
  origins: Record<"deposit" | "reward" | "payment", { count: number; sats: number }>;
  /** Addresses holding at least one transparent coin. */
  addresses: number;
  /** Sats held by the largest address, and by the 10 largest together. */
  largestSats: number;
  top10Sats: number;
}

export function summarizeUtxos(utxos: ZsideUtxo[]): ZsideHoldings {
  const origins: ZsideHoldings["origins"] = {
    deposit: { count: 0, sats: 0 },
    reward: { count: 0, sats: 0 },
    payment: { count: 0, sats: 0 },
  };
  const byAddress = new Map<string, number>();
  for (const u of utxos) {
    const v = outputValue(u.output?.content);
    const kind = Object.keys(u.outpoint ?? {})[0];
    const bucket =
      kind === "Deposit" ? origins.deposit : kind === "Coinbase" ? origins.reward : origins.payment;
    bucket.count++;
    bucket.sats += v;
    const addr = u.output?.address;
    if (addr != null) byAddress.set(addr, (byAddress.get(addr) ?? 0) + v);
  }
  const held = [...byAddress.values()].filter((v) => v > 0).sort((a, b) => b - a);
  return {
    origins,
    addresses: held.length,
    largestSats: held[0] ?? 0,
    top10Sats: held.slice(0, 10).reduce((s, v) => s + v, 0),
  };
}

/** A bundle's contents, as the node lists them. */
export interface ZsideBundle {
  spend_utxos: [unknown, { content: ZsideOutputContent }][];
}

/** Withdrawals in progress on zSide. */
export interface ZsideWithdrawals {
  /**
   * What is inside each bundle L1 miners are voting on, by M6id (byte-reversed,
   * as shown on the main page). Absent in state saved before this was recorded.
   */
  votingBundles?: { m6id: string; count: number; sats: number }[];
}

/**
 * The parts of a `get_withdrawal_bundle(m6id)` response we read (null if
 * unknown). Not `pending_withdrawal_bundle`: that is empty once L1 has the
 * bundle, so for the whole time it is being voted on.
 */
export interface ZsideBundleLookup {
  info: { Known?: ZsideBundle } | string;
}

export function summarizeBundle(bundle: ZsideBundle): { count: number; sats: number } {
  const items = bundle.spend_utxos ?? [];
  return {
    count: items.length,
    sats: items.reduce((s, [, out]) => s + outputValue(out?.content), 0),
  };
}
