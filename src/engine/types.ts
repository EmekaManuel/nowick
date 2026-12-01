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

/** One position-lifecycle event, shaped like a row from the `position_events` table (phase 1 indexer). */
export interface PositionEvent {
  signature: string;
  blockTimeMs: number;
  eventType: "IncreasePositionEvent" | "InstantIncreasePositionEvent" | "DecreasePositionEvent" | "InstantDecreasePositionEvent" | "LiquidateFullPositionEvent";
  side: Side;
  /** Entry price (only present on Decrease/Liquidate events — docs/CHAIN.md). */
  entryPriceUsd: bigint | null;
  /** Trigger/execution price for this specific event. */
  triggerPriceUsd: bigint;
  sizeUsd: bigint;
  originalCollateralUsd: bigint | null;
  positionFeeUsd: bigint;
  fundingFeeUsd: bigint;
  priceImpactFeeUsd: bigint;
  liquidationFeeUsd: bigint | null;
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
