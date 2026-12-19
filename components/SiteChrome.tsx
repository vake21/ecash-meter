// The page frame shared by every route: ambient background, header with the
// wordmark (linking home), status badges, the reporting-window selector and the
// footer.

import Link from "next/link";
import { WINDOW_OPTIONS, type WindowDays } from "@/lib/config";
import { hasLogo, hasWallpaper, LOGO_FILE, WALLPAPER_FILE } from "@/lib/branding";
import { credits, learnLinks } from "@/lib/site-links";
import HeaderMotif from "@/components/HeaderMotif";
import { computeFreshness } from "@/lib/freshness";
import { formatInt } from "@/lib/format";

/**
 * Choose the reporting window. Plain links to ?window=N, so the server renders
 * the chosen window (no client JS needed) and a view can be bookmarked; Next's
 * <Link> swaps the page in place without losing the scroll position. When the
 * stored history is shorter than the chosen window, says so instead of
 * implying a full window.
 */
export function WindowSelector({
  selected,
  shownDays,
  className = "mb-4 justify-end",
}: {
  selected: WindowDays;
  shownDays: number;
  /** Placement classes; the default puts it on its own right-aligned line. */
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-3 text-xs ${className}`}>
      {shownDays < selected ? (
        <span className="text-neutral-500">
          Only {shownDays} {shownDays === 1 ? "day" : "days"} of history so far
        </span>
      ) : null}
      <nav
        aria-label="Time window"
        className="inline-flex rounded-full bg-white/[0.06] p-1 ring-1 ring-white/10"
      >
        {WINDOW_OPTIONS.map((days) => {
          const active = days === selected;
          return (
            <Link
              key={days}
              href={`?window=${days}`}
              scroll={false}
              aria-current={active ? "true" : undefined}
              className={`rounded-full px-3 py-1 font-medium transition-colors ${
                active
                  ? "bg-brand/20 text-brand ring-1 ring-brand/40"
                  : "text-neutral-400 hover:text-neutral-100"
              }`}
            >
              {days} days
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Header status pill. Tone: saved data, demo data, or no data. */
export function StatusBadge({
  tone,
  label,
}: {
  tone: "saved" | "demo" | "warn";
  label: string;
}) {
  const styles =
    tone === "saved"
      ? ["bg-brand/15 text-brand ring-brand/35", "bg-brand"]
      : ["bg-amber-500/15 text-amber-300 ring-amber-500/30", "bg-amber-400"];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium ring-1 ${styles[0]}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${styles[1]}`} />
      {label}
    </span>
  );
}

/**
 * The page frame: ambient background, header with the wordmark, and a slot for
 * the status badges. Shared by the data, demo and unavailable views.
 */
export function PageShell({
  badges,
  nav,
  children,
}: {
  badges: React.ReactNode;
  /** Optional row under the header, e.g. the drivechain navigation. */
  nav?: React.ReactNode;
  children: React.ReactNode;
}) {
  // `isolate` on <main> is load-bearing: without a stacking context there, the
  // ambient layer (z-index -10) joins the ROOT stacking context and main's
  // opaque bg-neutral-950 paints straight over it, hiding the wallpaper.
  return (
    <main className="relative isolate min-h-screen bg-neutral-950 text-neutral-100">
      {/* Page-level ambient wash, fixed so it stays put while the page scrolls.
          Sits behind everything and never intercepts pointer events.

          Layers paint first-listed on top. The brand gradients sit ABOVE the
          scrim so they keep tinting the page, while the scrim dims only the
          wallpaper beneath it. The scrim is bottom-weighted on the assumption
          that artwork is darkest at the top, which is where the header sits and
          where a bright band would do the most damage to legibility.

          With no wallpaper present the gradients alone are the background, and
          the scrim is dropped — it exists only to tame the image. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background: [
            "radial-gradient(1100px 520px at 12% -8%, rgba(25,158,112,0.13), transparent 62%)",
            "radial-gradient(900px 460px at 88% -4%, rgba(201,133,0,0.07), transparent 58%)",
            ...(hasWallpaper
              ? [
                  "linear-gradient(to bottom, rgba(10,10,10,0.30), rgba(10,10,10,0.58) 45%, rgba(10,10,10,0.80))",
                  `url('/${WALLPAPER_FILE}') center center / cover no-repeat`,
                ]
              : []),
          ].join(","),
        }}
      />
      <div className="mx-auto max-w-6xl px-6 py-12 sm:py-14">
        {/* header */}
        <header className="relative isolate mb-10 flex flex-wrap items-end justify-between gap-5 pb-4">
          <HeaderMotif />
          <div>
            {/* When a logo is supplied its wordmark IS the name, so the image
                carries the h1's accessible name rather than repeating it as text
                beside it. With no logo the h1 is the wordmark.

                A plain <img> rather than next/image on purpose: the file is
                deployer-supplied with unknown dimensions, and next/image needs
                width/height up front for a non-imported source. Letting the
                browser use the file's real intrinsic ratio is correct for any
                asset, and it keeps sharp off the server's runtime path. */}
            <h1>
              <Link href="/" className="inline-block">
              {hasLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/${LOGO_FILE}`}
                  alt="eCash Meter"
                  className="h-12 w-auto sm:h-14"
                />
              ) : (
                <span className="text-3xl font-semibold tracking-tight text-neutral-50 sm:text-4xl">
                  eCash Meter
                </span>
              )}
              </Link>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {badges}
          </div>
        </header>
        {nav ? <div className="-mt-4 mb-10">{nav}</div> : null}
        {children}
      </div>
    </main>
  );
}

/** Footer: further-reading links, a status line, and the optional credits. */
export function SiteFooter({ note }: { note: string }) {
  return (
    <footer className="mt-12 border-t border-white/[0.07] pt-7">
          {/* Further reading — supplied per deployment via site.local.json, so a
              fork ships with no external links at all. */}
          {learnLinks.length > 0 ? (
            <nav
              aria-label="Learn"
              className="mb-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
            >
              <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-neutral-500">
                Learn
              </span>
              {learnLinks.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-neutral-400 transition-colors hover:text-brand"
                >
                  {l.label}
                  <span aria-hidden="true" className="ml-1 text-brand">
                    ↗
                  </span>
                </a>
              ))}
            </nav>
          ) : null}
          <p className="text-center text-xs text-neutral-600">{note}</p>

          {/* Optional credit links, also from site.local.json. */}
          {credits.length > 0 ? (
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-10 gap-y-4">
              {credits.map((c) => (
                <a
                  key={c.href}
                  href={c.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 text-sm text-neutral-400 transition-colors hover:text-neutral-200"
                >
                  {c.hasLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/${c.logo}`}
                      alt=""
                      aria-hidden="true"
                      className="h-9 w-9 rounded-[7px] ring-1 ring-white/10"
                    />
                  ) : null}
                  {c.label}
                  <span aria-hidden="true" className="text-brand">
                    ↗
                  </span>
                </a>
              ))}
            </div>
          ) : null}
    </footer>
  );
}

/** A block time as a fixed UTC stamp ("2026-11-04 20:01 UTC"); null without one. */
export function formatBlockStamp(lastBlockTime: number | undefined): string | null {
  return lastBlockTime != null
    ? new Date(lastBlockTime * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC"
    : null;
}

/**
 * Header badges for a page of dashboard data: saved or demo, the latest block,
 * and how recently it was updated (the latest indexed block's age), shown as a
 * neutral "updated 12m ago". Pages deliberately don't call data stale or out of
 * date; /api/health is where staleness is reported, for monitoring. Demo data
 * has no real block time, so no age either.
 */
export function DataBadges({
  isDemo,
  tipHeight,
  lastBlockTime,
  updatedPrefix = "updated",
}: {
  isDemo: boolean;
  tipHeight: number;
  lastBlockTime?: number;
  /** Names what was updated where a page mixes sources of different ages. */
  updatedPrefix?: string;
}) {
  if (isDemo) return <StatusBadge tone="demo" label="DEMO — SAMPLE DATA" />;
  const freshness = computeFreshness(lastBlockTime).label;
  const blockStamp = formatBlockStamp(lastBlockTime);
  return (
    <>
      <StatusBadge tone="saved" label="SAVED · ECX MAINNET DATA" />
      <span className="rounded-full bg-white/[0.06] px-3 py-1.5 text-neutral-400 ring-1 ring-white/10">
        block #{formatInt(tipHeight)}
        {blockStamp ? ` · ${blockStamp}` : ""}
      </span>
      {freshness ? (
        <span className="rounded-full bg-white/[0.06] px-3 py-1.5 text-neutral-400 ring-1 ring-white/10">
          {updatedPrefix} {freshness}
        </span>
      ) : null}
    </>
  );
}
