// Shared engine types. All USD/price fields are micro-USD integers (bigint) — the same
// 1e6 scale confirmed in docs/CHAIN.md ("LiquidateFullPositionEvent decode"). Convert to
// float only at the display layer.

export type Side = 1 | 2; // confirmed on-chain against real liquidations of both sides: 1 = Long, 2 = Short — docs/CHAIN.md.

export interface RateConstants {
  /** Divisor for (custody.cumulativeInterestRate - position.cumulativeInterestSnapshot) * sizeUsd. */
  ratePower: bigint;
  /** Divisor for bps fee calculations (confirmed as 10000 — docs/CHAIN.md). */
  bpsPower: bigint;
}

/** One decoded position event. Fee fields are what was collected at this event, not running totals
 * (docs/CHAIN.md "Event fees are per event"). */
export interface PositionEvent {
  signature: string;
  blockTimeMs: number;
  eventType: "IncreasePositionEvent" | "InstantIncreasePositionEvent" | "DecreasePositionEvent" | "InstantDecreasePositionEvent" | "LiquidateFullPositionEvent";
  /** Execution price of this event. */
  priceUsd: bigint;
  /** Increase events: gross collateral added, before the fee is taken. */
  collateralUsdDelta: bigint | null;
  /** Everything collected at this event: position fee plus borrow fee. */
  feeUsd: bigint;
  positionFeeUsd: bigint;
  fundingFeeUsd: bigint;
  /** A component of positionFeeUsd, not additional to it. */
  priceImpactFeeUsd: bigint;
  liquidationFeeUsd: bigint | null;
  /** Decrease/Liquidate: collateral before and after, as the program records it. */
  originalCollateralUsd: bigint | null;
  positionCollateralUsd: bigint | null;
  /** Decrease/Liquidate: value sent back to the owner. */
  transferAmountUsd: bigint | null;
  /** Price-based P&L (not fee-related) — (entry-trigger)*size/entry in sign per hasProfit. */
  pnlDeltaUsd: bigint | null;
  hasProfit: boolean | null;
}

/** One custody snapshot, shaped like a row from `custody_snapshots` (the phase 0f recorder). */
export interface CustodySnapshot {
  takenAtMs: number;
  cumulativeInterestRate: bigint;
  oraclePriceUsd: bigint | null; // micro-USD, from the recorder's market-stats capture
}

/** A point on the price/liquidation-price chart. exact=false is drawn dashed per PLAN.md. */
export interface PathPoint {
  atMs: number;
  liqPriceUsd: number; // float OK here — display-only
  priceUsd: number | null;
  exact: boolean;
}
