import { pool } from "./db.js";
import { CUSTODY_TO_ASSET } from "../chain/custodies.js";

// position_open_time is the open of the current trade cycle (typed column; see db/schema.sql).
const OPEN_TIME_SQL = `extract(epoch FROM position_open_time)`;

export interface HeadlineStat {
  totalLiquidations: number;
  withinTwoPct: number;
  pctWithinTwo: number;
  medianLifeHours: number | null;
  pctUnderOneHour: number;
  pctOverOneDay: number;
  medianBorrowFeePctOfCollateral: number | null;
}

/**
 * Everything here is measured from indexed on-chain LiquidateFullPositionEvents over the last 7
 * days. Deliberately reports lifetime and borrow-fee share alongside the "within 2%" figure:
 * the data shows most of these were short-lived near-max-leverage positions, not positions
 * ground down by borrow fees, and the landing page must not imply otherwise.
 * The borrow-fee share uses the liquidation event's fee only, which is what was charged since the
 * position was last changed (docs/CHAIN.md "Event fees are per event"). The hosted database has no
 * earlier events, so it is labelled that way rather than as a whole-trade figure.
 */
export async function getHeadlineStat(): Promise<HeadlineStat | null> {
  const { rows } = await pool.query(`
    WITH l AS (
      SELECT abs(price_move_pct) AS move,
             funding_fee_usd::numeric / NULLIF(original_collateral_usd::numeric, 0) AS fund_share,
             (extract(epoch FROM block_time) - (${OPEN_TIME_SQL})) / 3600.0 AS life_h
      FROM position_events
      WHERE event_type = 'LiquidateFullPositionEvent' AND block_time >= now() - interval '7 days'
    )
    SELECT count(*) AS total,
           count(*) FILTER (WHERE move <= 2) AS within_two,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY life_h) AS median_life_h,
           count(*) FILTER (WHERE life_h < 1) AS under_1h,
           count(*) FILTER (WHERE life_h > 24) AS over_1d,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY fund_share) AS median_fund_share
    FROM l`);
  const r = rows[0];
  const total = Number(r?.total ?? 0);
  if (!total) return null;
  const pct = (n: number) => Math.round((n / total) * 1000) / 10;
  return {
    totalLiquidations: total,
    withinTwoPct: Number(r.within_two),
    pctWithinTwo: pct(Number(r.within_two)),
    medianLifeHours: r.median_life_h != null ? Number(r.median_life_h) : null,
    pctUnderOneHour: pct(Number(r.under_1h)),
    pctOverOneDay: pct(Number(r.over_1d)),
    medianBorrowFeePctOfCollateral: r.median_fund_share != null ? Number(r.median_fund_share) * 100 : null,
  };
}

export interface RecentLiquidation {
  signature: string;
  asset: string;
  side: 1 | 2;
  movePct: number;
  lifeMinutes: number;
  collateralUsd: number;
  sizeUsd: number;
  blockTimeMs: number;
}

export async function getRecentLiquidations(limit = 8): Promise<RecentLiquidation[]> {
  const { rows } = await pool.query(
    `SELECT signature, custody_pubkey, side, price_move_pct, original_collateral_usd, size_usd, block_time,
            (extract(epoch FROM block_time) - (${OPEN_TIME_SQL})) / 60.0 AS life_min
     FROM position_events
     WHERE event_type = 'LiquidateFullPositionEvent' AND abs(price_move_pct) <= 2
     ORDER BY block_time DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r: any) => ({
    signature: r.signature,
    asset: CUSTODY_TO_ASSET[r.custody_pubkey] ?? "?",
    side: r.side === 1 ? 1 : 2,
    movePct: Math.abs(Number(r.price_move_pct)),
    lifeMinutes: Math.max(0, Math.round(Number(r.life_min))),
    collateralUsd: Number(r.original_collateral_usd) / 1e6,
    sizeUsd: Number(r.size_usd) / 1e6,
    blockTimeMs: new Date(r.block_time).getTime(),
  }));
}
