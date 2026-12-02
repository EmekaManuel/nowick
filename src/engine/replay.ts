// Replay assembly (PLAN.md phase 2/3): the collateral ledger and the counterfactual top-up.
// Pure functions only — callers fetch the events and pass them in.
import type { PositionEvent, Side } from "./types.js";

export interface LedgerEntry {
  label: string;
  amountUsd: number; // positive = added to collateral or earned, negative = taken from it
}

export interface Ledger {
  entries: LedgerEntry[];
  startingCollateralUsd: number;
  endingCollateralUsd: number;
  /** True when the events account for every dollar from the trade's open to its liquidation.
   * False means this covers only the final liquidation event. */
  complete: boolean;
}

const TOLERANCE = 10_000n; // one cent, in micro-USD

const isIncrease = (e: PositionEvent) => e.eventType.endsWith("IncreasePositionEvent");
const abs = (v: bigint) => (v < 0n ? -v : v);
const pnl = (e: PositionEvent) => (e.pnlDeltaUsd == null ? 0n : e.hasProfit ? e.pnlDeltaUsd : -e.pnlDeltaUsd);

/**
 * Where every dollar of collateral went over one trade, from its open to its liquidation.
 *
 * Each event's fee fields are what was collected AT THAT EVENT (docs/CHAIN.md "Event fees are per
 * event"), so they add up across the trade. `events` must be in chain order and end with the
 * liquidation. The result is checked against the program's own collateral figures; if it does not
 * reconcile (for example an event is missing), only the liquidation event is reported.
 */
export function buildLedger(events: PositionEvent[]): Ledger {
  const last = events[events.length - 1];
  if (!last) return { entries: [], startingCollateralUsd: 0, endingCollateralUsd: 0, complete: false };
  return wholeTrade(events) ?? finalEventOnly(last);
}

function wholeTrade(events: PositionEvent[]): Ledger | null {
  if (!isIncrease(events[0])) return null;
  let collateral = 0n; // as the program tracks it, rebuilt event by event
  let deposited = 0n;
  for (const e of events) {
    if (isIncrease(e)) {
      deposited += e.collateralUsdDelta ?? 0n;
      collateral += (e.collateralUsdDelta ?? 0n) - e.feeUsd;
    } else {
      if (e.originalCollateralUsd == null || abs(e.originalCollateralUsd - collateral) > TOLERANCE) return null;
      collateral = e.positionCollateralUsd ?? 0n;
    }
  }
  const ledger = assemble(deposited, events);
  return abs(ledger.remaining) <= TOLERANCE ? { ...ledger.ledger, complete: true } : null;
}

function finalEventOnly(last: PositionEvent): Ledger {
  return { ...assemble(last.originalCollateralUsd ?? 0n, [last]).ledger, complete: false };
}

function assemble(starting: bigint, events: PositionEvent[]) {
  const sum = (f: (e: PositionEvent) => bigint) => events.reduce((total, e) => total + f(e), 0n);
  // priceImpactFeeUsd is a component of positionFeeUsd, so it is split out rather than added.
  const lines: [string, bigint][] = [
    ["Position fees (open, change, close)", -sum((e) => e.positionFeeUsd - e.priceImpactFeeUsd)],
    ["Price impact fees", -sum((e) => e.priceImpactFeeUsd)],
    ["Borrow fees", -sum((e) => e.fundingFeeUsd)],
    ["Liquidation fee", -sum((e) => e.liquidationFeeUsd ?? 0n)],
    ["Price move", sum(pnl)],
    // A liquidation's transfer is what is left over; only earlier withdrawals and closes are shown.
    ["Paid back to your wallet before liquidation", -sum((e) => (e.eventType.endsWith("DecreasePositionEvent") ? e.transferAmountUsd ?? 0n : 0n))],
  ];
  const remaining = lines.reduce((total, [, v]) => total + v, starting);
  return {
    remaining,
    ledger: {
      entries: lines.filter(([, v]) => v !== 0n).map(([label, v]) => ({ label, amountUsd: usd(v) })),
      startingCollateralUsd: usd(starting),
      endingCollateralUsd: usd(remaining),
    },
  };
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
export function buildSummaryLine(params: { asset: string; priceMovePct: number; liqPriceDeltaUsd: number; days: number; sinceLastChangeDays?: number | "unknown" }): string {
  const { asset, priceMovePct, liqPriceDeltaUsd, days, sinceLastChangeDays } = params;
  const moveStr = `${Math.abs(priceMovePct).toFixed(1)}%`;
  if (Math.abs(priceMovePct) <= 2) {
    // The borrow-fee movement is measured from the last time the position was changed.
    const window =
      sinceLastChangeDays == null
        ? `over ${formatDuration(days)}`
        : sinceLastChangeDays === "unknown"
          ? "since the position was last changed"
          : `in the ${formatDuration(sinceLastChangeDays)} after your last change to the position`;
    const moved = liqPriceDeltaUsd < 0.005 ? "less than $0.01" : `$${liqPriceDeltaUsd.toFixed(2)}`;
    return `${asset} moved ${moveStr}. There was no wick. Borrow fees moved your liquidation price ${moved} ${window}.`;
  }
  return `${asset} moved ${moveStr} over ${formatDuration(days)}, crossing your liquidation price.`;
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

function usd(microUsd: bigint): number {
  return Number(microUsd) / 1e6;
}
