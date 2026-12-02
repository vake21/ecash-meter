import Link from "next/link";
import type { Drivechain } from "@/lib/types";

// The drivechain navigation under the site title: every chain by name, the
// anchor for each chain's own data page. A chain with a page is a link (with an
// arrow, so a link never reads as colour alone); one without a page yet is a
// plain label. The swatch is the chain's series colour, matching the charts.

/** Chains that have their own data page, by slot. */
export const CHAIN_PAGES: Record<number, string> = {
  98: "/zside",
};

/**
 * A chain's data page, keeping the chosen window, when it has one and the
 * store holds its data (zSide's page needs the zSide indexer's output).
 */
export function chainHref(
  slot: number,
  data: { zside?: unknown },
  window: number,
): string | undefined {
  const page = CHAIN_PAGES[slot];
  if (!page) return undefined;
  if (slot === 98 && data.zside === undefined) return undefined;
  return `${page}?window=${window}`;
}

export default function ChainNav({
  chains,
  hrefFor,
  currentSlot,
}: {
  chains: Drivechain[];
  /** The chain's page URL, or undefined if it has none (or no data yet). */
  hrefFor: (chain: Drivechain) => string | undefined;
  /** The chain whose page this is, if any. */
  currentSlot?: number;
}) {
  if (chains.length === 0) return null;
  return (
    <nav aria-label="Drivechains">
      <ul className="flex flex-wrap items-center gap-2.5">
        {[...chains]
          .sort((a, b) => a.slot - b.slot)
          .map((c) => {
            const href = hrefFor(c);
            const current = c.slot === currentSlot;
            const swatch = (
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-[3px]"
                style={{ backgroundColor: c.color }}
              />
            );
            const base =
              "flex items-center gap-2 rounded-full px-4 py-2 text-base font-semibold tracking-tight ring-1 transition-colors";
            return (
              <li key={c.slot}>
                {href ? (
                  <Link
                    href={href}
                    aria-current={current ? "page" : undefined}
                    className={`${base} ${
                      current
                        ? "bg-brand/15 text-neutral-50 ring-brand/50"
                        : "bg-white/[0.05] text-neutral-100 ring-white/15 hover:bg-white/[0.09] hover:ring-brand/50"
                    }`}
                  >
                    {swatch}
                    {c.name}
                    {current ? null : (
                      <span aria-hidden="true" className="text-brand">
                        →
                      </span>
                    )}
                  </Link>
                ) : (
                  <span className={`${base} bg-white/[0.02] text-neutral-300 ring-white/[0.07]`}>
                    {swatch}
                    {c.name}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
    </nav>
  );
}
