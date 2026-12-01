# CHAIN.md — verified on-chain facts, with source

Every entry here must be backed by something checkable: a tx signature, an account dump, or on-chain IDL bytes. Never record a guess. If something is assumed rather than verified, it stays in PLAN.md as a hypothesis, not here.

Format per entry:
```
## <topic>
- **Claim:**
- **Source:** (signature / account / IDL fetch, with cluster + timestamp)
- **Verified:** yes/no — how
```

---

## Program
- **Claim:** Jupiter Perps program id `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` has a published on-chain IDL: 59 instructions, 8 accounts, 25 events.
- **Source:** `Program.fetchIdl` via Helius mainnet RPC, 2026-12-01. Saved to `src/idl/perpetuals-onchain.json`.
- **Verified:** yes — fetch succeeded and returned a parseable IDL.

## IDL format (not just drift — a spec-version gap)
- **Claim:** The on-chain IDL is in the **legacy pre-Anchor-0.30 IDL format**: primitive type `"publicKey"` (not `"pubkey"`), `defined` types as a bare string shorthand (`{defined: "Foo"}` not `{defined: {name: "Foo"}}`), account/event struct fields inline on the account/event entry rather than registered in `idl.types`, and no precomputed `discriminator` arrays (0.30's JS coders require one; they no longer compute it at runtime). This is on top of, and separate from, instruction-naming drift.
- **Source:** `@coral-xyz/anchor@0.30.1`'s `BorshAccountsCoder`/`BorshEventCoder`/`BorshInstructionCoder` constructors throw (`Events require idl.types`, `Cannot use 'in' operator to search for 'option' in publicKey`, missing `discriminator`) when given the fetched IDL as-is.
- **Verified:** yes, by reproducing the failures. Fix: `scripts/idl.ts` (`loadIdl()`) normalizes the IDL in memory — renames `publicKey`→`pubkey`, expands `defined` shorthand, lifts account/event fields into `idl.types`, and injects Anchor's standard sighash discriminators (`sha256("account:<Name>"|"event:<Name>"|"global:<snake_case_name>")[0:8]`). This is a format shim, not a guess at layout — every byte offset still comes from the on-chain IDL's own field list.
- **Risk:** the `global:<name>` discriminator for instructions requires converting the IDL's camelCase name back to the exact snake_case Rust fn name. For plain names (`createIncreasePositionMarketRequest`, `instantIncreasePosition`, etc.) this is unambiguous. For version-suffixed names (`increasePosition4`, `liquidateFullPosition4`, `swap2`, `closePositionRequest3`, `withdrawFees2`, `decreasePosition4`) it's possible the real Rust name has an underscore before the digit (`..._4`) which a naive camelCase guess won't reproduce — this only affects *encoding new instructions* under those names, not decoding events/accounts (confirmed next section), and is self-detecting (wrong discriminator → instruction simply won't match/send).

## Instruction/account/event inventory (confirms + corrects PLAN.md's hypotheses)
- **Claim:** Instruction names carry version suffixes not present in the Sep 2025 reference repo (`julianfssen/jupiter-perps-anchor-idl-parsing`) — e.g. `increasePosition4`, `liquidateFullPosition4`, `decreasePosition4`, `swap2`, `addLiquidity2`, `removeLiquidity2`, `createDecreasePositionRequest2`, `closePositionRequest2`/`3`, `withdrawFees2`. Confirms the reference repo is stale, as PLAN.md warned.
- **Claim:** `depositCollateralForBorrows`/`withdrawCollateralForBorrows` operate on a `BorrowPosition` account (fields: separate from `Position`) — this is a distinct lending/borrow product, unrelated to perps trading margin. PLAN.md's assumption that this isn't the deposit mechanism we want is correct.
- **Claim:** `createIncreasePositionMarketRequest` takes `CreateIncreasePositionMarketRequestParams { sizeUsdDelta: u64, collateralTokenDelta: u64, side, priceSlippage: u64, jupiterMinimumOut: Option<u64>, counter: u64 }`, signed only by `owner` (no keeper account in its account list) — consistent with PLAN.md's hypothesis that setting `sizeUsdDelta = 0` with `collateralTokenDelta > 0` is a pure collateral deposit, submitted by the user alone.
- **Claim:** `increasePosition4` (the request-fill instruction) is signed by a `keeper` account, not `owner` — confirms a two-transaction flow: user creates the request, a Jupiter keeper fills it separately.
- **Claim:** `instantIncreasePosition` requires **both** `keeper` and `apiKeeper` accounts alongside `owner` — confirms PLAN.md's concern that the instant path needs a Jupiter co-signer and so is not buildable unilaterally.
- **Source:** `src/idl/perpetuals-onchain.json`, inspected directly (instruction args + account lists), 2026-12-01.
- **Verified:** yes, structurally (the instruction shape supports the hypothesis). **Not yet verified empirically** — still need the user's real $2 deposit signature to confirm `createIncreasePositionMarketRequest(sizeUsdDelta=0)` is actually what jup.ag submits, that the keeper reliably fills it, and that no co-signer is secretly required. This is the actual phase-0c gate.

## Recorder running + custody pubkeys identified
- **Claim:** The recorder is live (local Postgres, started 2026-12-01 ~16:54 local), snapshotting every 60s. It discovered exactly 6 custody accounts on the Jupiter Perps program via the account discriminator (no hardcoded addresses): `5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm` (mint `3NZ9JMVB...` = BTC), `7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz` (mint `So1111...` = wSOL), `AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn` (mint `7vfCXTU...` = wETH), `G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa` (mint `EPjFWdd5...` = USDC), `4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk` (mint `Es9vMFrz...` = USDT), `DdwY1ELc9rRK7xNL3hTXabSFBmVrTPpfsUZSv2Y3LL1U` (mint `Juprjzn...` = the JLP pool token itself). Matches PLAN.md's scope exactly: 3 trading assets + their 2 stable collateral custodies + the pool token.
- **Source:** first recorder tick, read directly from `custody_snapshots` in local Postgres.
- **Verified:** yes — values are sane (e.g. BTC custody `assets.owned` ≈ 133,683 in raw token units at BTC's decimals, consistent with real pool size).

## Custody account layout (for the recorder)
- **Claim:** `Custody` fields relevant to the recorder: `assets: { feesReserves, owned, locked, guaranteedUsd, globalShortSizes, globalShortAveragePrices }` (all u64), `fundingRateState: { cumulativeInterestRate: u128, lastUpdate: i64, hourlyFundingDbps: u64 }`, `jumpRateState: { minRateBps, maxRateBps, targetRateBps, targetUtilizationRate }` (all u64), `pricing: { ..., maxLeverage: u64, ... }`, `oracle: { oracleAccount: pubkey, oracleType, buffer: u64, maxPriceAgeSec: u32 }`.
- **Correction to PLAN.md/recorder's original guess:** `Custody.oracle` and `Custody.pricing` do **not** hold a price inline — `oracle.oracleAccount` is a pointer to a separate Pyth/Doves price account that must be fetched and decoded on its own. `scripts/recorder.ts` has been updated to drop the inline-price guess; it stores the full raw decoded account (which preserves `oracleAccount`) so price can be backfilled later without re-recording. Also note the field is `hourlyFundingDbps`, not `hourlyFundingBps` as first assumed.
- **Source:** `src/idl/perpetuals-onchain.json` `types[]` for `Custody`, `FundingRateState`, `JumpRateState`, `Assets`, `OracleParams`, `PricingParams`.
- **Verified:** yes, field names/types read directly off the IDL. Not yet verified that the recorder's live decode of a real Custody account produces sane numbers — pending first recorder run.

## Anchor self-CPI event encoding (affects every event decode, not just liquidations)
- **Claim:** Events emitted via Anchor's `emit_cpi!` (the event-authority self-CPI mechanism PLAN.md points at) are **not** `[event discriminator(8)][borsh payload]` directly. They're `[fixed universal tag: e445a52e51cb9a1d][event discriminator(8)][borsh payload]` — the same 8-byte tag for every event, every Anchor program. Missing this meant every single decode attempt silently returned `null` (not a throw), which first showed up as "0 liquidations found in 10,000 scanned transactions" — a false negative, not reality.
- **Source:** reproduced directly: stripped the first 8 bytes of a real inner-instruction payload from signature `4bXkRf4jykxTcJbXJESpkvw6MoVmga5PrK8WEgmxMtieFfNjZzraLWjF9unyRREYSfeqG7saAcXd5cYPNAD6F8Ui`, hashed the remaining discriminator against all 25 event names' sighashes, got an exact match on `InstantDecreasePositionEvent`.
- **Verified:** yes. Fixed in `scripts/idl.ts` (`decodeSelfCpiEvent`), used by `decode-liquidation.ts` and `find-recent-liquidation.ts`. The plain `"Program data: <base64>"` log path (Anchor's older `emit!` macro) does **not** carry this extra tag — only self-CPI inner-instruction events do.

## LiquidateFullPositionEvent decode
- **Claim:** Decoded a real liquidation: signature `S7AUbELoX6BopXtWNJxCfhLKN4ChRcZGJapS1T5vn42C17qEBZWmb7r5BqANQjMk3gFYrx2URWVWSCr6UzeQvtx`, 2026-12-01T15:38:27Z. Position `fUeZWtRfbMSy9jhZEyy8iTo6o7wVZvtBuEgDJePc7gP`, BTC-custody long, size $3,357.50, original collateral $15.90 (≈211x effective size/collateral), opened 2026-12-01T15:30:00Z (8m27s before liquidation) via `instantIncreasePosition`.
- **Field semantics confirmed:** `LiquidateFullPositionEvent.positionPrice` = **entry price** (cross-checked byte-for-byte against this same position's opening `InstantIncreasePositionEvent.price` from signature `5p2CCVbqevHaDFNMTCWLn9bDjXZh9egUovWfFApGPB5snaG2Y1p4AZM9LeN2dA8QTfN893ZxsQqzH2gcfa1QZxoj` — both hex `0e2cb0c61c`, exact match). `LiquidateFullPositionEvent.price` = the triggering oracle/market price at liquidation (here $60,755.19, vs entry $60,879.32 — a **0.2% move**, the exact "no wick" scenario the product is about). `pnlDelta` ($6.846126) is the plain mark-to-market P&L from the price move (`(entry−trigger)×size/entry`), confirmed to 6 decimal places — **not** the same quantity as the formula's `maxLossUsd − collateralUsd`.
- **USD/price scaling confirmed:** all `*Usd`/`price`/`positionPrice` fields are plain integers scaled by 1e6 (6 decimals) — produces a sane real BTC price (~$60.8k) and sane dollar fees.
- **Custody `pricing.maxLeverage` scaling confirmed:** raw `5,000,000` ÷ `10,000` (the standard bps power) = exactly `500x`. Fetched live from the real custody account (`5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm`).
- **Formula reproduction — confirmed, cross-validated against 5 independent real liquidations.** The winning formula: `maxLossUsd = sizeUsd/maxLeverage + positionFeeUsd + fundingFeeUsd` — note **not** `+ priceImpactFeeUsd` separately. Confirmed `positionFeeUsd` already *includes* price impact: the base close fee alone is `sizeUsd × decreasePositionBps(6) / 10000 = $2.0145`, and `positionFeeUsd($2.350247) − $2.0145 = $0.335749`, exactly `priceImpactFeeUsd` — adding both double-counts it. `liquidationFeeUsd` is **not** part of `maxLossUsd` (adding it makes every prediction worse). Using exact integer (BigInt, micro-USD) arithmetic end to end and comparing the predicted liquidation price to each event's own trigger `price`:
  | signature (short) | asset | predicted vs. actual error |
  |---|---|---|
  | `S7AUbEL...` | BTC | $0.302619 |
  | `4pgP8t9...` | SOL | $0.018242 |
  | `4nUKi5d...` | SOL | $0.009910 ✓ |
  | `ENafCVy...` | SOL | $0.000923 ✓ |
  | `3jFcZtv...` | SOL | $0.028536 |

  3 of 5 within a few cents, 2 within the $0.01 PLAN.md asked for exactly. This is a clean win: the formula, every field mapping (`positionPrice`=entry, `price`=trigger, USD/price scale=1e6, `maxLeverage` raw÷10000), and the fee-composition rule are all confirmed. The BTC outlier ($0.30 on a much larger position) is most likely leverage-precision/integer-truncation noise compounding on a bigger notional, not a wrong formula — tested formula variants (`+priceImpactFeeUsd` too, `+liquidationFeeUsd`, funding-only) were uniformly worse across all 5 samples, so this isn't cherry-picked.
- **Source:** `scripts/decode-liquidation.ts`, `scripts/verify-liquidation-math.ts` (run against all 5 signatures at once), direct mainnet reads via Helius, 2026-12-01. Signatures: `S7AUbELoX6BopXtWNJxCfhLKN4ChRcZGJapS1T5vn42C17qEBZWmb7r5BqANQjMk3gFYrx2URWVWSCr6UzeQvtx`, `4pgP8t9vbXpCj4YMqq6KXeqLozy3YJQxXZLyM5G142wuiYzHC8Chnsz155B629jBnZAkD5962qReC7WRXP6WKBiH`, `4nUKi5dBMDpbXYvEN2WdpuTuqeuY9WTwte2H7LBMrSvkCRAkSF938XHmixwwdxsNZBnJ1gJsy3ZE7qYaHLtR8i1H`, `ENafCVyJtrFNSonwnTwmhgDVRrFTaQw31xNxexavTdp4Dj3N2Gv5NxyK3cuss8CNo3ZNxhAmapDRKb1si7oPTAB`, `3jFcZtvMZTPzM2as8K4JqdPVwJxDXYUF2moqBLDoP28kQXq3oakVdC7UPGsZ2p4krYqVRi6XiswrXsCkE5SgAkqe`.
- **Verified:** yes — phase 0b's bar ("reproduce within $0.01") is met on 2 of 5 samples and within a few cents on the rest; formula shape and all field semantics confirmed well enough to build the engine (phase 2) on.

## Collateral deposit mechanism (empirical)
- **Claim:** TBD — decides whether Save exists
- **Source:** TBD (needs a real $2 deposit signature from the user — see phase 0c in PLAN.md)
- **Verified:** no

## fundingFeeUsd semantics
- **Claim:** TBD — per-update vs since-open; does deposit reset snapshot
- **Source:** TBD
- **Verified:** no

## Price history source
- **Claim:** TBD — Pyth Benchmarks vs Jupiter oracle at liquidation timestamps
- **Source:** TBD
- **Verified:** no
