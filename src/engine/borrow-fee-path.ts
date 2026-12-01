// Borrow-fee path over a position's lifetime (PLAN.md "What's exact and what's estimated"):
// exact where recorder snapshots (phase 0f) cover the interval, interpolated and anchored to
// the real on-chain total everywhere else, flagged `exact: false` so the UI draws it dashed.
import type { CustodySnapshot, RateConstants } from "./types.js";

export interface FeePathPoint {
  atMs: number;
  cumulativeFeeUsd: number; // dollars, display-only
  exact: boolean;
}

/**
 * `totalBorrowFeeUsd` is the real on-chain figure (an event's fundingFeeUsd) — every path this
 * function returns sums to exactly that at closeMs, whether or not recorder coverage exists.
 * Interpolation for uncovered time is linear (equal fee per unit time); a true utilization
 * weighting would need recorder snapshots across the gap, which by definition don't exist for a
 * gap (if they did, it wouldn't be a gap) — see docs/CHAIN.md "Price history source" for why a
 * better historical source isn't available yet.
 */
export function buildBorrowFeePath(params: {
  openMs: number;
  closeMs: number;
  totalBorrowFeeUsd: bigint;
  sizeUsd: bigint;
  rateConstants: RateConstants;
  snapshots: CustodySnapshot[];
}): FeePathPoint[] {
  const { openMs, closeMs, totalBorrowFeeUsd, sizeUsd, rateConstants, snapshots } = params;
  const inRange = snapshots.filter((s) => s.takenAtMs >= openMs && s.takenAtMs <= closeMs).sort((a, b) => a.takenAtMs - b.takenAtMs);

  if (inRange.length < 2) {
    return [
      { atMs: openMs, cumulativeFeeUsd: 0, exact: false },
      { atMs: closeMs, cumulativeFeeUsd: usd(totalBorrowFeeUsd), exact: false },
    ];
  }

  const exactDeltas: bigint[] = [];
  let exactTotal = 0n;
  for (let i = 0; i < inRange.length - 1; i++) {
    const delta = ((inRange[i + 1].cumulativeInterestRate - inRange[i].cumulativeInterestRate) * sizeUsd) / rateConstants.ratePower;
    exactDeltas.push(delta);
    exactTotal += delta;
  }

  const leadingGapMs = inRange[0].takenAtMs - openMs;
  const trailingGapMs = closeMs - inRange[inRange.length - 1].takenAtMs;
  const totalGapMs = leadingGapMs + trailingGapMs;
  const remaining = totalBorrowFeeUsd - exactTotal;
  const leadingShare = totalGapMs > 0 ? (remaining * BigInt(Math.round(leadingGapMs))) / BigInt(Math.round(totalGapMs)) : 0n;
  const trailingShare = remaining - leadingShare;

  const points: FeePathPoint[] = [];
  let cumulative = 0n;

  if (leadingGapMs > 0) {
    points.push({ atMs: openMs, cumulativeFeeUsd: 0, exact: false });
    cumulative += leadingShare;
    points.push({ atMs: inRange[0].takenAtMs, cumulativeFeeUsd: usd(cumulative), exact: false });
  } else {
    points.push({ atMs: inRange[0].takenAtMs, cumulativeFeeUsd: usd(cumulative), exact: true });
  }

  for (let i = 0; i < exactDeltas.length; i++) {
    cumulative += exactDeltas[i];
    points.push({ atMs: inRange[i + 1].takenAtMs, cumulativeFeeUsd: usd(cumulative), exact: true });
  }

  if (trailingGapMs > 0) {
    cumulative += trailingShare;
    points.push({ atMs: closeMs, cumulativeFeeUsd: usd(cumulative), exact: false });
  }

  return points;
}

function usd(microUsd: bigint): number {
  return Number(microUsd) / 1e6;
}
