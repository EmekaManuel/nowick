// Telegram bot core, shared by the local long-polling script and the hosted webhook route
// (app/api/telegram/webhook). Env is read lazily so importing this never throws at build time.
//
// Setup is a guided conversation: paste a wallet, tap a price warning, tap a top-up limit. The
// step a chat is on lives in telegram_chat_state, because the webhook is stateless. The typed
// /watch <wallet> [hours] [max $] [price %] command still works for people who use it.
import { pool } from "../data/db.js";
import { getWatchData } from "../data/watch-data.js";
import { distanceToLiquidationPct } from "../engine/price-alert.js";

function api(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN not set");
  return `https://api.telegram.org/bot${token}`;
}

type Button = { text: string; url: string } | { text: string; callback_data: string };
type MessageOptions = {
  parse_mode?: "HTML";
  reply_markup?: { inline_keyboard: Button[][] };
};

/** One Telegram Bot API call. Replaceable so the conversation can be tested without Telegram. */
export type Transport = (method: string, body: Record<string, unknown>) => Promise<void>;

const httpTransport: Transport = async (method, body) => {
  const res = await fetch(`${api()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // fetch() only throws on network-level failure, never on a non-2xx response — without this
    // check a rejected message looks exactly like a successful send to every caller.
    const text = await res.text().catch(() => "<no body>");
    throw new Error(`Telegram ${method} failed: ${res.status} ${text}`);
  }
};

let transport: Transport = httpTransport;
export function setTransport(t: Transport | null) {
  transport = t ?? httpTransport;
}

export async function sendMessage(chatId: number | string, text: string, options?: MessageOptions) {
  await transport("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true, ...options });
}

export function telegramApi() {
  return api();
}

function isValidSolanaAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;

const DEFAULT_DISTANCE_PCT = 0.5; // matches the column default in db/schema.sql
const DEFAULT_HOURS = 6;
const USAGE = "Usage: /watch <wallet address> [fee warning hours] [max top-up $] [price warning %]";
const FOOTER = "No Wick never holds your funds. You sign every transaction yourself. Not financial advice.";

/** Commands shown in Telegram's "/" menu (registered by `pnpm telegram-webhook commands`). */
export const BOT_COMMANDS = [
  { command: "start", description: "Watch a wallet: paste it and pick your warnings" },
  { command: "list", description: "Wallets you're watching, with settings and stop" },
  { command: "stop", description: "Stop watching a wallet" },
];

// ---------------------------------------------------------------------------------------------
// Conversation state

type Step = "await_wallet" | "await_custom_max";
interface ChatState {
  step: Step | null;
  wallet: string | null;
  distance_pct: number | null;
}

let stateTableReady = false;
async function ensureStateTable() {
  if (stateTableReady) return;
  // Also in db/schema.sql; created here too so a deploy needs no separate migration step.
  await pool.query(`CREATE TABLE IF NOT EXISTS telegram_chat_state (
    chat_id      BIGINT PRIMARY KEY,
    step         TEXT,
    wallet       TEXT,
    distance_pct NUMERIC,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  stateTableReady = true;
}

async function getState(chatId: number): Promise<ChatState> {
  await ensureStateTable();
  const { rows } = await pool.query(`SELECT step, wallet, distance_pct FROM telegram_chat_state WHERE chat_id = $1`, [chatId]);
  const r = rows[0];
  return { step: r?.step ?? null, wallet: r?.wallet ?? null, distance_pct: r?.distance_pct != null ? Number(r.distance_pct) : null };
}

async function setState(chatId: number, s: Partial<ChatState>) {
  await ensureStateTable();
  const cur = await getState(chatId);
  const next = { ...cur, ...s };
  await pool.query(
    `INSERT INTO telegram_chat_state (chat_id, step, wallet, distance_pct, updated_at) VALUES ($1,$2,$3,$4,now())
     ON CONFLICT (chat_id) DO UPDATE SET step = $2, wallet = $3, distance_pct = $4, updated_at = now()`,
    [chatId, next.step, next.wallet, next.distance_pct]
  );
}

async function clearState(chatId: number) {
  await ensureStateTable();
  await pool.query(`DELETE FROM telegram_chat_state WHERE chat_id = $1`, [chatId]);
}

// ---------------------------------------------------------------------------------------------
// Conversation steps

async function askForWallet(chatId: number, intro: boolean) {
  await setState(chatId, { step: "await_wallet", wallet: null, distance_pct: null });
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM watch_subscriptions WHERE chat_id = $1`, [chatId]);
  const watching = rows[0]?.n ?? 0;
  const lines = intro
    ? [
        "<b>No Wick warns you before Jupiter Perps liquidates you.</b>",
        "",
        "I check your positions every minute and message you when the price gets close to your liquidation price, or when borrow fees are about to get there. Each warning links to a page where you can add collateral, signed in your own wallet.",
        "",
        "👉 <b>Paste your Solana wallet address to start.</b>",
      ]
    : ["👉 <b>Paste the Solana wallet address you want to watch.</b>"];
  if (watching > 0) lines.push("", `You're already watching ${watching} wallet${watching === 1 ? "" : "s"}. /list to see ${watching === 1 ? "it" : "them"}.`);
  if (intro) lines.push("", `<i>${FOOTER}</i>`);
  await sendMessage(chatId, lines.join("\n"), { parse_mode: "HTML" });
}

function positionLine(p: { asset: string; side: 1 | 2; leverage: number; liquidationPriceUsd: number; markPriceUsd: number }): string {
  const d = distanceToLiquidationPct(p.liquidationPriceUsd, p.markPriceUsd, p.side);
  return `• ${p.asset} ${p.side === 1 ? "long" : "short"} ${p.leverage.toFixed(0)}× · ${d <= 0 ? "at liquidation" : `${d.toFixed(2)}% from liquidation`}`;
}

const DISTANCE_CHOICES: [string, number][] = [
  ["0.5% away (recommended)", 0.5],
  ["1%", 1],
  ["2%", 2],
];

async function askForDistance(chatId: number, wallet: string, showPositions: boolean) {
  await setState(chatId, { step: null, wallet, distance_pct: null });
  const lines: string[] = [];
  if (showPositions) {
    let positions: Awaited<ReturnType<typeof getWatchData>> | null = null;
    try {
      positions = await getWatchData(wallet);
    } catch {
      positions = null;
    }
    if (positions == null) lines.push(`Couldn't read positions for ${short(wallet)} right now. I'll still watch it.`);
    else if (positions.length === 0) lines.push(`No open Jupiter Perps positions on ${short(wallet)} right now. I'll watch it and warn you once you open one.`);
    else lines.push(`Found ${positions.length} open position${positions.length === 1 ? "" : "s"} on ${short(wallet)}:`, ...positions.slice(0, 6).map(positionLine));
    lines.push("");
  }
  lines.push("<b>Step 1 of 2 · When should I warn you?</b>", "When the price is this close to your liquidation price:");
  await sendMessage(chatId, lines.join("\n"), {
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [{ text: DISTANCE_CHOICES[0][0], callback_data: `d:${DISTANCE_CHOICES[0][1]}` }],
        [
          { text: DISTANCE_CHOICES[1][0], callback_data: `d:${DISTANCE_CHOICES[1][1]}` },
          { text: DISTANCE_CHOICES[2][0], callback_data: `d:${DISTANCE_CHOICES[2][1]}` },
          { text: "Fees only", callback_data: "d:0" },
        ],
      ],
    },
  });
}

async function askForMax(chatId: number) {
  await sendMessage(chatId, "<b>Step 2 of 2 · Largest top-up to suggest?</b>\nEach warning suggests a top-up up to this amount. You still review and sign it yourself.", {
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "$25", callback_data: "m:25" },
          { text: "$50", callback_data: "m:50" },
          { text: "$100", callback_data: "m:100" },
        ],
        [{ text: "Type an amount", callback_data: "m:custom" }],
      ],
    },
  });
}

function manageButtons(wallet: string): Button[][] {
  return [
    [
      { text: "Change settings", callback_data: `s:${wallet}` },
      { text: "Stop watching", callback_data: `x:${wallet}` },
    ],
  ];
}

async function finish(chatId: number, wallet: string, distancePct: number, maxUsd: number) {
  const existing = await pool.query(`SELECT threshold_hours FROM watch_subscriptions WHERE chat_id = $1 AND wallet_address = $2`, [chatId, wallet]);
  const hours = existing.rows[0] ? Number(existing.rows[0].threshold_hours) : DEFAULT_HOURS;
  await pool.query(
    `INSERT INTO watch_subscriptions (chat_id, wallet_address, threshold_hours, max_topup_usd, distance_pct)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (chat_id, wallet_address) DO UPDATE SET threshold_hours = $3, max_topup_usd = $4, distance_pct = $5`,
    [chatId, wallet, hours, maxUsd, distancePct]
  );
  await clearState(chatId);
  const price = distancePct > 0 ? `• Price within <b>${distancePct}%</b> of liquidation` : "• Price warning off";
  await sendMessage(
    chatId,
    [`✅ <b>Watching ${short(wallet)}</b>`, "", "I'll message you here when:", price, `• Borrow fees leave less than <b>${hours} h</b>`, "", `Suggested top-ups up to <b>$${maxUsd}</b>. Checked every minute.`].join("\n"),
    { parse_mode: "HTML", reply_markup: { inline_keyboard: manageButtons(wallet) } }
  );
}

async function showList(chatId: number) {
  const { rows } = await pool.query(`SELECT wallet_address, threshold_hours, max_topup_usd, distance_pct FROM watch_subscriptions WHERE chat_id = $1 ORDER BY created_at`, [chatId]);
  if (rows.length === 0) {
    await sendMessage(chatId, "You're not watching any wallets yet. Paste a Solana wallet address to start.");
    await setState(chatId, { step: "await_wallet", wallet: null, distance_pct: null });
    return;
  }
  const lines = rows.map(
    (r: any) =>
      `<b>${short(r.wallet_address)}</b> · price ${Number(r.distance_pct) > 0 ? `within ${Number(r.distance_pct)}%` : "off"} · fees under ${Number(r.threshold_hours)} h · top-ups to $${Number(r.max_topup_usd)}`
  );
  const keyboard: Button[][] = rows.map((r: any) => [
    { text: `⚙ ${short(r.wallet_address)}`, callback_data: `s:${r.wallet_address}` },
    { text: "Stop", callback_data: `x:${r.wallet_address}` },
  ]);
  keyboard.push([{ text: "➕ Watch another wallet", callback_data: "new" }]);
  await sendMessage(chatId, ["<b>Wallets you're watching</b>", "", ...lines].join("\n"), { parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard } });
}

async function stopWatching(chatId: number, wallet: string) {
  const res = await pool.query(`DELETE FROM watch_subscriptions WHERE chat_id = $1 AND wallet_address = $2`, [chatId, wallet]);
  await sendMessage(chatId, res.rowCount ? `Stopped watching ${short(wallet)}. Paste another wallet any time.` : `You weren't watching ${short(wallet)}.`);
}

// ---------------------------------------------------------------------------------------------
// Entry points

/** A text message: a command, a pasted wallet, or an answer to the current step. */
export async function handleCommand(chatId: number, text: string) {
  const trimmed = text.trim();

  if (!trimmed.startsWith("/")) {
    const state = await getState(chatId);
    if (state.step === "await_custom_max") {
      const amount = Number(trimmed.replace(/[$,\s]/g, ""));
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000) {
        await sendMessage(chatId, "Send a dollar amount between 1 and 10000, for example 75.");
        return;
      }
      if (!state.wallet || state.distance_pct == null) {
        await askForWallet(chatId, false);
        return;
      }
      await finish(chatId, state.wallet, state.distance_pct, Math.round(amount));
      return;
    }
    if (isValidSolanaAddress(trimmed)) {
      await askForDistance(chatId, trimmed, true);
      return;
    }
    await sendMessage(chatId, "That doesn't look like a Solana wallet address. Copy it from Phantom, Solflare or Backpack and paste it here. It's 32 to 44 letters and numbers.");
    return;
  }

  const [rawCmd, ...args] = trimmed.split(/\s+/);
  const cmd = rawCmd.split("@")[0]; // "/watch@NowickSolanaBot" in group chats

  if (cmd === "/start" || cmd === "/help") {
    await askForWallet(chatId, true);
    return;
  }

  if (cmd === "/watch") {
    const wallet = args[0];
    if (!wallet) {
      await askForWallet(chatId, false);
      return;
    }
    if (!isValidSolanaAddress(wallet)) {
      await sendMessage(chatId, `That doesn't look like a Solana wallet address. Paste just the address, or: ${USAGE}`);
      return;
    }
    if (args.length === 1) {
      await askForDistance(chatId, wallet, true);
      return;
    }
    const thresholdHours = args[1] ? Number(args[1]) : DEFAULT_HOURS;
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
    await sendMessage(chatId, `Watching ${short(wallet)}. I'll warn you here ${price}when borrow fees leave fewer than ${thresholdHours}h. Top-ups capped at $${maxTopupUsd}.`, {
      reply_markup: { inline_keyboard: manageButtons(wallet) },
    });
    return;
  }

  if (cmd === "/stop") {
    const wallet = args[0];
    if (!wallet) {
      await showList(chatId);
      return;
    }
    await stopWatching(chatId, wallet);
    return;
  }

  if (cmd === "/list") {
    await showList(chatId);
    return;
  }

  await sendMessage(chatId, "I didn't recognise that command. Paste a wallet address to start, or /list to see the wallets you're watching.");
}

/** A tap on an inline button. `data` is the button's callback_data. */
export async function handleCallback(chatId: number, callbackId: string, messageId: number | undefined, data: string) {
  await transport("answerCallbackQuery", { callback_query_id: callbackId }).catch(() => {});
  // Remove the tapped keyboard so an old question can't be answered twice.
  if (messageId != null) await transport("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } }).catch(() => {});

  if (data === "new") {
    await askForWallet(chatId, false);
    return;
  }
  const [kind, value] = [data.slice(0, 1), data.slice(2)];
  const state = await getState(chatId);

  if (kind === "d") {
    const pct = Number(value);
    if (!state.wallet || !Number.isFinite(pct)) return askForWallet(chatId, false);
    await setState(chatId, { distance_pct: pct });
    await askForMax(chatId);
    return;
  }
  if (kind === "m") {
    if (!state.wallet || state.distance_pct == null) return askForWallet(chatId, false);
    if (value === "custom") {
      await setState(chatId, { step: "await_custom_max" });
      await sendMessage(chatId, "Type the largest top-up to suggest, in dollars. For example: 75");
      return;
    }
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return askForMax(chatId);
    await finish(chatId, state.wallet, state.distance_pct, amount);
    return;
  }
  if (kind === "s" && isValidSolanaAddress(value)) {
    await askForDistance(chatId, value, false);
    return;
  }
  if (kind === "x" && isValidSolanaAddress(value)) {
    await stopWatching(chatId, value);
    return;
  }
}

/** Any Telegram update, as delivered to the webhook or by getUpdates. */
export async function handleUpdate(update: any) {
  const text: unknown = update?.message?.text;
  const chatId: unknown = update?.message?.chat?.id;
  if (typeof text === "string" && typeof chatId === "number") {
    await handleCommand(chatId, text);
    return;
  }
  const cq = update?.callback_query;
  const cqChat: unknown = cq?.message?.chat?.id;
  if (cq && typeof cq.data === "string" && typeof cqChat === "number") {
    await handleCallback(cqChat, String(cq.id), cq.message?.message_id, cq.data);
  }
}
