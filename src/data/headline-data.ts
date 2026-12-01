import { pool } from "./db.js";

export interface HeadlineStat {
  noWickLiquidations: number;
  totalLiquidations: number;
  pctNoWick: number;
}

/** Same query as db/headline_query.sql, callable from the app. */
export async function getHeadlineStat(): Promise<HeadlineStat | null> {
  const { rows } = await pool.query(`
    SELECT
      count(*) FILTER (WHERE abs(price_move_pct) <= 2) AS no_wick_liquidations,
      count(*) AS total_liquidations
    FROM position_events
    WHERE event_type = 'LiquidateFullPositionEvent'
      AND block_time >= now() - interval '7 days'
  `);
  const row = rows[0];
  if (!row || Number(row.total_liquidations) === 0) return null;
  return {
    noWickLiquidations: Number(row.no_wick_liquidations),
    totalLiquidations: Number(row.total_liquidations),
    pctNoWick: Math.round((Number(row.no_wick_liquidations) / Number(row.total_liquidations)) * 1000) / 10,
  };
}
