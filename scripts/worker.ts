// Runs the background work in a loop for a fixed time: the same tick /api/cron/tick performs, for
// running by hand (locally, or the manual GitHub Actions workflow). Replies to Telegram commands
// are not handled here; that's the Vercel webhook route.
//
//   pnpm worker -- --seconds 270
import "dotenv/config";
import { pool } from "../src/data/db.js";
import { tickOnce } from "../src/jobs/tick.js";
import { sleep } from "../src/jobs/util.js";

const CYCLE_MS = 60_000;

function secondsArg(): number {
  const i = process.argv.indexOf("--seconds");
  const n = i >= 0 ? Number(process.argv[i + 1]) : 270;
  return Number.isFinite(n) && n > 0 ? n : 270;
}

async function main() {
  const endAt = Date.now() + secondsArg() * 1000;

  while (true) {
    const started = Date.now();
    // Leave headroom in the cycle; a big catch-up simply continues on a later one.
    await tickOnce(Math.max(5_000, Math.min(40_000, endAt - Date.now() - 5_000))).catch((err) =>
      console.error("[worker] tick failed:", err instanceof Error ? err.message : err)
    );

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
