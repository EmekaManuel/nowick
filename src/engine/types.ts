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
  /**
   * Confirmed cumulative-since-open, not a per-event incremental charge (same behavior
   * proven for fundingFeeUsd in docs/CHAIN.md phase 0d, generalized here: an event's own
   * positionFeeUsd was observed byte-identical to its position's immediately preceding
   * event when no deposit happened in between). Only the position's LAST event's value
   * is meaningful for a total — summing this field across events double-counts.
   */
  positionFeeUsd: bigint;
  /** Cumulative-since-open — same caveat as positionFeeUsd. */
  fundingFeeUsd: bigint;
  /** Cumulative-since-open, and already a *component* of positionFeeUsd, not additional to it. */
  priceImpactFeeUsd: bigint;
  liquidationFeeUsd: bigint | null;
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
