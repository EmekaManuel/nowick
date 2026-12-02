// Local long-running recorder: one tick every 60s. (Hosted runs use scripts/worker.ts instead.)
import "dotenv/config";
import { recordOnce } from "../src/jobs/recorder.js";
import { sleep } from "../src/jobs/util.js";

async function main() {
  while (true) {
    await recordOnce().catch((err) => console.error("[recorder] tick failed:", err));
    await sleep(60_000);
  }
}

main();
