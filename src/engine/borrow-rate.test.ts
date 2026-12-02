import { test } from "node:test";
import assert from "node:assert/strict";
import { hourlyRatesFromSnapshots, rateRange } from "./borrow-rate.js";

const RATE_POWER = 1_000_000_000n;

test("hourlyRatesFromSnapshots computes dollars/hour for a simple two-point window", () => {
  const sizeUsd = 1_000_000_000n; // $1000
  const snapshots = [
    { takenAtMs: 0, cumulativeInterestRate: 0n, oraclePriceUsd: null },
    { takenAtMs: 60 * 60 * 1000, cumulativeInterestRate: 1_000_000n, oraclePriceUsd: null }, // 1 hour later
  ];
  const rates = hourlyRatesFromSnapshots(snapshots, sizeUsd, RATE_POWER);
  assert.equal(rates.length, 1);
  // feeUsd over the interval = 1_000_000 * 1_000_000_000 / 1_000_000_000 / 1e6 = 1 dollar, over 1 hour -> $1/hr
  assert.ok(Math.abs(rates[0].usdPerHour - 1) < 1e-9);
});

test("a counter that advances in lumps still reads as a steady rate", () => {
  // Minute snapshots; the counter only moves every 7th minute, by seven minutes' worth.
  const snapshots = Array.from({ length: 181 }, (_, m) => ({ takenAtMs: m * 60_000, cumulativeInterestRate: BigInt(Math.floor(m / 7) * 7 * 1000), oraclePriceUsd: null }));
  const range = rateRange(hourlyRatesFromSnapshots(snapshots, 1_000_000_000n, RATE_POWER))!;
  const trueRate = (1000 * 60) / 1e6; // dollars per hour on $1000
  for (const value of [range.current, range.min, range.max]) assert.ok(Math.abs(value - trueRate) / trueRate < 0.15, `${value} vs ${trueRate}`);
});

test("no rate from less than half an hour of history", () => {
  const snapshots = [0, 10, 20].map((m) => ({ takenAtMs: m * 60_000, cumulativeInterestRate: BigInt(m * 1000), oraclePriceUsd: null }));
  assert.deepEqual(hourlyRatesFromSnapshots(snapshots, 1_000_000_000n, RATE_POWER), []);
});

test("rateRange reports current as the latest rate, and min/max across the window", () => {
  const rates = [
    { usdPerHour: 0.5, atMs: 1 },
    { usdPerHour: 2.0, atMs: 2 },
    { usdPerHour: 1.0, atMs: 3 },
  ];
  const range = rateRange(rates);
  assert.deepEqual(range, { current: 1.0, min: 0.5, max: 2.0 });
});

test("rateRange is null with no data", () => {
  assert.equal(rateRange([]), null);
});
