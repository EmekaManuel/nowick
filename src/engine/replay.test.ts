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

test("buildSummaryLine avoids banned marketing words and uses the 'no wick' line under 2%", () => {
  const line = buildSummaryLine({ asset: "SOL", priceMovePct: 0.8, liqPriceDeltaUsd: 4.1, days: 3 });
  assert.match(line, /no wick/i);
  for (const banned of ["seamless", "empowering", "revolutionize"]) {
    assert.ok(!line.toLowerCase().includes(banned), `summary line should not contain "${banned}"`);
  }
});

// A real trade with one later deposit (position GrGazPob…, liquidated 29 Nov 2026, signature
// 2TU1yxBq…). Fee fields are per event, so the borrow fee is the sum across events.
const blank = { liquidationFeeUsd: null, originalCollateralUsd: null, positionCollateralUsd: null, transferAmountUsd: null, pnlDeltaUsd: null, hasProfit: null, collateralUsdDelta: null };
const TRADE: PositionEvent[] = [
  { ...blank, signature: "open", blockTimeMs: 1, eventType: "InstantIncreasePositionEvent", priceUsd: 70501851n, collateralUsdDelta: 705018516n, feeUsd: 28963628n, positionFeeUsd: 28963628n, fundingFeeUsd: 0n, priceImpactFeeUsd: 4137662n },
  { ...blank, signature: "deposit", blockTimeMs: 2, eventType: "InstantIncreasePositionEvent", priceUsd: 70323201n, collateralUsdDelta: 140646403n, feeUsd: 53817209n, positionFeeUsd: 3196524n, fundingFeeUsd: 50620685n, priceImpactFeeUsd: 456647n },
  { ...blank, signature: "liquidation", blockTimeMs: 3, eventType: "LiquidateFullPositionEvent", priceUsd: 69482184n, feeUsd: 34674341n, positionFeeUsd: 32160152n, fundingFeeUsd: 2514189n, priceImpactFeeUsd: 4594307n, liquidationFeeUsd: 75168594n, originalCollateralUsd: 762884082n, positionCollateralUsd: 0n, pnlDeltaUsd: 653041147n, hasProfit: false },
];
const line = (ledger: ReturnType<typeof buildLedger>, label: string) => ledger.entries.find((e) => e.label === label)?.amountUsd;

test("buildLedger accounts for every dollar of a trade with a later deposit", () => {
  const ledger = buildLedger(TRADE);
  assert.equal(ledger.complete, true);
  assert.equal(ledger.startingCollateralUsd, 845.664919);
  assert.equal(line(ledger, "Borrow fees"), -53.134874);
  assert.ok(Math.abs(ledger.endingCollateralUsd) < 0.01);
});

test("buildLedger says it is incomplete when an event is missing", () => {
  for (const events of [[TRADE[0], TRADE[2]], [TRADE[1], TRADE[2]], [TRADE[2]]]) {
    const ledger = buildLedger(events);
    assert.equal(ledger.complete, false);
    assert.equal(ledger.startingCollateralUsd, 762.884082);
    assert.equal(line(ledger, "Borrow fees"), -2.514189);
  }
});
