// Liquidation-price math (PLAN.md "The math" section), confirmed against 7 real mainnet
// liquidations — see docs/CHAIN.md "LiquidateFullPositionEvent decode". bigint end to end;
// convert to float only at the display layer.
//
// Confirmed formula: maxLossUsd = sizeUsd/maxLeverage + positionFeeUsd + fundingFeeUsd.
// NOT "+ priceImpactFeeUsd" as well — positionFeeUsd already includes it (confirmed: base
// close fee alone is sizeUsd*decreasePositionBps/bpsPower, and positionFeeUsd minus that
// equals priceImpactFeeUsd almost exactly; adding both double-counts it). liquidationFeeUsd
// is NOT part of maxLossUsd (tested, made every prediction worse).

import type { RateConstants, Side } from "./types.js";

/** Projected borrow fee from raw custody/position state — used when no real event fee is
 * available yet (e.g. Watch's hours-left projection). Prefer a real event's fundingFeeUsd when
 * one exists; this is the fallback for projecting forward in time. */
export function projectedBorrowFeeUsd(
  custodyCumulativeInterestRate: bigint,
  positionCumulativeInterestSnapshot: bigint,
  sizeUsd: bigint,
  { ratePower }: RateConstants
): bigint {
  return ((custodyCumulativeInterestRate - positionCumulativeInterestSnapshot) * sizeUsd) / ratePower;
}

/** Base close fee (bps portion only — excludes price impact, which isn't knowable until
 * execution). Combine with a real event's priceImpactFeeUsd when available. */
export function baseCloseFeeUsd(sizeUsd: bigint, decreasePositionBps: bigint, { bpsPower }: RateConstants): bigint {
  return (sizeUsd * decreasePositionBps) / bpsPower;
}

export function maxLossUsd(sizeUsd: bigint, maxLeverage: bigint, positionFeeUsd: bigint, fundingFeeUsd: bigint): bigint {
  return sizeUsd / maxLeverage + positionFeeUsd + fundingFeeUsd;
}

/**
 * Confirmed against real liquidations of both sides (docs/CHAIN.md): side 1 = Long sits
 * liqPrice below entry (entry - offset); side 2 = Short sits above (entry + offset).
 */
export function liquidationPrice(entryPrice: bigint, maxLoss: bigint, collateralUsd: bigint, sizeUsd: bigint, side: Side): bigint {
  const delta = maxLoss > collateralUsd ? maxLoss - collateralUsd : collateralUsd - maxLoss;
  const offset = (delta * entryPrice) / sizeUsd;
  return side === 1 ? entryPrice - offset : entryPrice + offset;
}

/** Dollars the liquidation price moves per dollar of borrow fee (or added collateral). */
export function priceMovePerDollar(entryPrice: bigint, sizeUsd: bigint): number {
  return Number(entryPrice) / Number(sizeUsd);
}

/**
 * Watch's "hours left": solve for t (hours) where liqPrice(t) reaches marketPrice, given the
 * liquidation price moves at `hourlyBorrowFeeUsd * priceMovePerDollar` per hour. Returns null if
 * already past (shouldn't happen for an open position) or if the rate is zero/negative (price
 * moving away — position getting safer, not closer to liquidation).
 */
export function hoursUntilLiquidation(currentLiqPriceUsd: number, marketPriceUsd: number, hourlyBorrowFeeUsd: number, pricePerDollar: number, side: Side): number | null {
  const hourlyMoveUsd = hourlyBorrowFeeUsd * pricePerDollar;
  if (hourlyMoveUsd <= 0) return null;
  const gap = side === 1 ? marketPriceUsd - currentLiqPriceUsd : currentLiqPriceUsd - marketPriceUsd;
  if (gap <= 0) return 0; // already at/through the liquidation price
  return gap / hourlyMoveUsd;
}

/**
 * Save's top-up amount: smallest collateral addition so hours-left >= targetHours, rounded up
 * to the next $5 (PLAN.md). Collateral added moves the liquidation price by the same
 * $-per-dollar rate as a borrow fee, just in the opposite direction.
 */
export function topUpForTargetHours(currentLiqPriceUsd: number, marketPriceUsd: number, hourlyBorrowFeeUsd: number, pricePerDollar: number, side: Side, targetHours: number): number {
  const requiredGapUsd = hourlyBorrowFeeUsd * pricePerDollar * targetHours;
  const currentGapUsd = side === 1 ? marketPriceUsd - currentLiqPriceUsd : currentLiqPriceUsd - marketPriceUsd;
  const shortfallUsd = requiredGapUsd - currentGapUsd;
  if (shortfallUsd <= 0) return 0;
  const dollars = shortfallUsd / pricePerDollar;
  return Math.ceil(dollars / 5) * 5;
}
