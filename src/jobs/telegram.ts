// Telegram bot core, shared by the local long-polling script and the hosted webhook route
// (app/api/telegram/webhook). Env is read lazily so importing this never throws at build time.
import { pool } from "../data/db.js";

function api(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN not set");
  return `https://api.telegram.org/bot${token}`;
}

export async function sendMessage(chatId: number | string, text: string) {
  const res = await fetch(`${api()}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // fetch() only throws on network-level failure, never on a non-2xx response — without this
    // check a rejected message looks exactly like a successful send to every caller.
    const body = await res.text().catch(() => "<no body>");
    throw new Error(`Telegram sendMessage failed: ${res.status} ${body}`);
  }
}

export function telegramApi() {
  return api();
}

function isValidSolanaAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;

export async function handleCommand(chatId: number, text: string) {
  const [rawCmd, ...args] = text.trim().split(/\s+/);
  const cmd = rawCmd.split("@")[0]; // "/watch@NowickSolanaBot" in group chats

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
    if (!Number.isFinite(thresholdHours) || thresholdHours <= 0 || !Number.isFinite(maxTopupUsd) || maxTopupUsd <= 0) {
      await sendMessage(chatId, "Threshold hours and max top-up must be positive numbers. Usage: /watch <wallet address> [threshold hours] [max top-up $]");
      return;
    }
    await pool.query(
      `INSERT INTO watch_subscriptions (chat_id, wallet_address, threshold_hours, max_topup_usd)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (chat_id, wallet_address) DO UPDATE SET threshold_hours = $3, max_topup_usd = $4`,
      [chatId, wallet, thresholdHours, maxTopupUsd]
    );
    await sendMessage(chatId, `Watching ${short(wallet)}. I'll alert you here when a position has fewer than ${thresholdHours}h left, with a top-up capped at $${maxTopupUsd}.`);
    return;
  }

  if (cmd === "/stop") {
    const wallet = args[0];
    if (!wallet) {
      await sendMessage(chatId, "Usage: /stop <wallet address>");
      return;
    }
    await pool.query(`DELETE FROM watch_subscriptions WHERE chat_id = $1 AND wallet_address = $2`, [chatId, wallet]);
    await sendMessage(chatId, `Stopped watching ${short(wallet)}.`);
    return;
  }

  if (cmd === "/list") {
    const { rows } = await pool.query(`SELECT wallet_address, threshold_hours, max_topup_usd FROM watch_subscriptions WHERE chat_id = $1`, [chatId]);
    if (rows.length === 0) {
      await sendMessage(chatId, "Not watching any wallets yet. /watch <wallet address> to start.");
      return;
    }
    await sendMessage(chatId, rows.map((r: any) => `${short(r.wallet_address)} — alert under ${r.threshold_hours}h, top-up capped at $${r.max_topup_usd}`).join("\n"));
    return;
  }

  await sendMessage(chatId, "Unknown command. /start for help.");
}
