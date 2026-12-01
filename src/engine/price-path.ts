// Liquidation-price-over-time series, derived from the borrow-fee path (PLAN.md's "stepping
// each hour" chart). The close-fee component of maxLossUsd is only known exactly at execution
// (price impact isn't predictable ahead of time), so every point before the last uses a fixed,
// bps-only projection of it; the final point substitutes the real on-chain maxLoss, anchoring
// the curve exactly to the real liquidation price. Pure — callers pass in a FeePathPoint[].
import type { FeePathPoint } from "./borrow-fee-path.js";
import type { Side } from "./types.js";
import { liquidationPrice } from "./liquidation-math.js";

export interface LiqPricePathPoint {
  atMs: number;
  liqPriceUsd: number;
  exact: boolean;
}

export function buildLiqPricePath(params: {
  entryPriceUsd: bigint;
  sizeUsd: bigint;
  collateralUsd: bigint;
  maxLeverage: bigint;
  baseCloseFeeUsd: bigint;
  side: Side;
  feePath: FeePathPoint[];
  finalExactMaxLossUsd: bigint;
}): LiqPricePathPoint[] {
  const { entryPriceUsd, sizeUsd, collateralUsd, maxLeverage, baseCloseFeeUsd, side, feePath, finalExactMaxLossUsd } = params;

  return feePath.map((p, i) => {
    const isLast = i === feePath.length - 1;
    const borrowFeeUsdMicro = BigInt(Math.round(p.cumulativeFeeUsd * 1e6));
    const maxLoss = isLast ? finalExactMaxLossUsd : sizeUsd / maxLeverage + baseCloseFeeUsd + borrowFeeUsdMicro;
    const liqPrice = liquidationPrice(entryPriceUsd, maxLoss, collateralUsd, sizeUsd, side);
    return { atMs: p.atMs, liqPriceUsd: Number(liqPrice) / 1e6, exact: isLast ? true : p.exact };
  });
}
