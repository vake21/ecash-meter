import Link from "next/link";
import type { Drivechain } from "@/lib/types";

// The drivechain navigation under the site title: every chain as a tile with
// its logo above its name, the anchor for each chain's own data page. A chain
// with a page is a link (the whole tile); one without a page yet is a plain
// tile. Linked tiles are brighter and lift on hover; plain ones are dimmed.
//
// The small swatch beside each name is the chain's SERIES colour, matching the
// charts, so this row also serves as the charts' colour key. A logo keeps its
// own brand colours; it never replaces the swatch. Logos are local files in
// public/logos/ (the site loads nothing from other origins); a chain without
// one shows its initial on a neutral tile so the row stays even.

/** Chains that have their own data page, by slot. */
export const CHAIN_PAGES: Record<number, string> = {
  98: "/zside",
};

/**
 * Logo files in public/logos/, by slot, each taken from the project's own
 * website or GitHub (sources in public/logos/SOURCES.md). The *-placeholder
 * files stand in, until those projects publish a logo of their own.
 */
export const CHAIN_LOGOS: Record<number, string> = {
  8: "solana-placeholder.png",
  9: "thunder.png",
  24: "elementsplus-placeholder.png",
  46: "flush.png",
  47: "shuttle-placeholder.png",
  88: "sidepot-placeholder.png",
  98: "zside.png",
  130: "freebank.png",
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
      <ul className="flex flex-wrap gap-2.5">
        {[...chains]
          .sort((a, b) => a.slot - b.slot)
          .map((c) => {
            const href = hrefFor(c);
            const current = c.slot === currentSlot;
            const logo = CHAIN_LOGOS[c.slot];
            const body = (
              <>
                <span className="flex h-10 w-10 items-center justify-center">
                  {logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/logos/${logo}`}
                      alt=""
                      width={40}
                      height={40}
                      className="h-10 w-10 rounded-lg object-contain"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.06] text-lg font-semibold text-neutral-400 ring-1 ring-white/10"
                    >
                      {c.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                    style={{ backgroundColor: c.color }}
                  />
                  {c.name}
                </span>
              </>
            );
            const base =
              "flex min-w-[6.5rem] flex-col items-center gap-2 rounded-xl px-3 pb-2.5 pt-3 text-sm font-semibold tracking-tight ring-1 transition-colors";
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
                    {body}
                  </Link>
                ) : (
                  <span className={`${base} bg-white/[0.02] text-neutral-300 ring-white/[0.07]`}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
    </nav>
  );
}
