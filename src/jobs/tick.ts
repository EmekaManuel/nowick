// One pass of the background work: record custody snapshots, send due alerts, index new events.
// Called every minute by /api/cron/tick (hosted) and in a loop by scripts/worker.ts.
import { pool } from "../data/db.js";
import { alertsOnce } from "./alerts.js";
import { indexForwardOnce } from "./indexer.js";
import { pruneSnapshots, recordOnce } from "./recorder.js";

// Parsing transactions is nearly all of the Helius bill (100 credits per batch of up to 100). The
// program sees about 23 a minute, so indexing every minute would pay for mostly empty batches.
const INDEX_EVERY_MINUTES = 10;
const LEASE_KEY = "tick_lease";
const LEASE_SECONDS = 90; // longer than a tick can run, so a crashed one frees itself

/** Only one tick at a time: two would double-send alerts and fight over the indexer cursor. A row
 * rather than an advisory lock, because the transaction pooler doesn't keep a session. */
async function acquireLease(): Promise<boolean> {
  const { rowCount } = await pool.query(
    `INSERT INTO indexer_state (key, value, updated_at) VALUES ($1, 'tick', now())
     ON CONFLICT (key) DO UPDATE SET updated_at = now()
     WHERE indexer_state.updated_at < now() - make_interval(secs => $2)
     RETURNING key`,
    [LEASE_KEY, LEASE_SECONDS]
  );
  return rowCount === 1;
}

const releaseLease = () => pool.query(`UPDATE indexer_state SET updated_at = 'epoch' WHERE key = $1`, [LEASE_KEY]);

const report = (step: string) => (err: unknown) => console.error(`[tick] ${step} failed:`, err instanceof Error ? err.message : err);

export async function tickOnce(indexBudgetMs: number): Promise<void> {
  if (!(await acquireLease())) {
    console.log("[tick] another tick is running; skipped");
    return;
  }
  try {
    await recordOnce().catch(report("recorder"));
    await alertsOnce().catch(report("alerts")); // before indexing, so a long catch-up can't delay a warning
    const minute = new Date().getUTCMinutes();
    if (minute % INDEX_EVERY_MINUTES === 0) {
      await indexForwardOnce(indexBudgetMs)
        .then((r) => console.log(`[tick] indexer: ${r.batches} batches, ${r.events} events, ${r.liquidations} liquidations${r.caughtUp ? " (caught up)" : " (more to do)"}`))
        .catch(report("indexer"));
    }
    if (minute === 0) await pruneSnapshots().catch(report("prune"));
  } finally {
    await releaseLease().catch(report("lease release"));
  }
}

/** Minutes since the last recorded snapshot, or null if there is none. */
export async function minutesSinceLastSnapshot(): Promise<number | null> {
  const { rows } = await pool.query(`SELECT extract(epoch FROM now() - max(taken_at)) / 60 AS minutes FROM custody_snapshots`);
  return rows[0]?.minutes == null ? null : Number(rows[0].minutes);
}
