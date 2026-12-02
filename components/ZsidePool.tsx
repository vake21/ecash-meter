import type { ZsidePoolView } from "@/lib/types";
import { KNOWN_DRIVECHAINS, SATS_PER_COIN } from "@/lib/config";
import { formatCoins, formatCoinsCompact, formatInt, formatPct } from "@/lib/format";

// zSide is the one drivechain with a shielded pool, so its privacy split gets a
// panel of its own: the headline figures, a split bar, and the shielded pool
// at the end of each day. The colour is zSide's series colour from the shared
// palette (already validated on the dark surface); transparent coins are a
// neutral, so only the shielded side carries hue.
const ZSIDE_COLOR = KNOWN_DRIVECHAINS.find((c) => c.slot === 98)?.color ?? "#008300";
const NEUTRAL = "#525252";

export default function ZsidePool({ pool }: { pool: ZsidePoolView | null }) {
  return (
    <section className="panel rounded-2xl px-5 pb-6 pt-6 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-base font-semibold tracking-tight text-neutral-100">
          Shielded vs. transparent
        </h3>
        {pool ? (
          <p className="text-xs tabular-nums text-neutral-500">
            as of zSide block #{formatInt(pool.sidechainHeight)} · checked{" "}
            {new Date(pool.checkedAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC
          </p>
        ) : null}
      </div>
      {pool === null ? (
        <p className="pt-3 text-sm text-neutral-400">
          zSide blocks are indexed, but its totals haven&apos;t been read yet.
        </p>
      ) : (
        <PoolBody pool={pool} />
      )}
    </section>
  );
}

function PoolBody({ pool }: { pool: ZsidePoolView }) {
  const total = pool.shieldedSats + pool.transparentSats;
  const share = total > 0 ? pool.shieldedSats / total : 0;
  return (
    <>
      <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Figure label="Shielded" value={formatCoins(pool.shieldedSats, 4)} swatch={ZSIDE_COLOR} />
        <Figure label="Transparent" value={formatCoins(pool.transparentSats, 4)} swatch={NEUTRAL} />
        <Figure label="Share shielded" value={formatPct(share, 1)} />
      </dl>

      {/* split bar: shielded vs transparent, 2px surface gap between the fills */}
      <div
        className="mt-4 flex h-2 w-full gap-[2px] overflow-hidden rounded-full"
        role="img"
        aria-label={`${formatPct(share, 1)} of zSide's coins are shielded`}
      >
        {pool.shieldedSats > 0 ? (
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.max(share * 100, 1)}%`, backgroundColor: ZSIDE_COLOR }}
          />
        ) : null}
        {pool.transparentSats > 0 ? (
          <span className="block h-full flex-1 rounded-full" style={{ backgroundColor: NEUTRAL }} />
        ) : null}
      </div>
      <p className="mt-2 text-xs text-neutral-500">
        Shielded coins sit in zSide&apos;s Orchard pool, where amounts and owners are
        hidden; transparent coins are ordinary, visible outputs.
        {pool.wealthSats !== total
          ? ` The node reports ${formatCoins(pool.wealthSats, 4)} pegged in; the difference is unclaimed fees or withdrawals in flight.`
          : ""}
      </p>

      <h4 className="mt-6 text-sm font-medium text-neutral-300">Shielded pool</h4>
      <ShieldedChart series={pool.series} />
    </>
  );
}

function Figure({ label, value, swatch }: { label: string; value: string; swatch?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-xs text-neutral-500">
        {swatch ? (
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-[2px]"
            style={{ backgroundColor: swatch }}
          />
        ) : null}
        {label}
      </dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-neutral-100">
        {value}
      </dd>
    </div>
  );
}

// Geometry matches FeeChart (same viewBox units, gutter and type size) so the
// charts read as one system.
const W = 520;
const H = 200;
const FONT = 11;
const padL = 4;
const padR = 58;
const padT = 8;
const padB = 22;
const plotW = W - padL - padR;
const plotH = H - padT - padB;
const BAR_GAP = 2;

/** End-of-day shielded pool, one bar per day; hover a bar for its exact value. */
function ShieldedChart({ series }: { series: ZsidePoolView["series"] }) {
  const n = series.length;
  const max = Math.max(0, ...series.map((p) => p.shieldedSats));
  if (n === 0 || max === 0) {
    return (
      <div className="mt-3 w-full rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-8 text-center">
        <p className="text-sm text-neutral-400">Nothing was shielded in this window.</p>
      </div>
    );
  }
  const toH = (v: number) => (v / max) * plotH;
  const barW = plotW / n - BAR_GAP;
  const axis = axisFormatter(max / 4);
  return (
    <div className="mt-3 w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="ECX in zSide's shielded pool at the end of each day"
      >
        {[0.25, 0.5, 0.75, 1].map((f) => {
          const y = padT + plotH - toH(max * f);
          return (
            <g key={f}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#262626" strokeWidth={1} />
              <text
                x={W - 2}
                y={y + 3}
                textAnchor="end"
                className="fill-neutral-500"
                fontSize={FONT}
              >
                {axis(max * f)}
              </text>
            </g>
          );
        })}
        {series.map((p, i) => {
          if (p.shieldedSats <= 0) return null;
          const h = Math.max(toH(p.shieldedSats), 0.75);
          const x = padL + i * (plotW / n) + BAR_GAP / 2;
          return (
            <g key={p.date}>
              {/* full-height hit target, larger than the bar */}
              <rect x={x} y={padT} width={barW} height={plotH} fill="transparent">
                <title>{`${p.date} — ${formatCoins(p.shieldedSats, 4)} shielded`}</title>
              </rect>
              <rect
                x={x}
                y={padT + plotH - h}
                width={barW}
                height={h}
                rx={Math.min(1.5, h / 2)}
                fill={ZSIDE_COLOR}
                pointerEvents="none"
              />
            </g>
          );
        })}
        {[...new Set([0, Math.floor(n / 2), n - 1])].map((i) => {
          const first = i === 0 && n > 1;
          const x = first ? padL : padL + i * (plotW / n) + barW / 2;
          return (
            <text
              key={i}
              x={x}
              y={H - 6}
              textAnchor={first ? "start" : "middle"}
              className="fill-neutral-500"
              fontSize={FONT}
            >
              {series[i].date.slice(5)}
            </text>
          );
        })}
      </svg>
      <p className="mt-2 text-xs text-neutral-500">ECX shielded at the end of each day</p>
    </div>
  );
}

/** Axis ticks `stepSats` apart: compact above 1 ECX per step, else enough decimals to differ. */
function axisFormatter(stepSats: number): (sats: number) => string {
  const step = stepSats / SATS_PER_COIN;
  if (step >= 1) return formatCoinsCompact;
  const decimals = Math.min(8, Math.max(2, Math.ceil(-Math.log10(step)) + 1));
  return (sats) => formatCoins(sats, decimals);
}
