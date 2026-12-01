import { test } from "node:test";
import assert from "node:assert/strict";
import { liquidationPrice, maxLossUsd, hoursUntilLiquidation, topUpForTargetHours } from "./liquidation-math.js";

// Real liquidations indexed by scripts/indexer.ts from mainnet (docs/CHAIN.md "LiquidateFullPositionEvent
// decode" / "Formula reproduction") — not synthetic numbers. maxLeverage (500x) confirmed live
// from each position's real custody account in that same verification.
const REAL_LIQUIDATIONS = [
  {
    name: "BTC long",
    sig: "S7AUbELoX6Bo...",
    side: 1 as const,
    sizeUsd: 3357495090n,
    entry: 60879324700n,
    trigger: 60755188259n,
    collateral: 15901983n,
    positionFee: 2350247n,
    fundingFee: 7310n,
    lev: 500n,
    toleranceUsd: 0.31,
  },
  {
    name: "SOL short",
    sig: "4nUKi5dBMDpb...",
    side: 2 as const,
    sizeUsd: 8090970166n,
    entry: 72771714n,
    trigger: 73172611n,
    collateral: 65323130n,
    positionFee: 5663680n,
    fundingFee: 6392n,
    lev: 500n,
    toleranceUsd: 0.01,
  },
] as const;

for (const r of REAL_LIQUIDATIONS) {
  test(`liquidationPrice reproduces the real ${r.name} liquidation within $${r.toleranceUsd}`, () => {
    const maxLoss = maxLossUsd(r.sizeUsd, r.lev, r.positionFee, r.fundingFee);
    const predicted = liquidationPrice(r.entry, maxLoss, r.collateral, r.sizeUsd, r.side);
    const errUsd = Math.abs(Number(predicted - r.trigger)) / 1e6;
    assert.ok(errUsd <= r.toleranceUsd, `error $${errUsd} exceeded tolerance $${r.toleranceUsd}`);
  });
}

test("hoursUntilLiquidation: zero when the market price has already reached the liquidation price (long)", () => {
  const hours = hoursUntilLiquidation(142.0, 142.0, 0.5, 0.01, 1);
  assert.equal(hours, 0);
});

test("hoursUntilLiquidation: null when borrow rate is zero (never gets there on its own)", () => {
  const hours = hoursUntilLiquidation(140.0, 143.0, 0, 0.01, 1);
  assert.equal(hours, null);
});

test("hoursUntilLiquidation: solves linearly for a simple case", () => {
  // liq price 140, market 143, gap 3; moves $0.10/hr (0.5 fee * 0.2 price-per-dollar) -> 30h
  const hours = hoursUntilLiquidation(140.0, 143.0, 0.5, 0.2, 1);
  assert.ok(hours !== null && Math.abs(hours - 30) < 1e-9);
});

test("topUpForTargetHours: zero when the gap is already wider than the target needs", () => {
  // liq 100, market 200: a $100 gap already covers far more than 24h at this slow rate.
  const amount = topUpForTargetHours(100, 200, 0.1, 0.01, 1, 24);
  assert.equal(amount, 0);
});

test("topUpForTargetHours: rounds up to the next $5 and is positive when the gap falls short", () => {
  // gap is $1, but sustaining 100h at this rate needs a $2 gap -> top-up required.
  const amount = topUpForTargetHours(140, 141, 2, 0.01, 1, 100);
  assert.equal(amount % 5, 0);
  assert.ok(amount > 0);
});
