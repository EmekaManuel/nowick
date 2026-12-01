// Current and recent-range hourly borrow rate, derived from recorder snapshots (docs/CHAIN.md:
// Custody.fundingRateState.hourlyFundingDbps isn't a usable live rate — it read 0 while the
// cumulative rate it's supposed to drive was visibly increasing). Same technique as
// borrow-fee-path.ts: a rate is just a delta over time, and the recorder already gives us that.
import type { CustodySnapshot } from "./types.js";

export interface HourlyRate {
  /** Dollars per hour, for a position of this sizeUsd, at that point in time. */
  usdPerHour: number;
  atMs: number;
}

/** One rate per consecutive pair of snapshots, dated at the later snapshot's timestamp. */
export function hourlyRatesFromSnapshots(snapshots: CustodySnapshot[], sizeUsd: bigint, ratePower: bigint): HourlyRate[] {
  const sorted = [...snapshots].sort((a, b) => a.takenAtMs - b.takenAtMs);
  const rates: HourlyRate[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const hoursElapsed = (sorted[i + 1].takenAtMs - sorted[i].takenAtMs) / (1000 * 60 * 60);
    if (hoursElapsed <= 0) continue;
    const deltaRate = sorted[i + 1].cumulativeInterestRate - sorted[i].cumulativeInterestRate;
    const feeUsdOverInterval = (Number(deltaRate) * Number(sizeUsd)) / Number(ratePower) / 1e6;
    rates.push({ usdPerHour: feeUsdOverInterval / hoursElapsed, atMs: sorted[i + 1].takenAtMs });
  }
  return rates;
}

export interface RateRange {
  current: number;
  min: number;
  max: number;
}

/** Current = latest rate; min/max = over whatever window of snapshots was passed in (PLAN.md
 * wants the last 7 days — callers just query that window; this makes no assumption about it). */
export function rateRange(rates: HourlyRate[]): RateRange | null {
  if (rates.length === 0) return null;
  const values = rates.map((r) => r.usdPerHour);
  return { current: values[values.length - 1], min: Math.min(...values), max: Math.max(...values) };
}
