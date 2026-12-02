// Local Telegram bot: long-polling (no public HTTPS endpoint needed) plus the alert loop. Hosted
// deployments use the webhook route + scripts/worker.ts instead. NOTE: Telegram refuses
// getUpdates while a webhook is set, so run `pnpm telegram-webhook delete` before using this.
import "dotenv/config";
import { pool } from "../src/data/db.js";
import { alertsOnce } from "../src/jobs/alerts.js";
import { handleCommand, telegramApi } from "../src/jobs/telegram.js";
import { sleep } from "../src/jobs/util.js";

async function getOffset(): Promise<number | undefined> {
  const res = await pool.query("SELECT value FROM telegram_state WHERE key = 'update_offset'");
  return res.rows[0]?.value ? Number(res.rows[0].value) : undefined;
}

async function setOffset(value: number) {
  await pool.query(
    `INSERT INTO telegram_state (key, value, updated_at) VALUES ('update_offset', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
    [String(value)]
  );
}

async function pollUpdates() {
  let offset = await getOffset();
  while (true) {
    try {
      const res = await fetch(`${telegramApi()}/getUpdates?timeout=30${offset ? `&offset=${offset}` : ""}`, { signal: AbortSignal.timeout(40_000) });
      const data = await res.json();
      for (const update of data.result ?? []) {
        const next: number = update.update_id + 1;
        offset = next;
        await setOffset(next);
        const text = update.message?.text;
        const chatId = update.message?.chat?.id;
        if (text && chatId) await handleCommand(chatId, text).catch((err) => console.error("command handler failed:", err));
      }
    } catch (err) {
      console.error("pollUpdates failed, retrying:", err instanceof Error ? err.message : err);
      await sleep(5000);
    }
  }
}

async function alertLoop() {
  while (true) {
    await alertsOnce().catch((err) => console.error("alertsOnce failed:", err));
    await sleep(60_000);
  }
}

Promise.all([pollUpdates(), alertLoop()]).catch((err) => {
  console.error(err);
  process.exit(1);
});
