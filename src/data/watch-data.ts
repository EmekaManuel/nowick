// Server-side data access for the Watch page (PLAN.md phase 4). Current position state comes
// from Jupiter's own public API (perps-api.jup.ag — proven accurate against real on-chain data
// in phase 0c), since it already does the work of resolving a wallet's open positions; the
// borrow-rate range (current + last-7-days min/max, for the hours-left range PLAN.md asks for)
// comes from our own recorder, which Jupiter's API doesn't expose.
import { pool } from "./db.js";
import { TOKEN_TO_CUSTODY } from "../chain/custodies.js";
import { RATE_POWER } from "../chain/constants.js";
import { hourlyRatesFromSnapshots, rateRange } from "../engine/borrow-rate.js";
import { hoursUntilLiquidation, topUpForTargetHours, priceMovePerDollar } from "../engine/liquidation-math.js";
import type { Side } from "../engine/types.js";

const DEFAULT_TARGET_HOURS = 96;
const RATE_WINDOW_DAYS = 7; // PLAN.md: range using the last 7 days' highest and lowest rates

export interface WatchPosition {
  positionPubkey: string;
  asset: string;
  side: Side;
  leverage: number;
  sizeUsd: number;
  collateralUsd: number;
  liquidationPriceUsd: number;
  markPriceUsd: number;
  /** Dollars the liquidation price moves per dollar of collateral (entry / size). */
  pricePerDollar: number;
  hoursLeft: number | null;
  hoursLeftRange: { min: number; max: number } | null;
  topUpForTargetUsd: number;
  targetHours: number;
}

export async function getWatchData(walletAddress: string): Promise<WatchPosition[]> {
  const res = await fetch(`https://perps-api.jup.ag/v1/positions?walletAddress=${walletAddress}&includeClosedPositions=false`, {
    headers: { "x-perps-api-version": "v2" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Jupiter positions API failed: ${res.status}`);
  const data = await res.json();

  const results: WatchPosition[] = [];
  for (const p of data.dataList ?? []) {
    const side: Side = p.side === "long" ? 1 : 2;
    const sizeUsd = Number(p.sizeUsd) / 1e6;
    const collateralUsd = Number(p.collateralUsd) / 1e6;
    const liquidationPriceUsd = Number(p.liquidationPriceUsd) / 1e6;
    const markPriceUsd = Number(p.markPriceUsd) / 1e6;
    const entryPriceUsd = Number(p.entryPriceUsd) / 1e6;
    const pricePerDollar = priceMovePerDollar(BigInt(Math.round(entryPriceUsd * 1e6)), BigInt(Math.round(sizeUsd * 1e6)));

    // The borrow rate that applies is the collateral custody's (USDC/USDT for shorts).
    const custodyPubkey = TOKEN_TO_CUSTODY[p.collateralToken];
    let hoursLeft: number | null = null;
    let hoursLeftRange: { min: number; max: number } | null = null;
    let topUpForTargetUsd = 0;

    if (custodyPubkey) {
      const { rows } = await pool.query(
        `SELECT taken_at, cumulative_interest_rate FROM custody_snapshots
         WHERE custody_pubkey = $1 AND taken_at >= now() - interval '${RATE_WINDOW_DAYS} days'
         ORDER BY taken_at`,
        [custodyPubkey]
      );
      const snapshots = rows.map((r: any) => ({
        takenAtMs: new Date(r.taken_at).getTime(),
        cumulativeInterestRate: BigInt(Math.round(Number(r.cumulative_interest_rate ?? 0))),
        oraclePriceUsd: null,
      }));

      const rates = hourlyRatesFromSnapshots(snapshots, BigInt(Math.round(sizeUsd * 1e6)), RATE_POWER);
      const range = rateRange(rates);

      if (range) {
        hoursLeft = hoursUntilLiquidation(liquidationPriceUsd, markPriceUsd, range.current, pricePerDollar, side);
        const hoursAtMin = hoursUntilLiquidation(liquidationPriceUsd, markPriceUsd, range.min, pricePerDollar, side);
        const hoursAtMax = hoursUntilLiquidation(liquidationPriceUsd, markPriceUsd, range.max, pricePerDollar, side);
        const finiteHours = [hoursAtMin, hoursAtMax].filter((h): h is number => h != null);
        if (finiteHours.length > 0) hoursLeftRange = { min: Math.min(...finiteHours), max: Math.max(...finiteHours) };

        topUpForTargetUsd = topUpForTargetHours(liquidationPriceUsd, markPriceUsd, range.current, pricePerDollar, side, DEFAULT_TARGET_HOURS);
      }
    }

    results.push({
      positionPubkey: p.positionPubkey,
      asset: p.asset,
      side,
      leverage: Number(p.leverage),
      sizeUsd,
      collateralUsd,
      liquidationPriceUsd,
      markPriceUsd,
      pricePerDollar,
      hoursLeft,
      hoursLeftRange,
      topUpForTargetUsd,
      targetHours: DEFAULT_TARGET_HOURS,
    });
  }

  return results;
}
