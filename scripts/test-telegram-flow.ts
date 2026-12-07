// Plays the guided Telegram setup end to end against the database in DATABASE_URL, with a fake
// Telegram that records what the bot would send. Uses a throwaway chat id and removes its rows.
// Reads one wallet's positions from Jupiter's API; sends nothing to Telegram.
//   pnpm tsx scripts/test-telegram-flow.ts [wallet]
import "dotenv/config";
import assert from "node:assert/strict";
import { pool } from "../src/data/db.js";
import { handleUpdate, setTransport } from "../src/jobs/telegram.js";

const CHAT = -990_000_001;
const WALLET = process.argv[2] ?? "3bZpVWGzpqBp9Bhisfxznr9qRYAnfWtH2qka2S8JkUor";

type Sent = { method: string; body: any };
let sent: Sent[] = [];
setTransport(async (method, body) => {
  sent.push({ method, body });
});

let nextId = 1;
const say = (text: string) => handleUpdate({ update_id: nextId++, message: { message_id: nextId, chat: { id: CHAT }, text } });
const tap = (data: string) => handleUpdate({ update_id: nextId++, callback_query: { id: `cb${nextId}`, data, message: { message_id: 42, chat: { id: CHAT } } } });

function messages(): string[] {
  return sent.filter((s) => s.method === "sendMessage").map((s) => s.body.text as string);
}
function buttons(): string[] {
  const last = [...sent].reverse().find((s) => s.method === "sendMessage");
  return (last?.body.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => `${b.text} [${b.callback_data ?? b.url}]`);
}
async function step(label: string, fn: () => Promise<void>) {
  sent = [];
  await fn();
  console.log(`\n── ${label}`);
  for (const m of messages()) console.log(m.replace(/<[^>]+>/g, "").split("\n").map((l) => `   ${l}`).join("\n"));
  const b = buttons();
  if (b.length) console.log(`   buttons: ${b.join(" · ")}`);
  const other = sent.filter((s) => s.method !== "sendMessage").map((s) => s.method);
  if (other.length) console.log(`   also: ${other.join(", ")}`);
}

async function cleanup() {
  await pool.query(`DELETE FROM watch_subscriptions WHERE chat_id = $1`, [CHAT]);
  await pool.query(`DELETE FROM telegram_chat_state WHERE chat_id = $1`, [CHAT]).catch(() => {});
}

async function sub() {
  const { rows } = await pool.query(`SELECT threshold_hours, max_topup_usd, distance_pct FROM watch_subscriptions WHERE chat_id = $1 AND wallet_address = $2`, [CHAT, WALLET]);
  return rows[0] ? { hours: Number(rows[0].threshold_hours), max: Number(rows[0].max_topup_usd), pct: Number(rows[0].distance_pct) } : null;
}

async function main() {
  await cleanup();
  try {
    await step("/start", () => say("/start"));
    assert.match(messages()[0], /Paste your Solana wallet address/);

    await step("paste something that isn't a wallet", () => say("hello"));
    assert.match(messages()[0], /doesn't look like a Solana wallet/);

    await step("paste the wallet", () => say(WALLET));
    assert.match(messages()[0], /Step 1 of 2/);
    assert.ok(buttons().some((b) => b.includes("[d:0.5]")));

    await step("tap 1%", () => tap("d:1"));
    assert.match(messages()[0], /Step 2 of 2/);
    assert.ok(sent.some((s) => s.method === "answerCallbackQuery"));

    await step("tap $50", () => tap("m:50"));
    assert.match(messages()[0], /Watching/);
    assert.deepEqual(await sub(), { hours: 6, max: 50, pct: 1 });

    await step("/list", () => say("/list"));
    assert.ok(buttons().some((b) => b.includes(`[x:${WALLET}]`)));

    await step("tap Change settings, then 0.5%, then Type an amount", async () => {
      await tap(`s:${WALLET}`);
      await tap("d:0.5");
      await tap("m:custom");
    });
    await step("type a bad amount", () => say("lots"));
    assert.match(messages()[0], /dollar amount/);
    await step("type $75", () => say("$75"));
    assert.deepEqual(await sub(), { hours: 6, max: 75, pct: 0.5 });

    await step("old typed command still works", () => say(`/watch ${WALLET} 12 30 2`));
    assert.deepEqual(await sub(), { hours: 12, max: 30, pct: 2 });

    await step("tap Stop watching", () => tap(`x:${WALLET}`));
    assert.equal(await sub(), null);

    await step("/stop with nothing watched", () => say("/stop"));
    assert.match(messages()[0], /not watching any wallets/);

    console.log("\nAll steps passed.");
  } finally {
    await cleanup();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
