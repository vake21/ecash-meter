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
 */
export const ZSIDE_PARSER_VERSION = 1;

/** The parts of a `get_block(hash, true)` response we read. */
export interface ZsideVerboseBlock {
  header: { prev_side_hash: string | null; prev_main_hash: string };
  body: {
    transactions: { orchard_bundle?: { balance: number } | null }[];
  };
}

/** One row of `zside_blocks`. */
export interface ZsideBlockRow {
  height: number;
  hash: string;
  prevHash: string | null;
  /** The L1 block this zSide block builds on (its header's prev_main_hash). */
  mainHash: string;
  /** Net sats moved into the shielded pool by this block (−Σ bundle balance). */
  shieldDeltaSats: number;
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
  for (const tx of block.body.transactions) {
    const b = tx.orchard_bundle;
    if (b == null) continue;
    if (!Number.isSafeInteger(b.balance)) {
      throw new Error(`zSide block ${height}: orchard balance is not an integer`);
    }
    delta -= b.balance;
  }
  return {
    height,
    hash,
    prevHash: block.header.prev_side_hash ?? null,
    mainHash: block.header.prev_main_hash,
    shieldDeltaSats: delta,
  };
}

/** One entry of `list_utxos`. Output content is `{Value: sats}` or `{Withdrawal: {...}}`. */
export interface ZsideUtxo {
  output: {
    content:
      | { Value: number }
      | { Withdrawal: { value_sats: number; main_fee_sats: number } };
  };
}

/**
 * Total transparent value. A withdrawal output counts as payout + mainchain fee,
 * matching the node's own GetValue: both leave the treasury when it is paid.
 */
export function sumTransparent(utxos: ZsideUtxo[]): number {
  let total = 0;
  for (const u of utxos) {
    const c = u.output?.content as Record<string, unknown> | undefined;
    let v: number;
    if (c && "Value" in c) {
      v = c.Value as number;
    } else if (c && "Withdrawal" in c) {
      const w = c.Withdrawal as { value_sats: number; main_fee_sats: number };
      v = w.value_sats + w.main_fee_sats;
    } else {
      throw new Error(`zSide UTXO with unknown content: ${JSON.stringify(c)}`);
    }
    if (!Number.isSafeInteger(v) || v < 0) {
      throw new Error(`zSide UTXO value is not a non-negative integer: ${v}`);
    }
    total += v;
  }
  return total;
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
