// zSide (slot 98) indexer: reads the zSide node (and the L1 node, only to date
// blocks) and stores shielded/transparent totals for the website.
//
//   npm run index:zside
//
// Idempotent; run it on a loop/timer alongside `npm run index`.

try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local — rely on defaults / real env
}

import { rpc, mapPool } from "../lib/rpc";
import { zsideRpc } from "../lib/zside-rpc";
import { runZsideIndexer } from "../lib/zside-indexer";
import { closeDb } from "../lib/db";
import { formatCoins } from "../lib/format";

async function main() {
  const startedAt = Date.now();
  const result = await runZsideIndexer({
    zside: zsideRpc,
    l1: rpc,
    mapPool,
    log: (msg) => console.log(msg),
  });

  if (result.status === "refused") {
    console.error(result.message);
    process.exitCode = 1;
    closeDb();
    return;
  }

  const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
  const reorg = result.reorgDepth > 0 ? `reorg dropped ${result.reorgDepth}, then ` : "";
  console.log(
    `[zside] done in ${secs}s — ${reorg}inserted ${result.blocksInserted} block(s); ` +
      `tip ${result.tipHeight}: shielded ${formatCoins(result.shieldedSats ?? 0, 8)}, ` +
      `transparent ${formatCoins(result.transparentSats ?? 0, 8)}, ` +
      `wealth ${formatCoins(result.wealthSats ?? 0, 8)}.`,
  );
  closeDb();
}

main().catch((err) => {
  console.error("[zside] failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
  closeDb();
});
