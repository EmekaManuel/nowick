// One alert pass: for every subscription, send the PLAN.md-style alert for any position whose
// hours-left is under the user's threshold, with a per-position cooldown. Called every cycle by
// scripts/telegram-bot.ts (local) and scripts/worker.ts (hosted).
import { pool } from "../data/db.js";
import { getWatchData } from "../data/watch-data.js";
import { sendMessage } from "./telegram.js";

const COOLDOWN_HOURS = Number(process.env.ALERT_COOLDOWN_HOURS ?? 6);
const DRY_RUN = process.env.ALERTS_DRY_RUN === "1";

function formatHours(h: number): string {
  if (h < 1) return `about ${Math.round(h * 60)} minutes`;
  return `about ${h < 10 ? h.toFixed(1) : Math.round(h)} hours`;
}

export async function alertsOnce(): Promise<number> {
  const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
  const { rows: subs } = await pool.query(`SELECT chat_id, wallet_address, threshold_hours, max_topup_usd FROM watch_subscriptions`);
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
      if (p.hoursLeft == null || p.hoursLeft >= Number(sub.threshold_hours)) continue;

      const { rows: last } = await pool.query(`SELECT last_alerted_at FROM alert_log WHERE chat_id = $1 AND position_pubkey = $2`, [sub.chat_id, p.positionPubkey]);
      if (last[0] && Date.now() - new Date(last[0].last_alerted_at).getTime() < COOLDOWN_HOURS * 3_600_000) continue;

      const cappedTopUp = Math.min(p.topUpForTargetUsd, Number(sub.max_topup_usd));
      const text =
        `${p.asset} ${p.side === 1 ? "long" : "short"} ${p.leverage.toFixed(0)}x: ${formatHours(p.hoursLeft)} left at current borrow rates. ` +
        `Liquidation price $${p.liquidationPriceUsd.toFixed(2)}, ${p.asset} $${p.markPriceUsd.toFixed(2)}. ` +
        (cappedTopUp > 0
          ? `Add $${cappedTopUp.toFixed(0)} to make it about ${(p.targetHours / 24).toFixed(0)} days → ${baseUrl}/save/${p.positionPubkey}`
          : `No top-up within your $${sub.max_topup_usd} cap would reach ${p.targetHours}h — consider raising your cap or closing.`);

      if (DRY_RUN) {
        console.log(`[alerts] DRY RUN would send to ${sub.chat_id}: ${text}`);
        continue;
      }
      try {
        await sendMessage(sub.chat_id, text);
      } catch (err) {
        console.error(`[alerts] sendMessage failed for chat ${sub.chat_id}, position ${p.positionPubkey}:`, err);
        continue; // don't record alert_log for a message that didn't actually send
      }
      await pool.query(
        `INSERT INTO alert_log (chat_id, position_pubkey, last_alerted_at) VALUES ($1,$2,now())
         ON CONFLICT (chat_id, position_pubkey) DO UPDATE SET last_alerted_at = now()`,
        [sub.chat_id, p.positionPubkey]
      );
      sent++;
      console.log(`[alerts] alerted chat ${sub.chat_id} for position ${p.positionPubkey}`);
    }
  }
  return sent;
}
