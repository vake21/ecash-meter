"use client";

// Hover layer for the server-rendered charts (FeeChart, DailyBars, DailyLine). The
// chart SVG stays server-rendered; this wrapper only listens for the pointer.
//
// Each day's bar is a <g data-day='{"date":…,"rows":[…]}'> holding a full-height
// transparent hit area plus its segments, each segment tagged data-key. Pointing
// anywhere in a day's column (not just on a thin sliver) opens a tooltip listing
// every series in that bar, top of the stack first, with the one under the
// pointer highlighted; the other days dim so the column stands out. Works with
// a mouse and with a tap on touch screens.

import { useCallback, useRef, useState } from "react";

export interface HoverRow {
  /** Matches the segment's data-key. */
  k: string;
  name: string;
  color: string;
  value: string;
}

export interface HoverDay {
  date: string;
  rows: HoverRow[];
  /** Optional total line, for stacks of several series. */
  total?: string;
}

interface State {
  day: HoverDay;
  key: string | null;
  x: number;
  y: number;
  width: number;
}

const OFFSET = 14;

export default function ChartHover({ children }: { children: React.ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const parsed = useRef(new WeakMap<Element, HoverDay>());
  const last = useRef<{ day: Element | null; key: string | null }>({ day: null, key: null });
  const [state, setState] = useState<State | null>(null);

  // Dim everything outside the hovered day, and soften the day's other
  // segments when one is under the pointer. Direct style writes: a chart has
  // at most a few hundred segments, and this avoids re-rendering the SVG.
  const highlight = useCallback((day: Element | null, key: string | null) => {
    const svg = wrap.current?.querySelector("svg");
    if (!svg) return;
    svg.querySelectorAll<SVGGElement>("g[data-day]").forEach((g) => {
      g.querySelectorAll<SVGElement>("[data-key]").forEach((seg) => {
        seg.style.transition = "opacity 120ms";
        seg.style.opacity =
          day == null
            ? ""
            : g !== day
              ? "0.3"
              : key == null || seg.dataset.key === key
                ? ""
                : "0.55";
      });
    });
  }, []);

  const clear = useCallback(() => {
    if (last.current.day) highlight(null, null);
    last.current = { day: null, key: null };
    setState(null);
  }, [highlight]);

  const track = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as Element;
      const dayEl = target.closest("g[data-day]");
      const box = wrap.current?.getBoundingClientRect();
      if (!dayEl || !box) {
        clear();
        return;
      }
      let day = parsed.current.get(dayEl);
      if (!day) {
        day = JSON.parse(dayEl.getAttribute("data-day") ?? "{}") as HoverDay;
        parsed.current.set(dayEl, day);
      }
      const key = target.getAttribute("data-key");
      if (dayEl !== last.current.day || key !== last.current.key) {
        highlight(dayEl, key);
        last.current = { day: dayEl, key };
      }
      setState({ day, key, x: e.clientX - box.left, y: e.clientY - box.top, width: box.width });
    },
    [clear, highlight],
  );

  // Keep the tooltip inside the chart: open to the left of the pointer on the
  // right half, and below it near the top.
  const flipX = state != null && state.x > state.width / 2;
  const below = state != null && state.y < 90;

  return (
    <div
      ref={wrap}
      className="relative"
      onPointerMove={track}
      onPointerDown={track}
      onPointerLeave={clear}
    >
      {children}
      {state ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-20 w-max min-w-[11rem] max-w-[20rem] rounded-lg bg-neutral-900/95 px-3 py-2.5 text-xs shadow-xl ring-1 ring-white/15 backdrop-blur-sm"
          style={{
            left: state.x + (flipX ? -OFFSET : OFFSET),
            top: state.y + (below ? OFFSET : -OFFSET),
            transform: `translate(${flipX ? "-100%" : "0"}, ${below ? "0" : "-100%"})`,
          }}
        >
          <div className="mb-1.5 font-medium tabular-nums text-neutral-300">{state.day.date}</div>
          {state.day.rows.length === 0 ? (
            <div className="text-neutral-500">Nothing this day</div>
          ) : (
            <ul className="space-y-1">
              {state.day.rows.map((r) => {
                const active = r.k === state.key;
                return (
                  <li
                    key={r.k}
                    className={`flex items-center justify-between gap-4 ${
                      active ? "font-semibold text-neutral-50" : "text-neutral-400"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: r.color }}
                      />
                      <span className="whitespace-nowrap">{r.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{r.value}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {state.day.total ? (
            <div className="mt-1.5 flex justify-between gap-3 border-t border-white/10 pt-1.5 text-neutral-300">
              <span>Total</span>
              <span className="tabular-nums">{state.day.total}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
