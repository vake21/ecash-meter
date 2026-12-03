import { computeFreshness } from "@/lib/freshness";
import { formatInt } from "@/lib/format";
import { formatBlockStamp } from "@/components/SiteChrome";

/**
 * When zSide's figures were last read from a zSide node, and at which block.
 * The node isn't always connected, so they can be much older than the L1 data
 * in the page header.
 */
export default function ZsideUpdated({
  checkedAt,
  height,
}: {
  checkedAt: number;
  height: number;
}) {
  const { label } = computeFreshness(checkedAt);
  return (
    <p className="mb-6 text-sm tabular-nums text-neutral-300">
      zSide data last updated{" "}
      <time dateTime={new Date(checkedAt * 1000).toISOString()}>{formatBlockStamp(checkedAt)}</time>
      {label ? ` (${label})` : ""} · block #{formatInt(height)}
    </p>
  );
}
