// The /zside page's sections beyond the shielded/transparent split: shielding
// activity, chain activity, transparent coins, withdrawals, and zSide's figures
// on eCash L1. Server-rendered; every figure covers the chosen window unless it
// says otherwise.
//
// Colour: zSide's series colour marks the private side of anything (shielded,
// melt/cast pieces); a neutral marks the rest, so green consistently means
// "private" across the page.

import type { PendingWithdrawalView, ZsidePoolView } from "@/lib/types";
import type { ZsideHoldings, ZsideWithdrawals } from "@/lib/zside";
import DailyBars, { type BarSeries } from "@/components/DailyBars";
import FeeChart from "@/components/FeeChart";
import { Figure, NEUTRAL, ZSIDE_COLOR } from "@/components/ZsidePool";
import {
  axisCoinFormatter,
  feeFormatter,
  formatCoins,
  formatInt,
  formatPct,
} from "@/lib/format";

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel mt-6 rounded-2xl px-5 pb-6 pt-6 sm:px-6">
      <h3 className="text-base font-semibold tracking-tight text-neutral-100">{title}</h3>
      {note ? <p className="mt-1 text-xs text-neutral-500">{note}</p> : null}
      {children}
    </section>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="mb-3 text-sm font-medium text-neutral-300">{title}</h4>
      {children}
    </div>
  );
}

/** Seconds as "≈ 35 min" / "≈ 2.4 h". */
function formatSpacing(seconds: number): string {
  return seconds < 3600
    ? `≈ ${Math.max(1, Math.round(seconds / 60))} min`
    : `≈ ${(seconds / 3600).toFixed(1)} h`;
}

const countAxis = (v: number) => formatInt(Math.round(v));

// ── Shielding activity ──────────────────────────────────────────────────────

export function ShieldingActivity({ pool }: { pool: ZsidePoolView }) {
  const { days } = pool;
  const dates = days.map((d) => d.date);
  const inTotal = sum(days.map((d) => d.shieldInSats));
  const outTotal = sum(days.map((d) => d.shieldOutSats));
  const melt = sum(days.map((d) => d.meltSats));
  const cast = sum(days.map((d) => d.castSats));
  const max = Math.max(...days.map((d) => Math.max(d.shieldInSats, d.shieldOutSats)), 0);
  const up: BarSeries[] = [
    { key: "melt", label: "Melt / cast pieces (est.)", color: ZSIDE_COLOR, values: days.map((d) => d.meltSats) },
    { key: "shield", label: "Plain shield / unshield", color: NEUTRAL, values: days.map((d) => d.shieldInSats - d.meltSats) },
  ];
  const down: BarSeries[] = [
    { key: "melt", label: "Melt / cast pieces (est.)", color: ZSIDE_COLOR, values: days.map((d) => d.castSats) },
    { key: "shield", label: "Plain shield / unshield", color: NEUTRAL, values: days.map((d) => d.shieldOutSats - d.castSats) },
  ];
  return (
    <Panel
      title="Shielding activity"
      note="Coins moved into the shielded pool (above the line) and out of it (below) each day."
    >
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure label="Shielded" value={formatCoins(inTotal, 4)} />
        <Figure label="Unshielded" value={formatCoins(outTotal, 4)} />
        <Figure label="Melted (est.)" value={inTotal > 0 ? formatPct(melt / inTotal, 0) : "—"} />
        <Figure label="Cast (est.)" value={outTotal > 0 ? formatPct(cast / outTotal, 0) : "—"} />
      </dl>
      <div className="mt-5">
        <DailyBars
          dates={dates}
          up={up}
          down={down}
          format={(v) => formatCoins(v, 4)}
          axisFormat={axisCoinFormatter(max / 2)}
          aria="ECX shielded and unshielded on zSide each day, split into melt/cast pieces and plain moves"
          caption="ECX shielded (above the line) and unshielded (below) each day"
          emptyText="Nothing was shielded or unshielded in this window."
        />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-neutral-500">
        Melt and cast are zSide&apos;s private way to shield and unshield: the amount is
        split into power-of-two pieces sent on different days, each paying the same
        fixed fee. A piece is recognised by its size, so these shares are estimates — a
        plain shield of exactly a power-of-two amount looks the same.
      </p>
    </Panel>
  );
}

// ── Chain activity ──────────────────────────────────────────────────────────

export function ChainActivity({ pool }: { pool: ZsidePoolView }) {
  const { days } = pool;
  const dates = days.map((d) => d.date);
  const txs = sum(days.map((d) => d.txs));
  const shieldedTxs = sum(days.map((d) => d.shieldedTxs));
  const actions = sum(days.map((d) => d.actions));
  const blocks = sum(days.map((d) => d.blocks));
  const fees = sum(days.map((d) => d.feesSats));
  const maxFees = Math.max(0, ...days.map((d) => d.feesSats));
  const formatFee = feeFormatter(Math.max(fees, 1), (s) => formatCoins(s, 4));
  const formatAxisFee = feeFormatter(maxFees, axisCoinFormatter(maxFees / 4), (s) =>
    formatInt(Math.round(s)),
  );
  return (
    <Panel title="Chain activity" note="Transactions, Orchard actions, blocks and fees on zSide itself.">
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure
          label="Transactions"
          value={formatInt(txs)}
          sub={`${formatInt(shieldedTxs)} shielded`}
        />
        <Figure label="Orchard actions" value={formatInt(actions)} />
        <Figure
          label="zSide blocks"
          value={formatInt(blocks)}
          sub={pool.avgBlockSeconds ? `one every ${formatSpacing(pool.avgBlockSeconds)}` : undefined}
        />
        <Figure label="Fees claimed" value={fees > 0 ? formatFee(fees) : "—"} />
      </dl>
      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <ChartCard title="Transactions">
          <DailyBars
            dates={dates}
            up={[
              { key: "shielded", label: "Shielded", color: ZSIDE_COLOR, values: days.map((d) => d.shieldedTxs) },
              { key: "transparent", label: "Transparent only", color: NEUTRAL, values: days.map((d) => d.txs - d.shieldedTxs) },
            ]}
            format={(v) => `${formatInt(v)} transaction${v === 1 ? "" : "s"}`}
            axisFormat={countAxis}
            aria="zSide transactions per day, shielded and transparent-only"
            caption="Transactions per day (block rewards excluded)"
            emptyText="No transactions in this window."
          />
        </ChartCard>
        <ChartCard title="Orchard actions">
          <DailyBars
            dates={dates}
            up={[{ key: "actions", label: "Actions", color: ZSIDE_COLOR, values: days.map((d) => d.actions) }]}
            format={(v) => `${formatInt(v)} action${v === 1 ? "" : "s"}`}
            axisFormat={countAxis}
            aria="Orchard actions per day on zSide"
            caption="Orchard actions per day — each spends and creates one shielded note"
            emptyText="No shielded transactions in this window."
          />
        </ChartCard>
        <ChartCard title="Blocks">
          <DailyBars
            dates={dates}
            up={[{ key: "blocks", label: "Blocks", color: ZSIDE_COLOR, values: days.map((d) => d.blocks) }]}
            format={(v) => `${formatInt(v)} block${v === 1 ? "" : "s"}`}
            axisFormat={countAxis}
            aria="zSide blocks per day"
            caption="zSide blocks per day, dated by the L1 block each builds on"
            emptyText="No zSide blocks in this window."
          />
        </ChartCard>
        <ChartCard title="Fees claimed">
          <DailyBars
            dates={dates}
            up={[{ key: "fees", label: "Fees", color: ZSIDE_COLOR, values: days.map((d) => d.feesSats) }]}
            format={(v) => feeFormatter(maxFees, (s) => formatCoins(s, 8))(v)}
            axisFormat={formatAxisFee}
            aria="Fees claimed by zSide block producers per day"
            caption="Transaction fees zSide block producers paid themselves each day"
            emptyText="No fees were claimed in this window."
          />
        </ChartCard>
      </div>
    </Panel>
  );
}

// ── Transparent coins ───────────────────────────────────────────────────────

export function TransparentCoins({
  holdings,
  transparentSats,
}: {
  holdings: ZsideHoldings | null;
  transparentSats: number;
}) {
  if (!holdings) return null;
  const rows = [
    { key: "deposit", label: "Deposits not yet moved", ...holdings.origins.deposit },
    { key: "payment", label: "Received in payments", ...holdings.origins.payment },
    { key: "reward", label: "Block rewards (fees)", ...holdings.origins.reward },
  ];
  const total = Math.max(transparentSats, 1);
  return (
    <Panel
      title="Transparent coins"
      note="Where zSide's visible coins came from and how they're spread — current, not windowed."
    >
      <ul className="mt-4 space-y-3">
        {rows.map((r) => (
          <li key={r.key}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="text-neutral-300">{r.label}</span>
              <span className="tabular-nums text-neutral-100">
                {formatCoins(r.sats, 4)}
                <span className="text-neutral-500">
                  {" "}
                  · {formatPct(r.sats / total, 1)} · {formatInt(r.count)} coin{r.count === 1 ? "" : "s"}
                </span>
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${r.sats > 0 ? Math.max((r.sats / total) * 100, 1) : 0}%`,
                  backgroundColor: NEUTRAL,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Figure label="Addresses holding coins" value={formatInt(holdings.addresses)} />
        <Figure
          label="Largest address"
          value={formatPct(holdings.largestSats / total, 1)}
          sub={formatCoins(holdings.largestSats, 4)}
        />
        <Figure
          label="10 largest addresses"
          value={formatPct(holdings.top10Sats / total, 1)}
          sub={formatCoins(holdings.top10Sats, 4)}
        />
      </dl>
      <p className="mt-3 text-xs text-neutral-500">
        Shares are of transparent coins only. One person can use many addresses, so
        this is an upper bound on how spread out holdings are.
      </p>
    </Panel>
  );
}

// ── Withdrawals ─────────────────────────────────────────────────────────────

export function Withdrawals({
  withdrawals,
  voting,
}: {
  withdrawals: ZsideWithdrawals | null;
  /** Bundles being voted on, from the L1 side; null when unknown. */
  voting: PendingWithdrawalView[] | null;
}) {
  // Votes come from L1 and contents from zSide, read a few minutes apart: a
  // bundle just proposed can have votes before its contents are known.
  const contents = new Map((withdrawals?.votingBundles ?? []).map((b) => [b.m6id, b]));
  return (
    <Panel
      title="Withdrawal bundles being voted on"
      note="Withdrawals to eCash are grouped into bundles, which L1 miners vote on before they are paid. Amounts include the L1 fee."
    >
      {voting == null || voting.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-400">
          {voting == null ? "Not known right now." : "None right now."}
        </p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-neutral-500">
              <th className="py-2 pr-4 font-medium">Amount</th>
              <th className="py-2 pr-4 font-medium">Bundle ID</th>
              <th className="w-1/2 py-2 font-medium">Votes</th>
            </tr>
          </thead>
          <tbody>
            {[...voting]
              .sort((a, b) => b.votes - a.votes || a.proposalHeight - b.proposalHeight)
              .map((b) => {
                const inside = contents.get(b.m6id);
                const progress = Math.min(b.votes / b.votesNeeded, 1);
                return (
                  <tr key={b.m6id} className="border-t border-white/[0.06]">
                    <td className="whitespace-nowrap py-3 pr-4 font-medium tabular-nums text-neutral-100">
                      {inside ? formatCoins(inside.sats, 4) : "Not read yet"}
                    </td>
                    <td
                      className="whitespace-nowrap py-3 pr-4 font-mono text-xs text-neutral-400"
                      title={`Bundle ${b.m6id}`}
                    >
                      {b.m6id.slice(0, 10)}…
                    </td>
                    <td className="py-3">
                      <div className="tabular-nums text-neutral-100">
                        {formatInt(b.votes)}
                        <span className="text-neutral-500"> / {formatInt(b.votesNeeded)}</span>
                      </div>
                      <div
                        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-800"
                        role="img"
                        aria-label={`${formatPct(progress, 0)} of the votes needed`}
                      >
                        <span
                          className="block h-full rounded-full bg-white"
                          style={{ width: `${Math.max(progress * 100, 2)}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

// ── On eCash L1 ─────────────────────────────────────────────────────────────

export function OnL1({ pool, windowDays }: { pool: ZsidePoolView; windowDays: number }) {
  const l1 = pool.l1;
  return (
    <Panel
      title="On eCash (L1)"
      note="zSide as the main chain sees it: blind-merged-mining, fees paid to L1 miners, and its treasury."
    >
      {!l1 ? (
        <p className="mt-3 text-sm text-neutral-400">
          zSide has no L1 figures in the indexed history yet.
        </p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Figure label="BMM blocks" value={formatInt(l1.bmmCommitments)} />
            <Figure
              label="Fees to L1"
              value={l1.totalFeesSats > 0 ? feeFormatter(l1.totalFeesSats, (s) => formatCoins(s, 4))(l1.totalFeesSats) : "—"}
            />
            <Figure label="Share of all fees" value={formatPct(l1.shareOfTotal, 1)} />
            <Figure
              label="Treasury (ECX held)"
              value={
                l1.treasurySats == null
                  ? l1.treasurySats === null
                    ? "unknown"
                    : "—"
                  : formatCoins(l1.treasurySats, 4)
              }
            />
          </dl>
          <div className="mt-6 grid gap-8 lg:grid-cols-2">
            <ChartCard title="BMM blocks">
              <FeeChart stats={[l1]} windowDays={windowDays} metric="bmm" showLegend={false} />
            </ChartCard>
            <ChartCard title="Fees to L1">
              <FeeChart stats={[l1]} windowDays={windowDays} metric="fees" showLegend={false} />
            </ChartCard>
            {l1.treasurySats !== undefined ? (
              <>
                <ChartCard title="ECX held">
                  <FeeChart stats={[l1]} windowDays={windowDays} metric="treasury" showLegend={false} />
                </ChartCard>
                <ChartCard title="Deposits and withdrawals">
                  <FeeChart stats={[l1]} windowDays={windowDays} metric="flows" showLegend={false} />
                </ChartCard>
              </>
            ) : null}
          </div>
        </>
      )}
    </Panel>
  );
}
