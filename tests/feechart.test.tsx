// Fix #3 — FeeChart must not crash when there are blocks but no commitments.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FeeChart from "../components/FeeChart";
import type { DrivechainStats, FeePoint } from "../lib/types";

function statWith(slot: number, series: FeePoint[]): DrivechainStats {
  return {
    chain: { slot, name: `C${slot}`, ticker: "C", description: "", color: "#3b82f6" },
    totalFeesSats: 0,
    feesLast24hSats: 0,
    bmmCommitments: 0,
    bmmBidCount: 0,
    avgBidSats: 0,
    shareOfTotal: 0,
    series,
  };
}
const render = (stats: DrivechainStats[], windowDays: number) =>
  renderToStaticMarkup(
    React.createElement(FeeChart, { stats, windowDays, metric: "bmm" as const }),
  );

test("non-empty stats with empty series renders the empty state without throwing", () => {
  // 8 chains, all with empty series (blocks indexed, zero commitments).
  const stats = [2, 4, 9, 13, 24, 98, 99, 255].map((s) => statWith(s, []));
  let html = "";
  assert.doesNotThrow(() => {
    html = render(stats, 30);
  });
  assert.match(html, /No BMM commitments were found/);
  assert.doesNotMatch(html, /<svg/); // no chart geometry attempted
});

test("completely empty stats array also renders the empty state", () => {
  const html = render([], 30);
  assert.match(html, /No BMM commitments were found/);
});

test("a zero-filled window (dates present, all values 0) shows the empty state", () => {
  // The #4 store rework zero-fills the calendar window, so with no commitments
  // the series is non-empty but every value is 0 → still the empty state.
  const zeros: FeePoint[] = [
    { date: "2026-07-20", bmmCount: 0, feeSats: 0 },
    { date: "2026-07-21", bmmCount: 0, feeSats: 0 },
  ];
  const stats = [2, 4].map((s) => statWith(s, zeros));
  const html = render(stats, 2);
  assert.match(html, /No BMM commitments were found/);
  assert.doesNotMatch(html, /<svg/);
});

test("a populated series renders the chart (svg), not the empty state", () => {
  const series: FeePoint[] = [
    { date: "2026-07-20", bmmCount: 3, feeSats: 0 },
    { date: "2026-07-21", bmmCount: 5, feeSats: 0 },
    { date: "2026-07-22", bmmCount: 2, feeSats: 0 },
  ];
  const stats = [statWith(2, series), statWith(4, series)];
  const html = render(stats, 3);
  assert.match(html, /<svg/);
  assert.doesNotMatch(html, /No BMM commitments were found/);
});

// ── Treasury metric ──────────────────────────────────────────────────────────

const renderAs = (
  stats: DrivechainStats[],
  windowDays: number,
  metric: "fees" | "bmm" | "treasury" | "flows",
) =>
  renderToStaticMarkup(React.createElement(FeeChart, { stats, windowDays, metric }));

/** The hover tooltip data for each day, as the chart embeds it (data-day). */
function hoverDays(html: string): { date: string; rows: { k: string; name: string; value: string }[]; total?: string }[] {
  return [...html.matchAll(/data-day="([^"]*)"/g)].map((m) =>
    JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")),
  );
}
const tip = (html: string, date: string) => hoverDays(html).find((d) => d.date === date)!;

test("treasury metric plots end-of-day balances, with exact ECX in the tooltip", () => {
  const series: FeePoint[] = [
    { date: "2026-11-02", bmmCount: 0, feeSats: 0, treasurySats: 0 },
    { date: "2026-11-03", bmmCount: 0, feeSats: 0, treasurySats: 341_009_500 },
  ];
  const html = renderAs([statWith(46, series)], 2, "treasury");
  assert.match(html, /<svg/);
  assert.deepEqual(tip(html, "2026-11-03").rows.map((r) => [r.name, r.value]), [["C46", "3.4101 ECX"]]);
  assert.match(html, /ECX held at the end of each day/);
});

test("treasury metric with no known balances shows its own empty state", () => {
  // No treasurySats at all (source doesn't track them) → empty, not a crash.
  const series: FeePoint[] = [{ date: "2026-11-03", bmmCount: 4, feeSats: 9 }];
  const html = renderAs([statWith(46, series)], 1, "treasury");
  assert.match(html, /No drivechain held any ECX/);
  assert.doesNotMatch(html, /<svg/);
});

test("bmm metric tooltips count BMM blocks", () => {
  const series: FeePoint[] = [{ date: "2026-11-03", bmmCount: 1, feeSats: 0 }];
  const html = renderAs([statWith(9, series)], 1, "bmm");
  assert.equal(tip(html, "2026-11-03").rows[0].value, "1 BMM block");
});

test("flows metric draws withdrawals below a labelled zero line", () => {
  const series: FeePoint[] = [
    { date: "2026-11-01", bmmCount: 0, feeSats: 0, depositSats: 100_000_000, withdrawalSats: 0 },
    { date: "2026-11-02", bmmCount: 0, feeSats: 0, depositSats: 0, withdrawalSats: 50_000_000 },
  ];
  const html = renderAs([statWith(9, series)], 2, "flows");
  assert.equal(tip(html, "2026-11-01").rows[0].value, "1.0000 ECX deposited");
  assert.equal(tip(html, "2026-11-02").rows[0].value, "0.5000 ECX withdrawn");
  assert.match(html, />0<\/text>/, "zero line is labelled");
  assert.match(html, />−0\.50 ECX<\/text>/, "withdrawal ticks are negative");
  // The withdrawal bar starts at or below the zero line, never above it.
  const zeroY = Number(/<line[^>]*y1="([\d.]+)"[^>]*stroke="#525252"/.exec(html)![1]);
  const wY = Number(/<rect data-key="d9"[^>]*y="([\d.]+)"/.exec(html)![1]);
  assert.ok(wY >= zeroY, `withdrawal y ${wY} should be >= zero line ${zeroY}`);
});

test("flows metric with deposits only has no zero-line split", () => {
  const series: FeePoint[] = [
    { date: "2026-11-01", bmmCount: 0, feeSats: 0, depositSats: 1_000_000, withdrawalSats: 0 },
  ];
  const html = renderAs([statWith(9, series)], 1, "flows");
  assert.doesNotMatch(html, /stroke="#525252"/);
  assert.ok(hoverDays(html).every((d) => d.rows.every((r) => !r.value.includes("withdrawn"))));
});

test("small coin-scale axes print distinct ticks", () => {
  // Max 0.01 ECX → ticks 0.0025 apart; 2 fixed decimals printed 0.01 thrice.
  const series: FeePoint[] = [
    { date: "2026-11-01", bmmCount: 0, feeSats: 0, treasurySats: 1_000_000 },
  ];
  const html = renderAs([statWith(9, series)], 1, "treasury");
  const ticks = [...html.matchAll(/font-size="11">([^<]*ECX)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(ticks, ["0.0025 ECX", "0.0050 ECX", "0.0075 ECX", "0.0100 ECX"]);
});

test("hover lists every chain in a day's stack, top first, with a total", () => {
  const a: FeePoint[] = [{ date: "2026-11-03", bmmCount: 2, feeSats: 0 }];
  const b: FeePoint[] = [{ date: "2026-11-03", bmmCount: 3, feeSats: 0 }];
  const html = renderAs([statWith(9, a), statWith(46, b)], 1, "bmm");
  const day = tip(html, "2026-11-03");
  // Slot 9 stacks first (bottom), so slot 46 reads first from the top.
  assert.deepEqual(day.rows.map((r) => r.k), ["u46", "u9"]);
  assert.equal(day.total, "5 BMM blocks");
  // Each segment carries the key the tooltip highlights it by.
  assert.match(html, /data-key="u46"/);
  assert.match(html, /data-key="u9"/);
});
