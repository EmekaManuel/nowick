import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBorrowFeePath } from "./borrow-fee-path.js";

const RATE_CONSTANTS = { ratePower: 1_000_000_000n, bpsPower: 10_000n };

test("no recorder coverage: single estimated segment anchored to the on-chain total", () => {
  const path = buildBorrowFeePath({
    openMs: 0,
    closeMs: 3_600_000,
    totalBorrowFeeUsd: 5_000_000n, // $5
    sizeUsd: 1_000_000_000n,
    rateConstants: RATE_CONSTANTS,
    snapshots: [],
  });
  assert.equal(path.length, 2);
  assert.equal(path[0].exact, false);
  assert.equal(path[1].exact, false);
  assert.equal(path[1].cumulativeFeeUsd, 5);
});

test("full recorder coverage: every segment exact and the path still anchors to the total", () => {
  const sizeUsd = 1_000_000_000n;
  const snapshots = [
    { takenAtMs: 0, cumulativeInterestRate: 0n, oraclePriceUsd: null },
    { takenAtMs: 1800_000, cumulativeInterestRate: 2_500_000n, oraclePriceUsd: null },
    { takenAtMs: 3_600_000, cumulativeInterestRate: 5_000_000n, oraclePriceUsd: null },
  ];
  // Real accrual from the rate deltas: (2.5e6/1e9)*1e9... compute directly to know the true total.
  const exactTotalUsd = (Number(5_000_000n - 0n) * Number(sizeUsd)) / Number(RATE_CONSTANTS.ratePower) / 1e6;

  const path = buildBorrowFeePath({
    openMs: 0,
    closeMs: 3_600_000,
    totalBorrowFeeUsd: BigInt(Math.round(exactTotalUsd * 1e6)),
    sizeUsd,
    rateConstants: RATE_CONSTANTS,
    snapshots,
  });
  assert.ok(path.every((p) => p.exact));
  assert.equal(path[path.length - 1].cumulativeFeeUsd, exactTotalUsd);
});

test("partial coverage: exact in the middle, estimated at the edges, still anchors to the total", () => {
  const sizeUsd = 1_000_000_000n;
  const snapshots = [
    { takenAtMs: 1_000_000, cumulativeInterestRate: 1_000_000n, oraclePriceUsd: null },
    { takenAtMs: 2_000_000, cumulativeInterestRate: 2_000_000n, oraclePriceUsd: null },
  ];
  const totalBorrowFeeUsd = 10_000_000n; // $10 total, more than the exact middle segment alone
  const path = buildBorrowFeePath({
    openMs: 0,
    closeMs: 3_000_000,
    totalBorrowFeeUsd,
    sizeUsd,
    rateConstants: RATE_CONSTANTS,
    snapshots,
  });
  assert.equal(path[0].exact, false); // open -> first snapshot: estimated
  assert.equal(path[path.length - 1].exact, false); // last snapshot -> close: estimated
  const middleExact = path.filter((p) => p.exact);
  assert.ok(middleExact.length >= 1);
  assert.equal(path[path.length - 1].cumulativeFeeUsd, 10);
});
