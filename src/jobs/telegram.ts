// Telegram bot core, shared by the local long-polling script and the hosted webhook route
// (app/api/telegram/webhook). Env is read lazily so importing this never throws at build time.
import { pool } from "../data/db.js";

function api(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN not set");
  return `https://api.telegram.org/bot${token}`;
}

type MessageOptions = {
  parse_mode: "HTML";
  reply_markup: { inline_keyboard: { text: string; url: string }[][] };
};

export async function sendMessage(chatId: number | string, text: string, options?: MessageOptions) {
  const res = await fetch(`${api()}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true, ...options }),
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

const DEFAULT_DISTANCE_PCT = 0.5; // matches the column default in db/schema.sql
const USAGE = "Usage: /watch <wallet address> [fee warning hours] [max top-up $] [price warning %]";

export async function handleCommand(chatId: number, text: string) {
  const [rawCmd, ...args] = text.trim().split(/\s+/);
  const cmd = rawCmd.split("@")[0]; // "/watch@NowickSolanaBot" in group chats

  if (cmd === "/start") {
    await sendMessage(
      chatId,
      "No Wick watches your Jupiter Perps positions and warns you when the price gets close to your liquidation price, or when borrow fees alone are about to reach it.\n\n" +
        `/watch <wallet> [fee warning hours, default 6] [max top-up $, default 50] [price warning %, default ${DEFAULT_DISTANCE_PCT}, 0 = off]\n` +
        "/stop <wallet>\n" +
        "/list\n\n" +
        "No Wick never holds your funds. You sign every transaction yourself. Not financial advice."
    );
    return;
  }

  if (cmd === "/watch") {
    const wallet = args[0];
    if (!wallet || !isValidSolanaAddress(wallet)) {
      await sendMessage(chatId, USAGE);
      return;
    }
    const thresholdHours = args[1] ? Number(args[1]) : 6;
    const maxTopupUsd = args[2] ? Number(args[2]) : 50;
    const distancePct = args[3] ? Number(args[3].replace(/%$/, "")) : DEFAULT_DISTANCE_PCT;
    if (!Number.isFinite(thresholdHours) || thresholdHours <= 0 || !Number.isFinite(maxTopupUsd) || maxTopupUsd <= 0) {
      await sendMessage(chatId, `Hours and max top-up must be positive numbers. ${USAGE}`);
      return;
    }
    if (!Number.isFinite(distancePct) || distancePct < 0 || distancePct > 20) {
      await sendMessage(chatId, `The price warning is a percentage from 0 (off) to 20. ${USAGE}`);
      return;
    }
    await pool.query(
      `INSERT INTO watch_subscriptions (chat_id, wallet_address, threshold_hours, max_topup_usd, distance_pct)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (chat_id, wallet_address) DO UPDATE SET threshold_hours = $3, max_topup_usd = $4, distance_pct = $5`,
      [chatId, wallet, thresholdHours, maxTopupUsd, distancePct]
    );
    const price = distancePct > 0 ? `when the price is within ${distancePct}% of a liquidation price, or ` : "";
    await sendMessage(chatId, `Watching ${short(wallet)}. I'll warn you here ${price}when borrow fees leave fewer than ${thresholdHours}h. Top-ups capped at $${maxTopupUsd}.`);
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
    const { rows } = await pool.query(`SELECT wallet_address, threshold_hours, max_topup_usd, distance_pct FROM watch_subscriptions WHERE chat_id = $1`, [chatId]);
    if (rows.length === 0) {
      await sendMessage(chatId, "Not watching any wallets yet. /watch <wallet address> to start.");
      return;
    }
    await sendMessage(chatId, rows.map((r: any) => `${short(r.wallet_address)}: price warning ${Number(r.distance_pct) > 0 ? `within ${r.distance_pct}%` : "off"}, fee warning under ${r.threshold_hours}h, top-up capped at $${r.max_topup_usd}`).join("\n"));
    return;
  }

  await sendMessage(chatId, "Unknown command. /start for help.");
}
