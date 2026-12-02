// A small stacked daily bar chart for single-chain pages (e.g. /zside): one bar
// per day, series stacked upward, optional series stacked downward from a zero
// line (e.g. value leaving a pool). Same geometry, type size and gutters as
// FeeChart so the charts read as one system. Pure SVG, server-rendered; hover a
// day for a tooltip listing its values (components/ChartHover). With two or
// more series a legend names them, so
// identity never rests on colour alone.

import ChartHover, { type HoverDay } from "@/components/ChartHover";

export interface BarSeries {
  key: string;
  label: string;
  color: string;
  /** One value per date, ≥ 0. */
  values: number[];
}

interface Props {
  dates: string[];
  up: BarSeries[];
  down?: BarSeries[];
  /** Exact value for tooltips. */
  format: (v: number) => string;
  /** Short value for the axis gutter. */
  axisFormat: (v: number) => string;
  aria: string;
  caption: string;
  emptyText: string;
}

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
const SEG_GAP = 2;
const SEG_RADIUS = 1.5;

export default function DailyBars({
  dates,
  up,
  down = [],
  format,
  axisFormat,
  aria,
  caption,
  emptyText,
}: Props) {
  const n = dates.length;
  const dayTotal = (series: BarSeries[], i: number) =>
    series.reduce((s, x) => s + Math.max(0, x.values[i] ?? 0), 0);
  const maxUp = Math.max(0, ...dates.map((_, i) => dayTotal(up, i)));
  const maxDown = Math.max(0, ...dates.map((_, i) => dayTotal(down, i)));

  if (n === 0 || maxUp + maxDown === 0) {
    return (
      <div className="w-full rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-8 text-center">
        <p className="text-sm text-neutral-400">{emptyText}</p>
      </div>
    );
  }

  const range = maxUp + maxDown;
  const zeroY = padT + plotH * (maxUp / range);
  const toH = (v: number) => (v / range) * plotH;
  const barW = plotW / n - BAR_GAP;

  const grid: { key: string; v: number; y: number; zero?: boolean }[] =
    maxDown === 0
      ? [0.25, 0.5, 0.75, 1].map((f) => ({ key: `u${f}`, v: maxUp * f, y: zeroY - toH(maxUp * f) }))
      : [
          ...(maxUp > 0
            ? [0.5, 1].map((f) => ({ key: `u${f}`, v: maxUp * f, y: zeroY - toH(maxUp * f) }))
            : []),
          { key: "zero", v: 0, y: zeroY, zero: true },
          ...[0.5, 1].map((f) => ({ key: `d${f}`, v: maxDown * f, y: zeroY + toH(maxDown * f) })),
        ];

  const allSeries = [...up, ...down.filter((d) => !up.some((u) => u.key === d.key))];
  const legend = allSeries.filter(
    (s, i, arr) => arr.findIndex((x) => x.label === s.label && x.color === s.color) === i,
  );

  return (
    <div className="w-full">
      <ChartHover>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={aria}>
          {grid.map((g) => (
            <g key={g.key}>
              <line
                x1={padL}
                x2={W - padR}
                y1={g.y}
                y2={g.y}
                stroke={g.zero ? "#525252" : "#262626"}
                strokeWidth={1}
              />
              <text x={W - 2} y={g.y + 3} textAnchor="end" className="fill-neutral-500" fontSize={FONT}>
                {g.zero ? "0" : (g.key.startsWith("d") ? "−" : "") + axisFormat(g.v)}
              </text>
            </g>
          ))}

          {dates.map((date, i) => {
            const x = padL + i * (plotW / n) + BAR_GAP / 2;
            let yUp = zeroY;
            let yDown = zeroY;
            const hover: HoverDay = {
              date,
              rows: [
                ...[...up].reverse().flatMap((ser) => {
                  const v = ser.values[i] ?? 0;
                  return v > 0 ? [{ k: `u${ser.key}`, name: ser.label, color: ser.color, value: format(v) }] : [];
                }),
                ...down.flatMap((ser) => {
                  const v = ser.values[i] ?? 0;
                  return v > 0
                    ? [{ k: `d${ser.key}`, name: `${ser.label} (out)`, color: ser.color, value: format(v) }]
                    : [];
                }),
              ],
            };
            if (down.length === 0 && hover.rows.length > 1) hover.total = format(dayTotal(up, i));
            return (
              <g key={date} data-day={JSON.stringify(hover)}>
                <rect x={x - BAR_GAP / 2} y={padT} width={plotW / n} height={plotH} fill="transparent" />
                {up.map((s) => {
                  const v = s.values[i] ?? 0;
                  if (v <= 0) return null;
                  const h = toH(v);
                  yUp -= h;
                  const drawH = Math.max(h - SEG_GAP, 0.75);
                  const y = Math.min(yUp, yUp + h - drawH);
                  return (
                    <rect
                      key={`u${s.key}`}
                      data-key={`u${s.key}`}
                      x={x}
                      y={y}
                      width={barW}
                      height={drawH}
                      rx={Math.min(SEG_RADIUS, drawH / 2)}
                      fill={s.color}
                    />
                  );
                })}
                {down.map((s) => {
                  const v = s.values[i] ?? 0;
                  if (v <= 0) return null;
                  const h = toH(v);
                  const drawH = Math.max(h - SEG_GAP, 0.75);
                  const y = Math.max(yDown, yDown + h - drawH);
                  yDown += h;
                  return (
                    <rect
                      key={`d${s.key}`}
                      data-key={`d${s.key}`}
                      x={x}
                      y={y}
                      width={barW}
                      height={drawH}
                      rx={Math.min(SEG_RADIUS, drawH / 2)}
                      fill={s.color}
                    />
                  );
                })}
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
                {dates[i].slice(5)}
              </text>
            );
          })}
        </svg>
      </ChartHover>

      {legend.length >= 2 ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          {legend.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 text-xs text-neutral-400">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: s.color }}
              />
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs text-neutral-500">{caption}</p>
    </div>
  );
}
