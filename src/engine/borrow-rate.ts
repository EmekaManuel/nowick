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

const HOUR_MS = 60 * 60 * 1000;
/** The custody's cumulative rate only advances when something touches that market, so between two
 * snapshots a minute apart it reads anywhere from zero to several times the true rate. Measured
 * over an hour it is steady (docs/CHAIN.md "Borrow rate needs an hour"). */
const WINDOW_MS = HOUR_MS;
/** With less than a full window of history, use all of it, but not if it is shorter than this. */
const MIN_SPAN_MS = HOUR_MS / 2;

/** One rate per snapshot that has an hour of history behind it, measured over that hour (or longer,
 * across a recording gap) and dated at that snapshot. */
export function hourlyRatesFromSnapshots(snapshots: CustodySnapshot[], sizeUsd: bigint, ratePower: bigint): HourlyRate[] {
  const sorted = [...snapshots].sort((a, b) => a.takenAtMs - b.takenAtMs);
  const between = (from: CustodySnapshot, to: CustodySnapshot): HourlyRate => {
    const feeUsd = (Number(to.cumulativeInterestRate - from.cumulativeInterestRate) * Number(sizeUsd)) / Number(ratePower) / 1e6;
    return { usdPerHour: feeUsd / ((to.takenAtMs - from.takenAtMs) / HOUR_MS), atMs: to.takenAtMs };
  };

  const rates: HourlyRate[] = [];
  let start = 0; // latest snapshot at least a window older than the current one
  for (const end of sorted) {
    while (sorted[start + 1] && end.takenAtMs - sorted[start + 1].takenAtMs >= WINDOW_MS) start++;
    if (end.takenAtMs - sorted[start].takenAtMs >= WINDOW_MS) rates.push(between(sorted[start], end));
  }
  if (rates.length) return rates;

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return last && last.takenAtMs - first.takenAtMs >= MIN_SPAN_MS ? [between(first, last)] : [];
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
