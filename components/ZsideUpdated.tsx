import { computeFreshness } from "@/lib/freshness";
import { formatBlockStamp } from "@/components/SiteChrome";

/**
 * When zSide's figures were last read from a zSide node. They arrive from a node
 * that isn't always connected, so they can be much older than the L1 data in the
 * page header.
 */
export default function ZsideUpdated({ checkedAt }: { checkedAt: number }) {
  const { label } = computeFreshness(checkedAt);
  return (
    <div className="panel mb-6 rounded-2xl px-5 py-4 sm:px-6">
      <p className="text-sm font-medium text-neutral-100">
        zSide data last updated{" "}
        <time dateTime={new Date(checkedAt * 1000).toISOString()} className="tabular-nums">
          {formatBlockStamp(checkedAt)}
        </time>
        {label ? <span className="text-neutral-400"> ({label})</span> : null}
      </p>
      <p className="mt-1 text-xs text-neutral-500">
        These figures come from a zSide node that isn&apos;t always connected, and the
        zSide charts end on that date. The On eCash (L1) section follows the main
        site&apos;s data instead.
      </p>
    </div>
  );
}
