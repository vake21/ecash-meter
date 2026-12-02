import type { ZsidePoolView } from "@/lib/types";
import { KNOWN_DRIVECHAINS } from "@/lib/config";
import DailyBars from "@/components/DailyBars";
import { axisCoinFormatter, formatCoins, formatInt, formatPct } from "@/lib/format";

// zSide is the one drivechain with a shielded pool, so its privacy split gets a
// panel of its own: the headline figures, a split bar, and the shielded pool
// at the end of each day. The colour is zSide's series colour from the shared
// palette (already validated on the dark surface); transparent coins are a
// neutral, so only the shielded side carries hue.
export const ZSIDE_COLOR = KNOWN_DRIVECHAINS.find((c) => c.slot === 98)?.color ?? "#008300";
export const NEUTRAL = "#737373";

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
  return (
    <>
      {/* donut beside the figures; the figures' swatches double as its legend */}
      <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-10">
        <SplitDonut shieldedSats={pool.shieldedSats} transparentSats={pool.transparentSats} />
        <dl className="grid w-full grid-cols-1 gap-4 sm:w-auto">
          <Figure label="Shielded" value={formatCoins(pool.shieldedSats, 4)} swatch={ZSIDE_COLOR} />
          <Figure label="Transparent" value={formatCoins(pool.transparentSats, 4)} swatch={NEUTRAL} />
          <Figure label="Total" value={formatCoins(total, 4)} />
        </dl>
      </div>
      <p className="mt-5 text-xs text-neutral-500">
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

/**
 * Shielded vs. transparent as a donut: zSide's colour for shielded, a neutral
 * for transparent, a 2px surface gap between the two arcs, and the shielded
 * share in the middle. Hover an arc for its exact amount. A sliver too small
 * to see is drawn at a minimum length so a non-zero side never vanishes.
 */
function SplitDonut({
  shieldedSats,
  transparentSats,
}: {
  shieldedSats: number;
  transparentSats: number;
}) {
  const total = shieldedSats + transparentSats;
  const share = total > 0 ? shieldedSats / total : 0;
  const R = 40;
  const STROKE = 14;
  const C = 2 * Math.PI * R;
  const both = shieldedSats > 0 && transparentSats > 0;
  const GAP = both ? 2 : 0;
  const MIN = 2; // shortest arc drawn, in viewBox units
  const shieldedLen = shieldedSats > 0 ? Math.max(share * C - GAP, MIN) : 0;
  const transparentLen = transparentSats > 0 ? Math.max(C - shieldedLen - 2 * GAP, MIN) : 0;
  const arcs = [
    {
      key: "shielded",
      len: shieldedLen,
      offset: 0,
      color: ZSIDE_COLOR,
      title: `Shielded — ${formatCoins(shieldedSats, 4)} (${formatPct(share, 1)})`,
    },
    {
      key: "transparent",
      len: transparentLen,
      offset: shieldedLen + GAP,
      color: NEUTRAL,
      title: `Transparent — ${formatCoins(transparentSats, 4)} (${formatPct(1 - share, 1)})`,
    },
  ].filter((a) => a.len > 0);

  return (
    <div className="relative h-44 w-44 shrink-0">
      <svg
        viewBox="0 0 100 100"
        className="h-full w-full -rotate-90"
        role="img"
        aria-label={`${formatPct(share, 1)} of zSide's coins are shielded, ${formatPct(1 - share, 1)} transparent`}
      >
        {total === 0 ? (
          <circle cx={50} cy={50} r={R} fill="none" stroke="#262626" strokeWidth={STROKE} />
        ) : (
          arcs.map((a) => (
            <circle
              key={a.key}
              cx={50}
              cy={50}
              r={R}
              fill="none"
              stroke={a.color}
              strokeWidth={STROKE}
              strokeDasharray={`${a.len} ${C - a.len}`}
              strokeDashoffset={-a.offset}
            >
              <title>{a.title}</title>
            </circle>
          ))
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-neutral-50">
          {formatPct(share, 1)}
        </span>
        <span className="text-xs text-neutral-500">shielded</span>
      </div>
    </div>
  );
}

export function Figure({
  label,
  value,
  swatch,
  sub,
}: {
  label: string;
  value: string;
  swatch?: string;
  sub?: string;
}) {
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
      {sub ? <dd className="mt-0.5 text-xs tabular-nums text-neutral-500">{sub}</dd> : null}
    </div>
  );
}

/** End-of-day shielded pool, one bar per day; hover a bar for its exact value. */
function ShieldedChart({ series }: { series: ZsidePoolView["series"] }) {
  const max = Math.max(0, ...series.map((p) => p.shieldedSats));
  return (
    <div className="mt-3">
      <DailyBars
        dates={series.map((p) => p.date)}
        up={[
          {
            key: "shielded",
            label: "Shielded",
            color: ZSIDE_COLOR,
            values: series.map((p) => p.shieldedSats),
          },
        ]}
        format={(v) => formatCoins(v, 4)}
        axisFormat={axisCoinFormatter(max / 4)}
        aria="ECX in zSide's shielded pool at the end of each day"
        caption="ECX shielded at the end of each day"
        emptyText="Nothing was shielded in this window."
      />
    </div>
  );
}
