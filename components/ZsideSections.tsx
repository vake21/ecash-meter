// The /zside page's sections beyond the shielded/transparent split: shielding
// activity, chain activity, withdrawals, and zSide's figures on eCash L1.
// Server-rendered. The activity tables always show 7 and 30 days; the L1
// figures follow the chosen window.

import type { PendingWithdrawalView, ZsidePoolView } from "@/lib/types";
import type { ZsideTotals, ZsideWithdrawals } from "@/lib/zside";
import FeeChart from "@/components/FeeChart";
import { Figure } from "@/components/ZsidePool";
import {
  feeFormatter,
  formatCoins,
  formatInt,
  formatPct,
} from "@/lib/format";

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

/** Rows of zSide activity, one column per period (7 and 30 days). */
function PeriodTable({
  totals,
  rows,
}: {
  totals: ZsideTotals[];
  rows: { label: string; value: (t: ZsideTotals) => string }[];
}) {
  return (
    <table className="mt-4 w-full text-sm">
      <thead>
        <tr className="text-[11px] uppercase tracking-[0.08em] text-neutral-500">
          <th className="py-2 pr-4 text-left font-medium">
            <span className="sr-only">Figure</span>
          </th>
          {totals.map((t) => (
            <th key={t.days} className="w-1/3 py-2 pl-4 text-right font-medium">
              {t.days} days
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t border-white/[0.06]">
            <th scope="row" className="py-3 pr-4 text-left font-normal text-neutral-400">
              {r.label}
            </th>
            {totals.map((t) => (
              <td
                key={t.days}
                className="whitespace-nowrap py-3 pl-4 text-right font-medium tabular-nums text-neutral-100"
              >
                {r.value(t)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── Shielding activity ──────────────────────────────────────────────────────

export function ShieldingActivity({ pool }: { pool: ZsidePoolView }) {
  return (
    <Panel
      title="Shielding activity"
      note="Coins moved into the shielded pool (shielded) and out of it (unshielded). Melted is part of shielded, and cast is part of unshielded."
    >
      <PeriodTable
        totals={pool.totals}
        rows={[
          { label: "Shielded", value: (t) => formatCoins(t.shieldInSats, 4) },
          { label: "Unshielded", value: (t) => formatCoins(t.shieldOutSats, 4) },
          { label: "Melted (est.)", value: (t) => formatCoins(t.meltSats, 4) },
          { label: "Cast (est.)", value: (t) => formatCoins(t.castSats, 4) },
        ]}
      />
      <p className="mt-3 text-xs leading-relaxed text-neutral-500">
        Melt and cast are zSide&apos;s private way to shield and unshield: the amount is
        split into power-of-two pieces sent on different days, each paying the same
        fixed fee. A piece is recognised by its size, so these amounts are estimates — a
        plain shield of exactly a power-of-two amount looks the same.
      </p>
    </Panel>
  );
}

// ── Chain activity ──────────────────────────────────────────────────────────

export function ChainActivity({ pool }: { pool: ZsidePoolView }) {
  const formatFee = feeFormatter(Math.max(...pool.totals.map((t) => t.feesSats)), (s) =>
    formatCoins(s, 4),
  );
  return (
    <Panel
      title="Chain activity"
      note="Shielded transactions use the shielded pool, including moving coins into or out of it. Unshielded ones use only transparent coins."
    >
      <PeriodTable
        totals={pool.totals}
        rows={[
          { label: "Shielded transactions", value: (t) => formatInt(t.shieldedTxs) },
          { label: "Unshielded transactions", value: (t) => formatInt(t.txs - t.shieldedTxs) },
          { label: "Orchard actions", value: (t) => formatInt(t.actions) },
          { label: "zSide blocks", value: (t) => formatInt(t.blocks) },
          { label: "Fees claimed", value: (t) => formatFee(t.feesSats) },
        ]}
      />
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
