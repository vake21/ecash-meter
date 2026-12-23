// One daily series as a line, for a running level (e.g. the size of a pool)
// rather than a per-day amount, which DailyBars draws. Same geometry, type size
// and gutters as DailyBars. Pure SVG, server-rendered; pointing anywhere in a
// day's column marks it on the line and opens a tooltip (components/ChartHover).
// The axis starts at zero, so the line's height reads as the size of the level.

import ChartHover, { type HoverDay } from "@/components/ChartHover";

interface Props {
  dates: string[];
  /** One value per date, ≥ 0. */
  values: number[];
  label: string;
  color: string;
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
const padL = 6;
const padR = 58;
const padT = 8;
const padB = 22;
const plotW = W - padL - padR;
const plotH = H - padT - padB;
const baseY = padT + plotH;

export default function DailyLine({
  dates,
  values,
  label,
  color,
  format,
  axisFormat,
  aria,
  caption,
  emptyText,
}: Props) {
  const n = dates.length;
  const max = Math.max(0, ...values);
  if (n === 0 || max === 0) {
    return (
      <div className="w-full rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-8 text-center">
        <p className="text-sm text-neutral-400">{emptyText}</p>
      </div>
    );
  }

  const step = n > 1 ? plotW / (n - 1) : 0;
  const points = dates.map((date, i) => ({
    date,
    value: values[i] ?? 0,
    x: n > 1 ? padL + i * step : padL + plotW / 2,
    y: baseY - ((values[i] ?? 0) / max) * plotH,
  }));
  const first = points[0];
  const last = points[n - 1];
  const line = points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" L");

  return (
    <div className="w-full">
      <ChartHover>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={aria}>
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = baseY - f * plotH;
            return (
              <g key={f}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={y}
                  y2={y}
                  stroke={f === 0 ? "#525252" : "#262626"}
                  strokeWidth={1}
                />
                <text x={W - 2} y={y + 3} textAnchor="end" className="fill-neutral-500" fontSize={FONT}>
                  {f === 0 ? "0" : axisFormat(max * f)}
                </text>
              </g>
            );
          })}

          {n > 1 ? (
            <>
              <path
                d={`M${first.x.toFixed(2)},${baseY} L${line} L${last.x.toFixed(2)},${baseY} Z`}
                fill={color}
                fillOpacity={0.12}
              />
              <path
                d={`M${line}`}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          ) : null}
          <circle cx={last.x} cy={last.y} r={4} fill={color} />

          {points.map((p) => {
            const hover: HoverDay = {
              date: p.date,
              rows: [{ k: "value", name: label, color, value: format(p.value) }],
            };
            const left = n > 1 ? Math.max(p.x - step / 2, 0) : padL;
            const right = n > 1 ? Math.min(p.x + step / 2, padL + plotW + 6) : padL + plotW;
            return (
              <g key={p.date} data-day={JSON.stringify(hover)} className="group">
                <rect x={left} y={padT} width={right - left} height={plotH} fill="transparent" />
                <g className="pointer-events-none opacity-0 group-hover:opacity-100">
                  <line x1={p.x} x2={p.x} y1={padT} y2={baseY} stroke="#737373" strokeWidth={1} />
                  <circle cx={p.x} cy={p.y} r={4} fill={color} stroke="#fafafa" strokeWidth={1.5} />
                </g>
              </g>
            );
          })}

          {[...new Set([0, Math.floor((n - 1) / 2), n - 1])].map((i) => (
            <text
              key={i}
              x={i === 0 && n > 1 ? 0 : points[i].x}
              y={H - 6}
              textAnchor={i === 0 && n > 1 ? "start" : "middle"}
              className="fill-neutral-500"
              fontSize={FONT}
            >
              {dates[i].slice(5)}
            </text>
          ))}
        </svg>
      </ChartHover>
      <p className="mt-2 text-xs text-neutral-500">{caption}</p>
    </div>
  );
}
