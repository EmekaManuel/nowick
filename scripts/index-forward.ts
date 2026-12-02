// Catch the database up to the chain tip (everything newer than what's already indexed). Run this
// locally before migrating data to the hosted database, so the hosted worker starts from "now"
// rather than grinding through a day-long gap. Safe to interrupt and re-run.
import "dotenv/config";
import { pool } from "../src/data/db.js";
import { indexForwardOnce } from "../src/jobs/indexer.js";

async function main() {
  let batches = 0;
  let liquidations = 0;
  while (true) {
    const r = await indexForwardOnce(60_000);
    batches += r.batches;
    liquidations += r.liquidations;
    console.log(`[index-forward] ${batches} batches so far, ${liquidations} liquidations${r.caughtUp ? " — caught up" : ""}`);
    if (r.caughtUp) break;
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
