// Hosted worker, run by GitHub Actions on a schedule (.github/workflows/worker.yml). Each run
// loops for a fixed time budget, doing once per minute what the three local processes do:
//   1. record a custody/price snapshot        (was scripts/recorder.ts)
//   2. index new on-chain events (forward tail) (was scripts/indexer.ts)
//   3. check subscriptions and send alerts     (was the alert loop in scripts/telegram-bot.ts)
// Replies to Telegram commands are NOT handled here — that's the Vercel webhook route.
//
//   pnpm worker -- --seconds 270
import "dotenv/config";
import { pool } from "../src/data/db.js";
import { alertsOnce } from "../src/jobs/alerts.js";
import { indexForwardOnce } from "../src/jobs/indexer.js";
import { pruneSnapshots, recordOnce } from "../src/jobs/recorder.js";
import { sleep } from "../src/jobs/util.js";

const CYCLE_MS = 60_000;

function secondsArg(): number {
  const i = process.argv.indexOf("--seconds");
  const n = i >= 0 ? Number(process.argv[i + 1]) : 270;
  return Number.isFinite(n) && n > 0 ? n : 270;
}

async function main() {
  const endAt = Date.now() + secondsArg() * 1000;
  let cycle = 0;

  while (true) {
    cycle++;
    const started = Date.now();

    await recordOnce().catch((err) => console.error("[worker] recorder failed:", err instanceof Error ? err.message : err));

    // Leave headroom in the cycle; a big catch-up simply continues on the next cycle/run.
    const budget = Math.max(5_000, Math.min(40_000, endAt - Date.now() - 5_000));
    await indexForwardOnce(budget)
      .then((r) => console.log(`[worker] indexer: ${r.batches} batches, ${r.events} events, ${r.liquidations} liquidations${r.caughtUp ? " (caught up)" : " (more to do)"}`))
      .catch((err) => console.error("[worker] indexer failed:", err instanceof Error ? err.message : err));

    await alertsOnce().catch((err) => console.error("[worker] alerts failed:", err instanceof Error ? err.message : err));

    if (cycle === 1) {
      const pruned = await pruneSnapshots().catch(() => 0);
      if (pruned) console.log(`[worker] pruned ${pruned} old custody snapshots`);
    }

    const wait = CYCLE_MS - (Date.now() - started);
    if (Date.now() + Math.max(wait, 0) >= endAt) break;
    await sleep(Math.max(wait, 0));
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
