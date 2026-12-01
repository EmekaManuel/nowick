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

/**
 * Where every dollar of collateral went, for the event (typically a Liquidate or Decrease)
 * that ends a position's life. Fee fields (positionFeeUsd, fundingFeeUsd, priceImpactFeeUsd)
 * are cumulative-since-open on every event (docs/CHAIN.md phase 0d, confirmed to generalize
 * beyond just fundingFeeUsd), so only the LAST event's values are used — summing across events
 * double-counts. priceImpactFeeUsd is also already a *component* of positionFeeUsd, not
 * additional to it, so it's decomposed out rather than added again. The price move itself
 * (pnlDeltaUsd) is a separate, non-fee line needed to make the ledger balance: for a full
 * liquidation, starting − all fee lines − the price-move loss sums to exactly zero.
 */
export function buildLedger(events: PositionEvent[]): Ledger {
  const sorted = [...events].sort((a, b) => a.blockTimeMs - b.blockTimeMs);
  const last = sorted[sorted.length - 1];
  if (!last) return { entries: [], startingCollateralUsd: 0, endingCollateralUsd: 0 };

  const starting = usd(last.originalCollateralUsd ?? 0n);
  const baseCloseFee = usd(last.positionFeeUsd) - usd(last.priceImpactFeeUsd);

  const entries: LedgerEntry[] = [];
  if (baseCloseFee) entries.push({ label: "Position/close fee", amountUsd: -baseCloseFee });
  if (last.priceImpactFeeUsd) entries.push({ label: "Price impact fee", amountUsd: -usd(last.priceImpactFeeUsd) });
  if (last.fundingFeeUsd) entries.push({ label: "Borrow fee", amountUsd: -usd(last.fundingFeeUsd) });
  if (last.liquidationFeeUsd) entries.push({ label: "Liquidation fee", amountUsd: -usd(last.liquidationFeeUsd) });
  if (last.pnlDeltaUsd) {
    const signed = last.hasProfit ? usd(last.pnlDeltaUsd) : -usd(last.pnlDeltaUsd);
    entries.push({ label: "Price move", amountUsd: signed });
  }

  const ending = starting + entries.reduce((a, b) => a + b.amountUsd, 0);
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
  const dayStr = formatDuration(days);
  if (Math.abs(priceMovePct) <= 2) {
    return `${asset} moved ${moveStr}. There was no wick. Borrow fees moved your liquidation price $${liqPriceDeltaUsd.toFixed(2)} over ${dayStr}.`;
  }
  return `${asset} moved ${moveStr} over ${dayStr}, crossing your liquidation price.`;
}

function formatDuration(days: number): string {
  const minutes = Math.round(days * 24 * 60);
  if (minutes < 60) return `${Math.max(1, minutes)} minute${minutes === 1 ? "" : "s"}`;
  if (days < 1) {
    const hours = Math.round(days * 24);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  if (days === 1) return "1 day";
  return `${days.toFixed(1)} days`;
}

function usd(microUsd: bigint | number): number {
  return typeof microUsd === "bigint" ? Number(microUsd) / 1e6 : microUsd / 1e6;
}
