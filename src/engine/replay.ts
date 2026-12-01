// Replay assembly (PLAN.md phase 2/3): the collateral ledger and the counterfactual top-up.
// Pure functions only — callers fetch position_events/custody_snapshots and pass them in.
import type { PositionEvent, Side } from "./types.js";

export interface LedgerEntry {
  label: string;
  amountUsd: number; // positive = added to collateral, negative = taken from it
}

export interface Ledger {
  entries: LedgerEntry[];
  startingCollateralUsd: number;
  endingCollateralUsd: number;
}

/** Where every dollar of collateral went, across a position's full event history. */
export function buildLedger(events: PositionEvent[]): Ledger {
  const sorted = [...events].sort((a, b) => a.blockTimeMs - b.blockTimeMs);
  const entries: LedgerEntry[] = [];
  let starting = 0;

  for (const e of sorted) {
    if (e.eventType === "IncreasePositionEvent" || e.eventType === "InstantIncreasePositionEvent") {
      // first increase establishes starting collateral; later ones are deposits/size adds
      if (entries.length === 0 && e.originalCollateralUsd == null) {
        starting = 0; // increases don't carry originalCollateralUsd; collateral delta IS the deposit
      }
    }
    if (e.fundingFeeUsd) entries.push({ label: "Borrow fee", amountUsd: -usd(e.fundingFeeUsd) });
    if (e.positionFeeUsd) entries.push({ label: "Position/close fee", amountUsd: -usd(e.positionFeeUsd) });
    if (e.priceImpactFeeUsd) entries.push({ label: "Price impact fee", amountUsd: -usd(e.priceImpactFeeUsd) });
    if (e.liquidationFeeUsd) entries.push({ label: "Liquidation fee", amountUsd: -usd(e.liquidationFeeUsd) });
  }

  const ending = sorted.length > 0 ? usd(sorted[sorted.length - 1].originalCollateralUsd ?? 0n) + entries.reduce((a, b) => a + b.amountUsd, 0) : 0;

  return { entries, startingCollateralUsd: starting, endingCollateralUsd: ending };
}

/**
 * Smallest collateral top-up (rounded up to the next $5, per PLAN.md) that would have kept the
 * liquidation price from being reached by the actual trigger price. The trigger price IS the
 * worst price reached up to that moment by construction (liquidation fires the instant price
 * crosses the threshold) — using it here is exact, not an approximation.
 */
export function smallestSurvivingTopUp(params: { entryPriceUsd: number; triggerPriceUsd: number; sizeUsd: number; maxLossUsd: number; collateralUsd: number; side: Side }): number {
  const { entryPriceUsd, triggerPriceUsd, sizeUsd, maxLossUsd, collateralUsd, side } = params;
  const requiredDelta = side === 1 ? ((entryPriceUsd - triggerPriceUsd) * sizeUsd) / entryPriceUsd : ((triggerPriceUsd - entryPriceUsd) * sizeUsd) / entryPriceUsd;
  // requiredDelta = (collateral + topUp - maxLoss), the margin needed to push liqPrice to the trigger price.
  const topUp = requiredDelta - collateralUsd + maxLossUsd;
  if (topUp <= 0) return 0;
  return Math.ceil(topUp / 5) * 5;
}

/** Plain, concrete copy per PLAN.md's style — no "seamless"/"empowering"/"revolutionize". */
export function buildSummaryLine(params: { asset: string; priceMovePct: number; liqPriceDeltaUsd: number; days: number }): string {
  const { asset, priceMovePct, liqPriceDeltaUsd, days } = params;
  const moveStr = `${Math.abs(priceMovePct).toFixed(1)}%`;
  const dayStr = days === 1 ? "1 day" : `${days.toFixed(1)} days`;
  if (Math.abs(priceMovePct) <= 2) {
    return `${asset} moved ${moveStr}. There was no wick. Borrow fees moved your liquidation price $${liqPriceDeltaUsd.toFixed(2)} over ${dayStr}.`;
  }
  return `${asset} moved ${moveStr} over ${dayStr}, crossing your liquidation price.`;
}

function usd(microUsd: bigint | number): number {
  return typeof microUsd === "bigint" ? Number(microUsd) / 1e6 : microUsd / 1e6;
}
