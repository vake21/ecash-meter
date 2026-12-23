import Link from "next/link";
import type { Metadata } from "next";
import { loadDashboard } from "@/lib/dashboard";
import { parseWindowDays } from "@/lib/config";
import ZsidePool from "@/components/ZsidePool";
import ZsideUpdated from "@/components/ZsideUpdated";
import ChainNav, { chainHref } from "@/components/ChainNav";
import {
  ChainActivity,
  OnL1,
  ShieldingActivity,
  TransparentCoins,
  Withdrawals,
} from "@/components/ZsideSections";
import {
  DataBadges,
  PageShell,
  SiteFooter,
  StatusBadge,
  WindowSelector,
} from "@/components/SiteChrome";

// Reads the SQLite store on every request (never a node), like the home page.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "zSide privacy · eCash Meter",
  description:
    "How many coins on the zSide drivechain are shielded in its Orchard pool versus held in transparent outputs.",
};

export default async function ZsidePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const selectedWindow = parseWindowDays((await searchParams)?.window);
  const dashboard = await loadDashboard(process.env, selectedWindow);
  const back = (
    <Link
      href={`/?window=${selectedWindow}`}
      className="text-sm text-neutral-400 transition-colors hover:text-brand"
    >
      <span aria-hidden="true">← </span>All drivechains
    </Link>
  );

  if (dashboard.kind === "unavailable") {
    return (
      <PageShell badges={<StatusBadge tone="warn" label="DATA UNAVAILABLE" />}>
        {back}
        <section className="panel mt-4 rounded-2xl px-6 py-14 text-center">
          <h2 className="text-xl font-semibold tracking-tight text-neutral-100">
            Data temporarily unavailable
          </h2>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-neutral-400">
            The meter&apos;s saved data can&apos;t be shown right now. Figures will
            return once the data store is available again.
          </p>
        </section>
        <SiteFooter note="No figures are shown while the data store is unavailable." />
      </PageShell>
    );
  }

  const isDemo = dashboard.kind === "demo";
  const { zside, tipHeight, lastBlockTime, windowDays, stats } = dashboard.data;

  return (
    <PageShell
      badges={
        <DataBadges
          isDemo={isDemo}
          tipHeight={tipHeight}
          lastBlockTime={lastBlockTime}
          updatedPrefix="L1 updated"
        />
      }
      nav={
        <ChainNav
          chains={stats.map((r) => r.chain)}
          hrefFor={(c) => chainHref(c.slot, dashboard.data, selectedWindow)}
          currentSlot={98}
        />
      }
    >
      {back}
      <div className="mb-6 mt-4">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-50">
          zSide privacy
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-400">
          zSide (slot 98) can hold coins in two ways: in its shielded Orchard pool,
          where amounts and owners are hidden, or as ordinary transparent outputs
          anyone can see. These figures show how its coins are split.
        </p>
      </div>
      {zside === undefined ? (
        <section className="panel rounded-2xl px-6 py-14 text-center">
          <p className="text-sm text-neutral-400">
            No zSide data has been indexed yet.
          </p>
        </section>
      ) : (
        <>
          {zside && !isDemo ? (
            <ZsideUpdated checkedAt={zside.checkedAt} height={zside.sidechainHeight} />
          ) : null}
          <WindowSelector selected={selectedWindow} shownDays={windowDays} />
          <ZsidePool pool={zside} />
          {zside ? (
            <>
              <ShieldingActivity pool={zside} />
              <ChainActivity pool={zside} />
              <TransparentCoins holdings={zside.holdings} transparentSats={zside.transparentSats} />
              <Withdrawals
                withdrawals={zside.withdrawals}
                holdings={zside.holdings}
                voting={zside.voting}
              />
              <OnL1 pool={zside} windowDays={windowDays} />
            </>
          ) : null}
          <Method />
        </>
      )}
      <SiteFooter
        note={
          isDemo
            ? "DEMO — SAMPLE DATA · every figure on this page is invented for demonstration."
            : "Read from a zSide node and saved alongside the eCash (ECX) mainnet data."
        }
      />
    </PageShell>
  );
}

/** How the figures are derived, so readers can check them. */
function Method() {
  return (
    <section className="panel mt-6 rounded-2xl px-5 py-6 sm:px-6">
      <h3 className="text-base font-semibold tracking-tight text-neutral-100">
        How these figures are measured
      </h3>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-neutral-400">
        <li>
          <span className="text-neutral-200">Shielded:</span> each transaction that
          moves coins into or out of the Orchard pool publishes the net amount it
          moves. Adding those up over every zSide block gives the pool&apos;s total,
          the same way Zcash measures its shielded pools. Who holds the coins stays
          hidden.
        </li>
        <li>
          <span className="text-neutral-200">Transparent:</span> the sum of every
          unspent transparent output on zSide.
        </li>
        <li>
          <span className="text-neutral-200">Check:</span> together they should equal
          the total the zSide node reports as pegged in from eCash. Any difference
          (unclaimed fees, or a withdrawal in flight) is noted under the figures.
        </li>
        <li>
          <span className="text-neutral-200">What can&apos;t be measured:</span> who
          holds shielded coins, how many people hold them, or how much any one of
          them has. That is exactly what the shielded pool hides, so no figure here
          tries to.
        </li>
        <li>
          Melts and casts (zSide&apos;s privacy-preserving way to shield and
          unshield in standard amounts over several days) are counted as their
          pieces confirm, and told apart from plain shields by their power-of-two
          sizes, which is why their shares are marked as estimates.
        </li>
      </ul>
    </section>
  );
}
