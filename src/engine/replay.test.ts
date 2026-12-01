import { test } from "node:test";
import assert from "node:assert/strict";
import { smallestSurvivingTopUp, buildSummaryLine, buildLedger } from "./replay.js";
import { liquidationPrice, maxLossUsd } from "./liquidation-math.js";
import type { PositionEvent } from "./types.js";

// Same real BTC liquidation fixture as liquidation-math.test.ts.
const REAL = {
  side: 1 as const,
  sizeUsd: 3357495090n,
  entry: 60879324700n,
  trigger: 60755188259n,
  collateral: 15901983n,
  positionFee: 2350247n,
  fundingFee: 7310n,
  lev: 500n,
};

test("smallestSurvivingTopUp is zero when the position already wouldn't have been touched", () => {
  // Low leverage (2x: $1000 size, $500 collateral) and a tiny 0.1% move — nowhere near liquidation.
  const amount = smallestSurvivingTopUp({
    entryPriceUsd: 100,
    triggerPriceUsd: 99.9,
    sizeUsd: 1000,
    maxLossUsd: 1,
    collateralUsd: 500,
    side: 1,
  });
  assert.equal(amount, 0);
});

test("smallestSurvivingTopUp round-trips through liquidationPrice on real data: adding it pushes liqPrice at/past the real trigger", () => {
  const maxLoss = maxLossUsd(REAL.sizeUsd, REAL.lev, REAL.positionFee, REAL.fundingFee);
  const topUp = smallestSurvivingTopUp({
    entryPriceUsd: Number(REAL.entry) / 1e6,
    triggerPriceUsd: Number(REAL.trigger) / 1e6,
    sizeUsd: Number(REAL.sizeUsd) / 1e6,
    maxLossUsd: Number(maxLoss) / 1e6,
    collateralUsd: Number(REAL.collateral) / 1e6,
    side: REAL.side,
  });
  assert.ok(topUp > 0, "a real liquidation should need a positive top-up to have survived");

  const revisedCollateral = REAL.collateral + BigInt(Math.round(topUp * 1e6));
  const revisedLiqPrice = liquidationPrice(REAL.entry, maxLoss, revisedCollateral, REAL.sizeUsd, REAL.side);
  // Long: surviving means the revised liqPrice sits at or below the real trigger price.
  assert.ok(revisedLiqPrice <= REAL.trigger, `revised liqPrice ${revisedLiqPrice} should be <= trigger ${REAL.trigger}`);
});

test("buildLedger uses only the final event's cumulative fee totals and balances to zero on a real full liquidation", () => {
  // Real open + liquidate events for the same BTC position (docs/CHAIN.md "LiquidateFullPositionEvent
  // decode"), signatures 5p2CCVb... (open) and S7AUbEL... (liquidate). If buildLedger summed fee
  // fields across both events (the bug this locks in against), it would double-count the open
  // event's position/price-impact fee instead of balancing to zero.
  const openEvent: PositionEvent = {
    signature: "5p2CCVb...",
    blockTimeMs: 1,
    eventType: "InstantIncreasePositionEvent",
    side: 1,
    entryPriceUsd: null,
    triggerPriceUsd: REAL.entry,
    sizeUsd: REAL.sizeUsd,
    originalCollateralUsd: null,
    positionFeeUsd: 2350247n,
    fundingFeeUsd: 0n,
    priceImpactFeeUsd: 335750n,
    liquidationFeeUsd: null,
    pnlDeltaUsd: null,
    hasProfit: null,
  };
  const liquidateEvent: PositionEvent = {
    signature: "S7AUbEL...",
    blockTimeMs: 2,
    eventType: "LiquidateFullPositionEvent",
    side: 1,
    entryPriceUsd: REAL.entry,
    triggerPriceUsd: REAL.trigger,
    sizeUsd: REAL.sizeUsd,
    originalCollateralUsd: REAL.collateral,
    positionFeeUsd: REAL.positionFee,
    fundingFeeUsd: REAL.fundingFee,
    priceImpactFeeUsd: 335749n,
    liquidationFeeUsd: 6698300n,
    pnlDeltaUsd: 6846126n,
    hasProfit: false,
  };

  const ledger = buildLedger([openEvent, liquidateEvent]);
  const closeFeeEntries = ledger.entries.filter((e) => e.label === "Position/close fee");
  assert.equal(closeFeeEntries.length, 1, "positionFee must appear once, not once per event");
  assert.ok(Math.abs(ledger.endingCollateralUsd) < 0.001, `expected ~$0 remaining on a full liquidation, got $${ledger.endingCollateralUsd}`);
});

test("buildSummaryLine avoids banned marketing words and uses the 'no wick' line under 2%", () => {
  const line = buildSummaryLine({ asset: "SOL", priceMovePct: 0.8, liqPriceDeltaUsd: 4.1, days: 3 });
  assert.match(line, /no wick/i);
  for (const banned of ["seamless", "empowering", "revolutionize"]) {
    assert.ok(!line.toLowerCase().includes(banned), `summary line should not contain "${banned}"`);
  }
});
