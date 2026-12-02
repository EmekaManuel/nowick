// Liquidation-price-over-time series, derived from the borrow-fee path (PLAN.md's "stepping
// each hour" chart). The close-fee component of maxLossUsd is held at one value along the path, so
// the line moves only with borrow fees; the final point substitutes the real on-chain maxLoss,
// anchoring the curve exactly to the real liquidation price. Pure — callers pass in a FeePathPoint[].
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
  closeFeeUsd: bigint;
  side: Side;
  feePath: FeePathPoint[];
  finalExactMaxLossUsd: bigint;
}): LiqPricePathPoint[] {
  const { entryPriceUsd, sizeUsd, collateralUsd, maxLeverage, side, feePath, finalExactMaxLossUsd, closeFeeUsd } = params;

  return feePath.map((p, i) => {
    const isLast = i === feePath.length - 1;
    const borrowFeeUsdMicro = BigInt(Math.round(p.cumulativeFeeUsd * 1e6));
    const maxLoss = isLast ? finalExactMaxLossUsd : sizeUsd / maxLeverage + closeFeeUsd + borrowFeeUsdMicro;
    const liqPrice = liquidationPrice(entryPriceUsd, maxLoss, collateralUsd, sizeUsd, side);
    return { atMs: p.atMs, liqPriceUsd: Number(liqPrice) / 1e6, exact: isLast ? true : p.exact };
  });
}
