import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceToLiquidationPct, distanceAfterTopUp, isPriceAlertDue, priceAlertText, topUpForDistance } from "./price-alert.js";
import { liquidationPrice } from "./liquidation-math.js";

test("distance is measured on the side that liquidates", () => {
  assert.equal(distanceToLiquidationPct(99, 100, 1), 1);
  assert.equal(distanceToLiquidationPct(101, 100, 2), 1);
  assert.ok(distanceToLiquidationPct(100.5, 100, 1) < 0);
});

test("the suggested top-up reaches the target when applied through the liquidation formula", () => {
  // A $5,000 long entered at $60,000 with the market 0.30% above liquidation.
  const entry = 60_000_000_000n;
  const size = 5_000_000_000n;
  const collateral = 60_000_000n;
  const maxLoss = 15_000_000n;
  for (const side of [1, 2] as const) {
    const liq = Number(liquidationPrice(entry, maxLoss, collateral, size, side)) / 1e6;
    const mark = side === 1 ? liq / 0.997 : liq / 1.003;
    const perDollar = Number(entry) / Number(size);
    const usd = topUpForDistance(distanceToLiquidationPct(liq, mark, side), 1.5, mark, perDollar);
    const newLiq = Number(liquidationPrice(entry, maxLoss, collateral + BigInt(usd) * 1_000_000n, size, side)) / 1e6;
    assert.ok(usd > 0 && usd % 5 === 0);
    assert.ok(distanceToLiquidationPct(newLiq, mark, side) >= 1.5 - 1e-6, `side ${side}`);
    assert.ok(Math.abs(distanceAfterTopUp(0.3, usd, mark, perDollar) - distanceToLiquidationPct(newLiq, mark, side)) < 0.01);
  }
});

test("repeats after an hour, or sooner only if the gap has halved", () => {
  const last = { distancePct: 0.4, atMs: 0 };
  const minutes = (m: number) => m * 60_000;
  assert.equal(isPriceAlertDue(0.45, 0.5, null, 0), true);
  assert.equal(isPriceAlertDue(0.6, 0.5, null, 0), false);
  assert.equal(isPriceAlertDue(0.3, 0.5, last, minutes(10)), false);
  assert.equal(isPriceAlertDue(0.2, 0.5, last, minutes(10)), true);
  assert.equal(isPriceAlertDue(0.45, 0.5, last, minutes(60)), true);
  assert.equal(isPriceAlertDue(0.01, 0, null, 0), false); // 0 turns the warning off
});

test("the message says what the maximum really buys when it isn't enough", () => {
  const base = { asset: "BTC", side: 1 as const, leverage: 72, liqPriceUsd: 59_750, markPriceUsd: 60_000, distancePct: 0.4167, thresholdPct: 0.5, pricePerDollar: 12 };
  const enough = priceAlertText({ ...base, maxUsd: 100 });
  assert.match(enough.text, /Add \$55 to widen it to about 1\.50%/);
  assert.equal(enough.suggestedUsd, 55);
  const short = priceAlertText({ ...base, maxUsd: 20 });
  assert.match(short.text, /needs \$55, over your \$20 maximum\. Adding \$20 widens it to about 0\.82%/);
  assert.equal(short.suggestedUsd, 20);
});
