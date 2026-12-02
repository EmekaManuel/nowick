// One alert pass over every subscription. Two independent warnings per position:
//   price: the market is within the user's distance of the liquidation price (repeats hourly)
//   fees:  borrow fees alone would close the gap within the user's hours (6-hour cooldown)
// Called every minute by the hosted tick and by scripts/telegram-bot.ts locally.
import { pool } from "../data/db.js";
import { getWatchData, type WatchPosition } from "../data/watch-data.js";
import { sendMessage } from "./telegram.js";
import { signCapToken } from "../chain/cap-token.js";
import { distanceToLiquidationPct, isPriceAlertDue, priceAlertText } from "../engine/price-alert.js";

const COOLDOWN_HOURS = Number(process.env.ALERT_COOLDOWN_HOURS ?? 6);
const DRY_RUN = process.env.ALERTS_DRY_RUN === "1";

interface Subscription {
  id: string;
  chat_id: string;
  wallet_address: string;
  threshold_hours: string;
  max_topup_usd: string;
  distance_pct: string;
}

function formatHours(h: number): string {
  if (h < 1) return `about ${Math.round(h * 60)} minutes`;
  return `about ${h < 10 ? h.toFixed(1) : Math.round(h)} hours`;
}

/** The signed token ties the link to this subscription, so Save can enforce its maximum. */
function saveLink(sub: Subscription, position: string, usd: number): string {
  const baseUrl = process.env.BASE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const cap = signCapToken(sub.id, position, process.env.TELEGRAM_BOT_TOKEN ?? "dry-run");
  return `${baseUrl}/save/${position}?a=${cap}&usd=${usd}`;
}

async function deliver(sub: Subscription, text: string): Promise<boolean> {
  if (DRY_RUN) {
    console.log(`[alerts] DRY RUN would send to ${sub.chat_id}: ${text}`);
    return false;
  }
  try {
    await sendMessage(sub.chat_id, text);
    return true;
  } catch (err) {
    console.error(`[alerts] sendMessage failed for chat ${sub.chat_id}:`, err);
    return false; // not recorded, so it is tried again
  }
}

async function priceAlert(sub: Subscription, p: WatchPosition): Promise<boolean> {
  const distancePct = distanceToLiquidationPct(p.liquidationPriceUsd, p.markPriceUsd, p.side);
  const thresholdPct = Number(sub.distance_pct);
  const { rows } = await pool.query(`SELECT distance_pct, last_alerted_at FROM price_alert_log WHERE chat_id = $1 AND position_pubkey = $2`, [sub.chat_id, p.positionPubkey]);
  const last = rows[0] ? { distancePct: Number(rows[0].distance_pct), atMs: new Date(rows[0].last_alerted_at).getTime() } : null;
  if (!isPriceAlertDue(distancePct, thresholdPct, last, Date.now())) return false;

  const { text, suggestedUsd } = priceAlertText({
    asset: p.asset,
    side: p.side,
    leverage: p.leverage,
    liqPriceUsd: p.liquidationPriceUsd,
    markPriceUsd: p.markPriceUsd,
    distancePct,
    thresholdPct,
    pricePerDollar: p.pricePerDollar,
    maxUsd: Number(sub.max_topup_usd),
  });
  if (!(await deliver(sub, `${text} → ${saveLink(sub, p.positionPubkey, suggestedUsd)}`))) return false;
  await pool.query(
    `INSERT INTO price_alert_log (chat_id, position_pubkey, distance_pct, last_alerted_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (chat_id, position_pubkey) DO UPDATE SET distance_pct = $3, last_alerted_at = now()`,
    [sub.chat_id, p.positionPubkey, distancePct]
  );
  return true;
}

async function feeAlert(sub: Subscription, p: WatchPosition): Promise<boolean> {
  if (p.hoursLeft == null || p.hoursLeft >= Number(sub.threshold_hours)) return false;
  const { rows: last } = await pool.query(`SELECT last_alerted_at FROM alert_log WHERE chat_id = $1 AND position_pubkey = $2`, [sub.chat_id, p.positionPubkey]);
  if (last[0] && Date.now() - new Date(last[0].last_alerted_at).getTime() < COOLDOWN_HOURS * 3_600_000) return false;

  const max = Number(sub.max_topup_usd);
  const needed = Math.ceil(p.topUpForTargetUsd);
  const days = (p.targetHours / 24).toFixed(0);
  const link = saveLink(sub, p.positionPubkey, needed > 0 ? Math.min(needed, max) : max);
  const text =
    `${p.asset} ${p.side === 1 ? "long" : "short"} ${p.leverage.toFixed(0)}x: ${formatHours(p.hoursLeft)} left at current borrow rates. ` +
    `Liquidation price $${p.liquidationPriceUsd.toFixed(2)}, ${p.asset} $${p.markPriceUsd.toFixed(2)}. ` +
    (needed <= 0
      ? `Add collateral → ${link}`
      : needed <= max
        ? `Add $${needed} to make it about ${days} days → ${link}`
        : `About ${days} days needs $${needed}, over your $${max} maximum. Add up to $${max} → ${link}`);

  if (!(await deliver(sub, text))) return false;
  await pool.query(
    `INSERT INTO alert_log (chat_id, position_pubkey, last_alerted_at) VALUES ($1,$2,now())
     ON CONFLICT (chat_id, position_pubkey) DO UPDATE SET last_alerted_at = now()`,
    [sub.chat_id, p.positionPubkey]
  );
  return true;
}

export async function alertsOnce(): Promise<number> {
  const { rows: subs } = await pool.query<Subscription>(`SELECT id, chat_id, wallet_address, threshold_hours, max_topup_usd, distance_pct FROM watch_subscriptions`);
  let sent = 0;

  for (const sub of subs) {
    let positions;
    try {
      positions = await getWatchData(sub.wallet_address);
    } catch (err) {
      console.error(`[alerts] getWatchData failed for ${sub.wallet_address}:`, err instanceof Error ? err.message : err);
      continue;
    }
    for (const p of positions) {
      for (const warn of [priceAlert, feeAlert]) {
        if (await warn(sub, p)) {
          sent++;
          console.log(`[alerts] ${warn.name} sent to chat ${sub.chat_id} for position ${p.positionPubkey}`);
        }
      }
    }
  }
  return sent;
}
