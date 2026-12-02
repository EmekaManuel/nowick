// Backward indexer: walks back through Perps-program history toward a 30-day lookback via
// Helius's bulk Enhanced Transactions API (one HTTP call per 100 signatures). Resumable — the
// cursor lives in indexer_state. The forward tail (new events as they happen) is
// src/jobs/indexer.ts `indexForwardOnce`, run by scripts/worker.ts.
import "dotenv/config";
import { Connection } from "@solana/web3.js";
import { pool } from "../src/data/db.js";
import { PERPS_PROGRAM_ID, fetchParsedTxs, getState, insertEventsFromTxs, setState } from "../src/jobs/indexer.js";
import { sleep, withRetry } from "../src/jobs/util.js";

const TARGET_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
const CURSOR = "before_signature";

async function main() {
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  let before = await getState(CURSOR);
  console.log(before ? `Resuming from cursor ${before}` : "No cursor found, starting from the tip");

  const cutoff = Date.now() - TARGET_LOOKBACK_MS;
  let totalLiquidations = 0;
  let batch = 0;

  while (true) {
    batch++;
    let sigInfos: Awaited<ReturnType<typeof connection.getSignaturesForAddress>>;
    let txs: any[];
    try {
      sigInfos = await withRetry(() => connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 100, before }));
      if (sigInfos.length === 0) {
        console.log("Reached the beginning of program history.");
        break;
      }
      txs = await fetchParsedTxs(sigInfos.map((s) => s.signature));
    } catch (err) {
      // Cursor isn't advanced yet, so this same batch is retried — a network blip shouldn't kill
      // a process meant to run for hours.
      console.error(`Batch ${batch} failed, will retry: ${err instanceof Error ? err.message : err}`);
      await sleep(5000);
      continue;
    }

    const r = await insertEventsFromTxs(txs);
    totalLiquidations += r.liquidations;
    // Persist the cursor only after the batch is fully processed.
    before = sigInfos[sigInfos.length - 1].signature;
    await setState(CURSOR, before);

    const oldest = sigInfos[sigInfos.length - 1].blockTime;
    console.log(`[batch ${batch}] scanned ${txs.length} tx, ${r.events} position-events (liquidations this run: ${totalLiquidations}), oldest reached: ${oldest ? new Date(oldest * 1000).toISOString() : "unknown"}`);
    if (oldest && oldest * 1000 < cutoff) {
      console.log("Reached the 30-day lookback target.");
      break;
    }
  }

  console.log(`Done. Liquidations indexed this run: ${totalLiquidations}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
