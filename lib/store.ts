// DB-backed dashboard reader. Aggregates persisted BMM commitments into the same
// DashboardData shape the mock and live-node paths return — so the UI is unchanged.
//
// This path NEVER talks to the node: the website reads history straight from the
// SQLite store, so it renders even while the node is off. The indexer
// (scripts/index.ts) is what keeps the store fresh.
//
// The reporting window is a run of CONTIGUOUS UTC calendar days ending at the
// latest indexed block's date — NOT "the N most recent days that happened to have
// activity". Zero-activity days appear as zeros, and the window can never reach
// further than the chosen window (7 or 30 calendar days) into the past. "Fees last 24h" is a real
// rolling boundary (blocks newer than latest-block-time − 24h), and lastBlockTime
// is exposed so the UI can show freshness rather than presenting stale data as new.

import type {
  DashboardData,
  DrivechainStats,
  FeePoint,
  PendingProposalView,
  PendingWithdrawalView,
  ZsidePoolView,
} from "./types";
import {
  ECX_BUNDLE_THRESHOLDS,
  replayBundles,
  type BundleAckRow,
  type BundleProposalRow,
  type WithdrawalRow,
} from "./bundles";
import {
  ACTIVATED_DRIVECHAINS,
  ECX_FORK_HEIGHT,
  KNOWN_DRIVECHAINS,
  resolveDrivechains,
  DEFAULT_WINDOW_DAYS,
} from "./config";
import {
  replayProposals,
  type AckRow,
  type Declaration,
  type ProposalReplay,
  type ProposalRow,
} from "./proposals";
import { get, all, getMeta } from "./db";
import { finalizeStats } from "./aggregate";
import { utcDate } from "./bmm";
import {
  ZSIDE_SLOT,
  dailyActivity,
  SHIELDING_PERIODS,
  shieldingTotalsOf,
  dailyShielded,
  type ZsideHoldings,
  type ZsideWithdrawals,
} from "./zside";
import {
  dailyBalances,
  dailyFlows,
  replayTreasuryHistory,
  type TreasuryOutputRow,
  type TreasurySpendRow,
} from "./treasury";

/** Thrown when the store has no data yet (caller can fall back to mock). */
export class EmptyStoreError extends Error {}

const DAY_SECONDS = 86_400;

/** ISO date `iso` shifted by `delta` whole UTC days. */
function addDaysUTC(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + delta * 86_400_000)
    .toISOString()
    .slice(0, 10);
}
/** Whole UTC days from ISO date `a` to ISO date `b` (b − a). */
function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round(
    (Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000,
  );
}
/** `n` contiguous UTC dates ending at `refDate` (chronological). */
function lastNDatesEnding(refDate: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDaysUTC(refDate, -i));
  return out;
}

/**
 * Which slots are activated, from the stored BIP 300 votes — and the vote
 * replay itself (for pending proposals and on-chain names). Needs the store to
 * reach back to the ECX fork, where BIP 300 began; a shallower store can't see
 * the votes that activated a slot, so it falls back to the activation table in
 * config.ts and has no replay (pending proposals unknown).
 */
export function loadActivation(
  tipHeight: number,
  storeFloor: number,
): {
  replay: ProposalReplay | null;
  activated: { slot: number; activationHeight: number }[];
} {
  const replay =
    storeFloor <= ECX_FORK_HEIGHT
      ? replayProposals(
          all<ProposalRow>(
            `SELECT height, vout, slot, description_hex AS descriptionHex, hash
             FROM sidechain_proposals`,
          ),
          all<AckRow>("SELECT height, slot, hash FROM sidechain_acks"),
          tipHeight,
        )
      : null;
  const activated = replay
    ? [...replay.active.values()].map((a) => ({
        slot: a.slot,
        activationHeight: a.activationHeight,
      }))
    : ACTIVATED_DRIVECHAINS.map((c) => ({
        slot: c.slot,
        activationHeight: c.activationHeight!,
      }));
  return { replay, activated };
}

/**
 * Withdrawal bundles still collecting votes, newest proposal first — or null
 * (unknown) when the store doesn't record bundle messages back to the ECX
 * fork, since the replay can only start from a known state.
 */
export function loadPendingWithdrawals(
  tipHeight: number,
  activated: { slot: number; activationHeight: number }[],
  declarations: ReadonlyMap<number, Declaration> = new Map(),
): PendingWithdrawalView[] | null {
  const from = Number(getMeta("bundles_from"));
  if (getMeta("bundles_from") == null || !(from <= ECX_FORK_HEIGHT)) {
    return null;
  }
  const pending = replayBundles(
    all<BundleProposalRow>("SELECT height, vout, slot, m6id FROM bundle_proposals"),
    all<BundleAckRow>("SELECT height, vout, version, votes_hex AS votesHex FROM bundle_acks"),
    all<WithdrawalRow>(
      "SELECT height, tx_index AS txIndex, slot, m6id FROM withdrawal_m6ids",
    ),
    activated,
    tipHeight,
  );
  const chains = new Map(
    resolveDrivechains(pending.map((b) => b.slot), declarations).map((c) => [c.slot, c]),
  );
  return pending
    .map((b): PendingWithdrawalView => {
      const age = tipHeight - b.proposalHeight;
      const chain = chains.get(b.slot)!;
      return {
        slot: b.slot,
        name: chain.name,
        description: chain.description ?? "",
        color: chain.color,
        // Shown the way explorers and the enforcer show txids: byte-reversed.
        m6id: Buffer.from(b.m6id, "hex").reverse().toString("hex"),
        proposalHeight: b.proposalHeight,
        votes: b.votes,
        votesNeeded: ECX_BUNDLE_THRESHOLDS.inclusionThreshold + 1,
        age,
        blocksLeft: Math.max(0, ECX_BUNDLE_THRESHOLDS.maxAge - age),
      };
    })
    .sort((a, b) => b.proposalHeight - a.proposalHeight || a.slot - b.slot);
}

/**
 * Whether a commitment at `height` for `slot` counts as merge-mining an
 * activated sidechain: the slot is activated and the block is at or after its
 * activation. Anything else (a slot never activated, or a sidechain's blocks
 * from before its vote passed) has no effect on L1.
 */
export function activationCheck(
  activated: { slot: number; activationHeight: number }[],
): (slot: number, height: number) => boolean {
  const from = new Map(activated.map((a) => [a.slot, a.activationHeight]));
  return (slot, height) => {
    const h = from.get(slot);
    return h !== undefined && height >= h;
  };
}

/** Blocks used to measure the current block rate (~2 days at ECX's late-2026 pace). */
const RATE_WINDOW_BLOCKS = 432;

/**
 * Mean seconds per block over the most recent RATE_WINDOW_BLOCKS — not the
 * whole store. ECX's difficulty was still settling after the fork: blocks
 * since the fork averaged 57 s while the last 432 averaged 387 s (2026-11-04),
 * so a whole-history mean would understate a voting window ~7×.
 */
function recentBlockSeconds(
  tipHeight: number,
  tipTime: number,
  storeFloor: number,
): number | undefined {
  const from = Math.max(storeFloor, tipHeight - RATE_WINDOW_BLOCKS);
  if (from >= tipHeight) return undefined;
  const row = get<{ time: number }>("SELECT time FROM blocks WHERE height = ?", from);
  if (!row) return undefined;
  const s = (tipTime - row.time) / (tipHeight - from);
  return s > 0 ? s : undefined;
}

/**
 * zSide's shielded vs. transparent totals (written by the zSide indexer), with
 * the shielded pool at the end of each of `dates`. undefined when the store has
 * no zSide blocks, so the panel stays hidden on a store without zSide data.
 */
export function loadZside(
  dates: string[],
  stats: DrivechainStats[] = [],
  /** Bundles being voted on, from the L1 side; null when unknown. */
  voting: PendingWithdrawalView[] | null = null,
): ZsidePoolView | null | undefined {
  const blocks = all<{
    height: number;
    shield_delta_sats: number;
    main_time: number | null;
    coinbase_sats: number;
  }>("SELECT height, shield_delta_sats, main_time, coinbase_sats FROM zside_blocks ORDER BY height");
  if (blocks.length === 0) return undefined;
  const snap = get<{
    taken_at: number;
    sidechain_height: number;
    shielded_sats: number;
    transparent_sats: number;
    wealth_sats: number;
  }>("SELECT * FROM zside_snapshots ORDER BY taken_at DESC LIMIT 1");
  if (!snap) return null;
  // Days after the last read are unknown, not quiet: end the window there
  // rather than draw them as zero activity or an unchanged pool.
  const lastRead = utcDate(snap.taken_at);
  if (dates.length > 0 && lastRead < dates[dates.length - 1]) {
    dates = lastNDatesEnding(lastRead, dates.length);
  }
  const daily = dailyShielded(
    blocks.map((b) => ({
      height: b.height,
      shieldDeltaSats: b.shield_delta_sats,
      time: b.main_time,
    })),
    dates,
    utcDate,
  );
  const txs = all<{ height: number; balance_sats: number | null; actions: number }>(
    "SELECT height, balance_sats, actions FROM zside_txs",
  );
  const activityOn = (on: string[]) =>
    dailyActivity(
      blocks.map((b) => ({ height: b.height, time: b.main_time, coinbaseSats: b.coinbase_sats })),
      txs.map((t) => ({ height: t.height, balanceSats: t.balance_sats, actions: t.actions })),
      on,
      utcDate,
    );
  const days = activityOn(dates);
  // Both periods are always shown, whichever window the visitor picked.
  const lastDate = dates.at(-1) ?? lastRead;
  const shieldingTotals = shieldingTotalsOf(
    activityOn(lastNDatesEnding(lastDate, Math.max(...SHIELDING_PERIODS))),
  );
  // Mean spacing of the window's blocks, by their L1 anchor times.
  const inWindow = blocks
    .filter((b) => b.main_time != null && dates.includes(utcDate(b.main_time)))
    .map((b) => b.main_time!);
  const avgBlockSeconds =
    inWindow.length >= 2
      ? (Math.max(...inWindow) - Math.min(...inWindow)) / (inWindow.length - 1)
      : undefined;
  const state = <T,>(key: string): T | null => {
    const row = get<{ json: string }>("SELECT json FROM zside_state WHERE key = ?", key);
    return row ? (JSON.parse(row.json) as T) : null;
  };
  return {
    shieldedSats: snap.shielded_sats,
    transparentSats: snap.transparent_sats,
    wealthSats: snap.wealth_sats,
    sidechainHeight: snap.sidechain_height,
    checkedAt: snap.taken_at,
    series: dates.map((date, i) => ({ date, shieldedSats: daily[i] })),
    days,
    shieldingTotals,
    avgBlockSeconds,
    holdings: state<ZsideHoldings>("holdings"),
    withdrawals: state<ZsideWithdrawals>("withdrawals"),
    voting: voting?.filter((b) => b.slot === ZSIDE_SLOT) ?? null,
    l1: stats.find((s) => s.chain.slot === ZSIDE_SLOT) ?? null,
  };
}

/**
 * `windowDays` is the reporting window the visitor chose (7 or 30). It sets the
 * dates the series, totals and shares cover. Current balances, pending
 * proposals and the rolling 24h figure don't depend on it.
 */
export async function getStoredDashboardData(
  windowDays: number = DEFAULT_WINDOW_DAYS,
): Promise<DashboardData> {
  const tipRow = get<{
    tip: number | null;
    minHeight: number | null;
    scanned: number;
    firstTime: number | null;
    lastTime: number | null;
  }>(
    "SELECT MAX(height) AS tip, MIN(height) AS minHeight, COUNT(*) AS scanned, MIN(time) AS firstTime, MAX(time) AS lastTime FROM blocks",
  );
  const tipHeight = tipRow?.tip;
  const blocksScanned = tipRow?.scanned ?? 0;
  if (tipHeight == null || blocksScanned === 0 || tipRow?.lastTime == null) {
    throw new EmptyStoreError("no blocks indexed yet");
  }

  const network = (getMeta("network") ?? "ecx") as DashboardData["network"];

  // Reference point for the whole window is the latest indexed block time.
  const lastBlockTime = tipRow.lastTime;
  const refDate = utcDate(lastBlockTime);
  const firstDate = utcDate(tipRow.firstTime!);
  // Contiguous calendar window: at most the chosen window, and never longer than the
  // span actually covered (so a 3-day-old store doesn't render 27 empty days).
  const spanDays = daysBetween(firstDate, refDate) + 1;
  const shownDays = Math.max(1, Math.min(windowDays, spanDays));
  const dates = lastNDatesEnding(refDate, shownDays);
  const windowStart = dates[0];

  // Which slots are activated, and which proposals are pending, replayed from
  // the stored BIP 300 messages. That needs the store to reach back to the ECX
  // fork, where BIP 300 began; a shallower store can't see the votes that
  // activated a slot, so it falls back to the activation table in config.ts
  // and reports pending proposals as unknown.
  const storeFloor = tipRow.minHeight ?? Infinity;
  const { replay, activated } = loadActivation(tipHeight, storeFloor);
  const isActivatedAt = activationCheck(activated);
  // On-chain names for active slots — used only where config.ts has no entry.
  const declarations = new Map<number, Declaration>();
  for (const a of replay?.active.values() ?? []) {
    if (a.declaration) declarations.set(a.slot, a.declaration);
  }

  // Every commitment in the window (a few thousand rows at most), keeping only
  // those whose slot was activated at that height. A commitment for a slot
  // that isn't activated has no effect on L1 — the enforcer accepts any slot
  // number — so it counts toward none of the figures and its slot isn't listed.
  // (Usually a team testing before its vote passes.)
  const windowRows = all<{ height: number; slot: number; date: string; time: number; fee: number }>(
    `SELECT c.height AS height, c.slot AS slot,
            strftime('%Y-%m-%d', b.time, 'unixepoch') AS date,
            b.time AS time, COALESCE(c.fee_sats, 0) AS fee
     FROM commitments c
     JOIN blocks b ON b.height = c.height
     WHERE strftime('%Y-%m-%d', b.time, 'unixepoch') >= ?`,
    windowStart,
  );

  // Rolling 24h: fees on blocks newer than (latest block time − 24h), per slot.
  // (The window always covers the last 24h, so these rows are a subset.)
  const cutoff = lastBlockTime - DAY_SECONDS;
  const last24BySlot = new Map<number, number>();

  // slot -> date -> {bmm, fee} (all dates in the window are contiguous).
  const tally = new Map<number, Map<string, { bmm: number; fee: number }>>();
  for (const r of windowRows) {
    if (!isActivatedAt(r.slot, r.height)) continue;
    let byDate = tally.get(r.slot);
    if (!byDate) tally.set(r.slot, (byDate = new Map()));
    const day = byDate.get(r.date) ?? { bmm: 0, fee: 0 };
    day.bmm++;
    day.fee += r.fee;
    byDate.set(r.date, day);
    if (r.time > cutoff) last24BySlot.set(r.slot, (last24BySlot.get(r.slot) ?? 0) + r.fee);
  }

  // Rows come from the slots actually present in the window (plus any slot with
  // rolling-24h activity), NOT from a hardcoded registry. Iterating a fixed
  // slate silently dropped every slot missing from it — real indexed activity
  // vanished from the site. resolveDrivechains() supplies metadata, synthesizing
  // an entry for a slot we have no published name for.
  //
  // Activated slots are listed too, even with no BMM activity in the window:
  // an activated sidechain that isn't merge-mining yet can still hold coins.
  const activatedSlots = new Set(activated.map((c) => c.slot));
  const observedSlots = new Set<number>([
    ...tally.keys(),
    ...last24BySlot.keys(),
    ...activatedSlots,
  ]);

  // Treasury balances, replayed from every stored treasury event. A slot's
  // balance is only trustworthy if the store reaches back to its activation —
  // a store that starts later may have missed the deposits that created its
  // current treasury, so that slot reads as unknown (null), never as 0.
  const { ctips, history } = replayTreasuryHistory(
    all<TreasuryOutputRow>(
      `SELECT height, tx_index AS txIndex, txid, vout, slot, value_sats AS valueSats
       FROM treasury_outputs`,
    ),
    all<TreasurySpendRow>(
      "SELECT height, tx_index AS txIndex, txid, vout FROM treasury_spends",
    ),
    activated,
  );
  // Block times for the heights where a balance changed (few rows).
  const changeHeights = [...new Set([...history.values()].flat().map((c) => c.height))];
  const timeByHeight = new Map<number, number>(
    changeHeights.length === 0
      ? []
      : all<{ height: number; time: number }>(
          `SELECT height, time FROM blocks WHERE height IN (${changeHeights.map(() => "?").join(",")})`,
          ...changeHeights,
        ).map((r) => [r.height, r.time]),
  );
  const treasuryOf = (slot: number): number | null | undefined => {
    const chain = activated.find((c) => c.slot === slot);
    if (!chain) return undefined;
    if (storeFloor > chain.activationHeight) return null;
    return ctips.get(slot)?.valueSats ?? 0;
  };
  const stats: DrivechainStats[] = resolveDrivechains(observedSlots, declarations).map((chain) => {
    const byDate = tally.get(chain.slot);
    // End-of-day treasury balances and daily deposits/withdrawals, only where
    // the balance is known (a store that misses part of the history would
    // misread the first change it sees as one big deposit).
    const known = treasuryOf(chain.slot) != null;
    const changes = history.get(chain.slot) ?? [];
    const heightTime = (h: number) => timeByHeight.get(h);
    const balances = known
      ? dailyBalances(changes, heightTime, dates, utcDate)
      : undefined;
    const flows = known ? dailyFlows(changes, heightTime, dates, utcDate) : undefined;
    const series: FeePoint[] = dates.map((date, i) => ({
      date,
      bmmCount: byDate?.get(date)?.bmm ?? 0,
      feeSats: byDate?.get(date)?.fee ?? 0,
      ...(balances ? { treasurySats: balances[i] } : {}),
      ...(flows
        ? { depositSats: flows.deposits[i], withdrawalSats: flows.withdrawals[i] }
        : {}),
    }));
    const bmmCommitments = series.reduce((s, p) => s + p.bmmCount, 0);
    const totalFeesSats = series.reduce((s, p) => s + p.feeSats, 0);
    return {
      chain,
      totalFeesSats,
      feesLast24hSats: last24BySlot.get(chain.slot) ?? 0,
      bmmCommitments,
      bmmBidCount: 0,
      avgBidSats: 0,
      shareOfTotal: 0, // filled by finalizeStats
      series,
      activated: activatedSlots.has(chain.slot),
      treasurySats: treasuryOf(chain.slot),
    };
  });

  // Metric selection, per-chain share, and ranking — all from the same metric.
  const { metric, grandTotalFeesSats, grandTotalBmmCommitments } =
    finalizeStats(stats);

  const treasuries = stats
    .filter((r) => r.activated)
    .map((r) => r.treasurySats);
  const totalTreasurySats = treasuries.some((t) => t == null)
    ? null
    : treasuries.reduce<number>((sum, t) => sum + (t ?? 0), 0);

  return {
    network,
    metric,
    tipHeight,
    // Days actually covered: shorter than the chosen window while the store's
    // history is younger than it.
    windowDays: shownDays,
    blocksScanned,
    stats,
    grandTotalFeesSats,
    grandTotalBmmCommitments,
    lastBlockTime,
    activatedCount: activatedSlots.size,
    avgBlockSeconds: recentBlockSeconds(tipHeight, lastBlockTime, storeFloor),
    pendingProposals: replay
      ? replay.pending.map((p): PendingProposalView => {
          const occupant = p.replaces
            ? (KNOWN_DRIVECHAINS.find((c) => c.slot === p.slot)?.name ??
              p.replaces.declaration?.title ??
              `Slot ${p.slot}`)
            : null;
          return {
            slot: p.slot,
            name: p.declaration?.title ?? `Slot ${p.slot}`,
            description: p.declaration?.description ?? "",
            proposalHeight: p.proposalHeight,
            votes: p.votes,
            votesNeeded: p.threshold + 1,
            age: p.age,
            blocksLeft: p.maxAge - p.age,
            replaces: occupant,
          };
        })
      : null,
    totalTreasurySats,
    zside: loadZside(dates, stats, loadPendingWithdrawals(tipHeight, activated)),
    note:
      grandTotalBmmCommitments > 0 && grandTotalFeesSats === 0
        ? "No BMM bid in this window paid a fee, so the headline is commitment activity."
        : undefined,
  };
}
