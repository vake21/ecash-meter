// zSide (slot 98) indexer: walks the zSide chain from its own node, storing each
// block's net shielding (lib/zside.ts), then records a snapshot of the shielded
// and transparent totals. Runs separately from the L1 indexer so a failure in
// one never blocks the other. The website only reads what this writes.
//
// Every dependency is injected, so tests drive it with a fake node.

import {
  ZSIDE_PARSER_VERSION,
  ZSIDE_SLOT,
  parseZsideBlock,
  sumTransparent,
  summarizeBundle,
  summarizeUtxos,
  type ZsideBundleLookup,
  type ZsidePendingBundle,
  type ZsideUtxo,
  type ZsideWithdrawals,
  type ZsideVerboseBlock,
} from "./zside";
import { all, ensureSchema, get, run, tx, getMeta, setMeta } from "./db";
import { loadActivation, loadPendingWithdrawals } from "./store";

type Rpc = <T = unknown>(method: string, params?: unknown[]) => Promise<T>;
type MapPool = <T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
) => Promise<R[]>;

export interface ZsideIndexerDeps {
  /** The zSide node. */
  zside: Rpc;
  /**
   * The L1 node, used only to date zSide blocks whose L1 anchor isn't in the
   * store yet. Optional: without it those blocks are stored undated.
   */
  l1?: Rpc;
  mapPool: MapPool;
  log?: (msg: string) => void;
  concurrency?: number;
  chunkSize?: number;
  /** Clock for snapshot stamps (unix seconds). */
  now?: () => number;
  /** Allowed |wealth − (shielded + transparent)| before warning, in sats. */
  toleranceSats?: number;
}

export interface ZsideIndexerResult {
  status: "ok" | "refused";
  reason?: "node-syncing";
  message?: string;
  blocksInserted: number;
  reorgDepth: number;
  tipHeight?: number;
  shieldedSats?: number;
  transparentSats?: number;
  wealthSats?: number;
}

const META_VERSION = "zside_parser_version";

/** M6ids (as shown) of zSide's bundles being voted on, from the stored L1 data. */
function openBundleIds(): string[] {
  const l1 = get<{ tip: number | null; floor: number | null }>(
    "SELECT MAX(height) AS tip, MIN(height) AS floor FROM blocks",
  );
  if (l1?.tip == null || l1.floor == null) return [];
  const { activated } = loadActivation(l1.tip, l1.floor);
  return (loadPendingWithdrawals(l1.tip, activated) ?? [])
    .filter((b) => b.slot === ZSIDE_SLOT)
    .map((b) => b.m6id);
}

function storedTip(): number | null {
  return get<{ tip: number | null }>("SELECT MAX(height) AS tip FROM zside_blocks")?.tip ?? null;
}

function storedHash(height: number): string | null {
  return (
    get<{ hash: string }>("SELECT hash FROM zside_blocks WHERE height = ?", height)?.hash ??
    null
  );
}

export async function runZsideIndexer(deps: ZsideIndexerDeps): Promise<ZsideIndexerResult> {
  const { zside, l1, mapPool } = deps;
  const log = deps.log ?? (() => {});
  const concurrency = deps.concurrency ?? 8;
  const chunkSize = deps.chunkSize ?? 50;
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const tolerance = deps.toleranceSats ?? 0;

  ensureSchema();

  // A parser change rebuilds from scratch: the chain is small and local.
  if (getMeta(META_VERSION) !== String(ZSIDE_PARSER_VERSION)) {
    tx(() => {
      run("DELETE FROM zside_blocks");
      run("DELETE FROM zside_txs");
      run("DELETE FROM zside_snapshots");
      run("DELETE FROM zside_state");
      setMeta(META_VERSION, String(ZSIDE_PARSER_VERSION));
    });
  }

  // `getblockcount` is the number of blocks; heights run 0..count-1.
  const count = await zside<number>("getblockcount");
  const nodeTip = count - 1;
  let localTip = storedTip();

  if (localTip != null && localTip > nodeTip) {
    return {
      status: "refused",
      reason: "node-syncing",
      message:
        `[zside] node is at height ${nodeTip}, behind the stored ${localTip}. ` +
        "Let the zSide node finish syncing; refusing so stored blocks aren't discarded.",
      blocksInserted: 0,
      reorgDepth: 0,
    };
  }

  // Reorg: walk back to the newest stored block the node still agrees with.
  let reorgDepth = 0;
  if (localTip != null) {
    let h = localTip;
    while (h >= 0) {
      const canonical = await zside<string | null>("get_block_hash", [h]);
      if (canonical != null && canonical === storedHash(h)) break;
      h--;
    }
    if (h < localTip) {
      reorgDepth = localTip - h;
      run("DELETE FROM zside_blocks WHERE height > ?", h);
      run("DELETE FROM zside_txs WHERE height > ?", h);
      log(`[zside] reorg: dropped ${reorgDepth} block(s) above ${h}`);
      localTip = h >= 0 ? h : null;
    }
  }

  // Fetch new blocks in chunks; each chunk commits in one transaction.
  let blocksInserted = 0;
  const dateOf = makeDater(l1, log);
  for (let from = (localTip ?? -1) + 1; from <= nodeTip; from += chunkSize) {
    const to = Math.min(from + chunkSize - 1, nodeTip);
    const heights = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const rows = await mapPool(heights, concurrency, async (h) => {
      const hash = await zside<string | null>("get_block_hash", [h]);
      if (hash == null) throw new Error(`[zside] node has no block at height ${h}`);
      const block = await zside<ZsideVerboseBlock | null>("get_block", [hash, true]);
      if (block == null) throw new Error(`[zside] node returned no block for ${hash}`);
      return parseZsideBlock(h, hash, block);
    });

    // Each block must build on the one before it (the stored tip for the first).
    let prev = from > 0 ? storedHash(from - 1) : null;
    for (const r of rows) {
      if (r.prevHash !== prev) {
        throw new Error(
          `[zside] block ${r.height} doesn't connect to ${prev ?? "genesis"}; ` +
            "the chain moved mid-run — run the indexer again.",
        );
      }
      prev = r.hash;
    }

    const times = new Map<string, number | null>();
    for (const r of rows) times.set(r.mainHash, await dateOf(r.mainHash));
    tx(() => {
      for (const r of rows) {
        run(
          `INSERT INTO zside_blocks
             (height, hash, prev_hash, main_hash, main_time, shield_delta_sats, coinbase_sats)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          r.height,
          r.hash,
          r.prevHash,
          r.mainHash,
          times.get(r.mainHash) ?? null,
          r.shieldDeltaSats,
          r.coinbaseSats,
        );
        for (const t of r.txs) {
          run(
            `INSERT INTO zside_txs (height, tx_index, balance_sats, actions, inputs, outputs)
             VALUES (?, ?, ?, ?, ?, ?)`,
            t.height,
            t.txIndex,
            t.balanceSats,
            t.actions,
            t.inputs,
            t.outputs,
          );
        }
      }
    });
    blocksInserted += rows.length;
  }

  // Fill in times for any block stored undated earlier (L1 store has caught up).
  await backfillTimes(dateOf);

  // Snapshot of the totals at the node's tip.
  const shielded =
    get<{ s: number | null }>("SELECT SUM(shield_delta_sats) AS s FROM zside_blocks")?.s ?? 0;
  const utxos = await zside<ZsideUtxo[]>("list_utxos");
  const transparent = sumTransparent(utxos);
  const wealth = await zside<number>("sidechain_wealth");

  // Chain-wide summaries that aren't per block: where transparent coins came
  // from and how they're spread, and withdrawals in progress.
  const votingBundles: NonNullable<ZsideWithdrawals["votingBundles"]> = [];
  for (const m6id of openBundleIds()) {
    try {
      const found = await zside<ZsideBundleLookup | null>("get_withdrawal_bundle", [m6id]);
      const known = typeof found?.info === "object" ? found.info.Known : undefined;
      const contents = known && summarizeBundle(known);
      if (contents) votingBundles.push({ m6id, ...contents });
    } catch (err) {
      // The page still shows the bundle and its votes, without what is inside.
      log(`[zside] can't look up bundle ${m6id.slice(0, 8)}: ${(err as Error).message}`);
    }
  }
  const withdrawals: ZsideWithdrawals = {
    pendingBundle: summarizeBundle(
      await zside<ZsidePendingBundle | null>("pending_withdrawal_bundle"),
    ),
    votingBundles,
    lastFailedHeight: await zside<number | null>("latest_failed_withdrawal_bundle_height"),
  };
  const stamp = now();
  for (const [key, value] of [
    ["holdings", summarizeUtxos(utxos)],
    ["withdrawals", withdrawals],
  ] as const) {
    run(
      `INSERT INTO zside_state (key, json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
      key,
      JSON.stringify(value),
      stamp,
    );
  }
  // One row per distinct state: an unchanged re-check just moves the latest
  // row's timestamp forward, so a 5-minute timer doesn't pile up duplicates.
  const latest = get<{
    taken_at: number;
    sidechain_height: number;
    shielded_sats: number;
    transparent_sats: number;
    wealth_sats: number;
  }>("SELECT * FROM zside_snapshots ORDER BY taken_at DESC LIMIT 1");
  const takenAt = stamp;
  if (
    latest &&
    latest.sidechain_height === nodeTip &&
    latest.shielded_sats === shielded &&
    latest.transparent_sats === transparent &&
    latest.wealth_sats === wealth
  ) {
    run(
      "UPDATE zside_snapshots SET taken_at = ? WHERE taken_at = ? AND sidechain_height = ?",
      Math.max(takenAt, latest.taken_at),
      latest.taken_at,
      latest.sidechain_height,
    );
  } else {
    run(
      `INSERT OR REPLACE INTO zside_snapshots
         (taken_at, sidechain_height, shielded_sats, transparent_sats, wealth_sats)
       VALUES (?, ?, ?, ?, ?)`,
      takenAt,
      nodeTip,
      shielded,
      transparent,
      wealth,
    );
  }

  const gap = wealth - (shielded + transparent);
  if (Math.abs(gap) > tolerance) {
    log(
      `[zside] note: sidechain_wealth differs from shielded + transparent by ${gap} sats ` +
        "(unclaimed fees or a withdrawal in flight).",
    );
  }
  if (shielded < 0) {
    log(`[zside] WARNING: shielded total is negative (${shielded}); the parser may be wrong.`);
  }

  return {
    status: "ok",
    blocksInserted,
    reorgDepth,
    tipHeight: nodeTip,
    shieldedSats: shielded,
    transparentSats: transparent,
    wealthSats: wealth,
  };
}

/**
 * Looks up the L1 time of a zSide block's anchor: the store first, then the L1
 * node. Results are cached per run. After the first L1 failure (node down,
 * stale cookie) it logs once and stops asking, leaving blocks undated; a later
 * run fills them in.
 */
function makeDater(l1: Rpc | undefined, log: (msg: string) => void) {
  const cache = new Map<string, number | null>();
  let l1Usable = l1 != null;
  return async (hash: string): Promise<number | null> => {
    if (cache.has(hash)) return cache.get(hash)!;
    let t: number | null =
      get<{ time: number }>("SELECT time FROM blocks WHERE hash = ?", hash)?.time ?? null;
    if (t == null && l1Usable) {
      try {
        t = (await l1!<{ time: number } | null>("getblockheader", [hash]))?.time ?? null;
      } catch (err) {
        l1Usable = false;
        log(
          `[zside] can't date blocks from the L1 node (${err instanceof Error ? err.message : err}); ` +
            "storing them undated for now — they're filled in on a later run.",
        );
      }
    }
    cache.set(hash, t);
    return t;
  };
}

async function backfillTimes(dateOf: (hash: string) => Promise<number | null>): Promise<void> {
  const undated = all<{ main_hash: string }>(
    "SELECT DISTINCT main_hash FROM zside_blocks WHERE main_time IS NULL",
  );
  for (const { main_hash } of undated) {
    const t = await dateOf(main_hash);
    if (t != null) {
      run("UPDATE zside_blocks SET main_time = ? WHERE main_hash = ?", t, main_hash);
    }
  }
}
