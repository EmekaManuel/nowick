// The price-distance warning: how close the market is to a position's liquidation price, and what
// collateral would widen the gap. Borrow fees take weeks to close the gap on most positions; a
// price move does it in minutes. Pure functions; floats are for display-level figures only.
import type { Side } from "./types.js";

/** The top-up aims for this multiple of the alert distance, so it doesn't re-trigger at once. */
export const TARGET_MULTIPLE = 3;
const REPEAT_MS = 60 * 60 * 1000;

/** Gap from market to liquidation price, as a percentage of market price. Zero or less: crossed. */
export function distanceToLiquidationPct(liqPriceUsd: number, markPriceUsd: number, side: Side): number {
  const gap = side === 1 ? markPriceUsd - liqPriceUsd : liqPriceUsd - markPriceUsd;
  return (gap / markPriceUsd) * 100;
}

/** Smallest collateral, rounded up to $5, that widens the gap to `targetPct` of market price.
 * Each dollar moves the liquidation price by `pricePerDollar` (entry / size). */
export function topUpForDistance(distancePct: number, targetPct: number, markPriceUsd: number, pricePerDollar: number): number {
  const shortfallUsd = ((targetPct - distancePct) / 100) * markPriceUsd;
  return shortfallUsd <= 0 ? 0 : Math.ceil(shortfallUsd / pricePerDollar / 5) * 5;
}

/** The gap, as a percentage, after adding `usd` of collateral. */
export function distanceAfterTopUp(distancePct: number, usd: number, markPriceUsd: number, pricePerDollar: number): number {
  return distancePct + ((usd * pricePerDollar) / markPriceUsd) * 100;
}

/** Due when inside the threshold and either not warned in the last hour, or the gap has since
 * halved. */
export function isPriceAlertDue(distancePct: number, thresholdPct: number, last: { distancePct: number; atMs: number } | null, nowMs: number): boolean {
  if (!(thresholdPct > 0) || distancePct >= thresholdPct) return false;
  if (!last) return true;
  return nowMs - last.atMs >= REPEAT_MS || distancePct <= last.distancePct / 2;
}

export function priceAlertTopUp(p: {
  markPriceUsd: number;
  distancePct: number;
  thresholdPct: number;
  pricePerDollar: number;
  maxUsd: number;
}) {
  const targetPct = p.thresholdPct * TARGET_MULTIPLE;
  const neededUsd = topUpForDistance(p.distancePct, targetPct, p.markPriceUsd, p.pricePerDollar);
  const suggestedUsd = Math.min(neededUsd, p.maxUsd);
  const afterPct = distanceAfterTopUp(p.distancePct, suggestedUsd, p.markPriceUsd, p.pricePerDollar);
  return { targetPct, neededUsd, suggestedUsd, afterPct };
}
