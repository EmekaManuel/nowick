// Phase 4: Telegram bot. Long-polling (no public HTTPS endpoint needed), same long-running
// pattern as recorder.ts/indexer.ts. Two loops: handle incoming commands (/watch, /stop, /list),
// and every 60s check all subscriptions for positions under their threshold, sending the
// PLAN.md-style alert ("SOL long 15x: about 6 hours left...") with a cooldown so the same
// position doesn't re-alert every tick while it stays under threshold.
import "dotenv/config";
import { pool } from "../src/data/db.js";
import { getWatchData } from "../src/data/watch-data.js";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) throw new Error("TELEGRAM_BOT_TOKEN not set in .env");
const API = `https://api.telegram.org/bot${TOKEN}`;
const ALERT_COOLDOWN_HOURS = 1;
const CHECK_INTERVAL_MS = 60_000;
// phase 5 (Save) isn't deployed yet; this points wherever the web app will eventually live.
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

async function sendMessage(chatId: number, text: string) {
  const res = await fetch(`${API}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // fetch() only throws on network-level failure, never on a non-2xx response — without this
    // check, a rejected message (bad chat_id, content Telegram didn't like, etc.) looks exactly
    // like a successful send to every caller, including the alert loop's own "Alerted chat" log.
    const body = await res.text().catch(() => "<no body>");
    throw new Error(`Telegram sendMessage failed: ${res.status} ${body}`);
  }
}

async function getCursor(): Promise<number | undefined> {
  const res = await pool.query("SELECT value FROM telegram_state WHERE key = 'update_offset'");
  const v = res.rows[0]?.value;
  return v ? Number(v) : undefined;
}

async function setCursor(value: number) {
  await pool.query(
    `INSERT INTO telegram_state (key, value, updated_at) VALUES ('update_offset', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
    [String(value)]
  );
}

function isValidSolanaAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

async function handleCommand(chatId: number, text: string) {
  const [cmd, ...args] = text.trim().split(/\s+/);

  if (cmd === "/start") {
    await sendMessage(
      chatId,
      "No Wick watches your Jupiter Perps positions and alerts you before borrow fees reach your liquidation price.\n\n" +
        "/watch <wallet> [threshold hours, default 6] [max top-up $, default 50]\n" +
        "/stop <wallet>\n" +
        "/list\n\n" +
        "No Wick never holds your funds. You sign every transaction yourself. Not financial advice."
    );
    return;
  }

  if (cmd === "/watch") {
    const wallet = args[0];
    if (!wallet || !isValidSolanaAddress(wallet)) {
      await sendMessage(chatId, "Usage: /watch <wallet address> [threshold hours] [max top-up $]");
      return;
    }
    const thresholdHours = args[1] ? Number(args[1]) : 6;
    const maxTopupUsd = args[2] ? Number(args[2]) : 50;
    await pool.query(
      `INSERT INTO watch_subscriptions (chat_id, wallet_address, threshold_hours, max_topup_usd)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (chat_id, wallet_address) DO UPDATE SET threshold_hours = $3, max_topup_usd = $4`,
      [chatId, wallet, thresholdHours, maxTopupUsd]
    );
    await sendMessage(chatId, `Watching ${wallet.slice(0, 4)}…${wallet.slice(-4)}. I'll alert you here when a position has fewer than ${thresholdHours}h left, with a top-up capped at $${maxTopupUsd}.`);
    return;
  }

  if (cmd === "/stop") {
    const wallet = args[0];
    if (!wallet) {
      await sendMessage(chatId, "Usage: /stop <wallet address>");
      return;
    }
    await pool.query(`DELETE FROM watch_subscriptions WHERE chat_id = $1 AND wallet_address = $2`, [chatId, wallet]);
    await sendMessage(chatId, `Stopped watching ${wallet.slice(0, 4)}…${wallet.slice(-4)}.`);
    return;
  }

  if (cmd === "/list") {
    const { rows } = await pool.query(`SELECT wallet_address, threshold_hours, max_topup_usd FROM watch_subscriptions WHERE chat_id = $1`, [chatId]);
    if (rows.length === 0) {
      await sendMessage(chatId, "Not watching any wallets yet. /watch <wallet address> to start.");
      return;
    }
    const lines = rows.map((r: any) => `${r.wallet_address.slice(0, 4)}…${r.wallet_address.slice(-4)} — alert under ${r.threshold_hours}h, top-up capped at $${r.max_topup_usd}`);
    await sendMessage(chatId, lines.join("\n"));
    return;
  }

  await sendMessage(chatId, "Unknown command. /start for help.");
}

async function pollUpdates() {
  let offset = await getCursor();
  while (true) {
    try {
      const res = await fetch(`${API}/getUpdates?timeout=30${offset ? `&offset=${offset}` : ""}`, { signal: AbortSignal.timeout(40_000) });
      const data = await res.json();
      for (const update of data.result ?? []) {
        const nextOffset: number = update.update_id + 1;
        offset = nextOffset;
        await setCursor(nextOffset);
        const text = update.message?.text;
        const chatId = update.message?.chat?.id;
        if (text && chatId) {
          await handleCommand(chatId, text).catch((err) => console.error("command handler failed:", err));
        }
      }
    } catch (err) {
      console.error("pollUpdates failed, retrying:", err);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

function formatHours(h: number): string {
  if (h < 1) return `about ${Math.round(h * 60)} minutes`;
  return `about ${h < 10 ? h.toFixed(1) : Math.round(h)} hours`;
}

async function checkAlertsOnce() {
  const { rows: subs } = await pool.query(`SELECT chat_id, wallet_address, threshold_hours, max_topup_usd FROM watch_subscriptions`);

  for (const sub of subs) {
    let positions;
    try {
      positions = await getWatchData(sub.wallet_address);
    } catch (err) {
      console.error(`getWatchData failed for ${sub.wallet_address}:`, err);
      continue;
    }

    for (const p of positions) {
      if (p.hoursLeft == null || p.hoursLeft >= Number(sub.threshold_hours)) continue;

      const { rows: lastAlert } = await pool.query(`SELECT last_alerted_at FROM alert_log WHERE chat_id = $1 AND position_pubkey = $2`, [sub.chat_id, p.positionPubkey]);
      if (lastAlert[0] && Date.now() - new Date(lastAlert[0].last_alerted_at).getTime() < ALERT_COOLDOWN_HOURS * 60 * 60 * 1000) continue;

      const cappedTopUp = Math.min(p.topUpForTargetUsd, Number(sub.max_topup_usd));
      const sideStr = p.side === 1 ? "long" : "short";
      const link = `${BASE_URL}/save/${p.positionPubkey}`; // phase 5 route, not yet built
      const text =
        `${p.asset} ${sideStr} ${p.leverage.toFixed(0)}x: ${formatHours(p.hoursLeft)} left at current borrow rates. ` +
        `Liquidation price $${p.liquidationPriceUsd.toFixed(2)}, ${p.asset} $${p.markPriceUsd.toFixed(2)}. ` +
        (cappedTopUp > 0 ? `Add $${cappedTopUp.toFixed(0)} to make it about ${(p.targetHours / 24).toFixed(0)} days → ${link}` : `No top-up within your $${sub.max_topup_usd} cap would reach ${p.targetHours}h — consider raising your cap or closing.`);

      try {
        await sendMessage(sub.chat_id, text);
      } catch (err) {
        console.error(`sendMessage failed for chat ${sub.chat_id}, position ${p.positionPubkey}:`, err);
        continue; // don't record alert_log for a message that didn't actually send
      }
      await pool.query(
        `INSERT INTO alert_log (chat_id, position_pubkey, last_alerted_at) VALUES ($1,$2,now())
         ON CONFLICT (chat_id, position_pubkey) DO UPDATE SET last_alerted_at = now()`,
        [sub.chat_id, p.positionPubkey]
      );
      console.log(`Alerted chat ${sub.chat_id} for position ${p.positionPubkey}`);
    }
  }
}

async function alertLoop() {
  while (true) {
    await checkAlertsOnce().catch((err) => console.error("checkAlertsOnce failed:", err));
    await new Promise((r) => setTimeout(r, CHECK_INTERVAL_MS));
  }
}

Promise.all([pollUpdates(), alertLoop()]).catch((err) => {
  console.error(err);
  process.exit(1);
});
