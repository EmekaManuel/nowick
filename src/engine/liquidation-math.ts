// Pure functions for the liquidation-price math (PLAN.md "The math" section).
// bigint end to end; convert to float only at the display layer.
//
// RATE_POWER and BPS_POWER are passed in, not hardcoded — their real values must
// come from the verified on-chain IDL/constants (see docs/CHAIN.md) before this
// module is trusted for anything user-facing. Each public function is also run
// against decoded real events in decode-liquidation.ts as the source of truth.

export interface RateConstants {
  ratePower: bigint;
  bpsPower: bigint;
}

export function borrowFeeUsd(
  custodyCumulativeInterestRate: bigint,
  positionCumulativeInterestSnapshot: bigint,
  sizeUsd: bigint,
  { ratePower }: RateConstants
): bigint {
  return ((custodyCumulativeInterestRate - positionCumulativeInterestSnapshot) * sizeUsd) / ratePower;
}

export function closeFeeUsd(
  sizeUsd: bigint,
  decreasePositionBps: bigint,
  priceImpactFeeBps: bigint,
  { bpsPower }: RateConstants
): bigint {
  return (sizeUsd * (decreasePositionBps + priceImpactFeeBps)) / bpsPower;
}

export function maxLossUsd(sizeUsd: bigint, maxLeverage: bigint, closeFee: bigint, borrowFee: bigint): bigint {
  return sizeUsd / maxLeverage + closeFee + borrowFee;
}

/**
 * side: 1 for long, -1 for short. Jupiter's long liq price sits below entry;
 * short sits above — confirm the sign convention against a real decoded event
 * before trusting this for Watch/Save, per docs/CHAIN.md.
 */
export function liquidationPrice(
  entryPrice: bigint,
  maxLoss: bigint,
  collateralUsd: bigint,
  sizeUsd: bigint,
  side: 1 | -1
): bigint {
  const delta = maxLoss > collateralUsd ? maxLoss - collateralUsd : collateralUsd - maxLoss;
  const offset = (delta * entryPrice) / sizeUsd;
  return side === 1 ? entryPrice - offset : entryPrice + offset;
}

/** Dollars of liquidation-price movement per dollar of borrow fee (or added collateral). */
export function priceMovePerDollar(entryPrice: bigint, sizeUsd: bigint): number {
  return Number(entryPrice) / Number(sizeUsd);
}
