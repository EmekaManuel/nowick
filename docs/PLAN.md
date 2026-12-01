# No Wick: build plan (Solana Perps & Prediction Markets hackathon)

Submissions close Tue 8 Dec, 4:00pm ET = 10:00pm Lagos. Internal deadline: submitted by 6:00pm Lagos on 8 Dec.
Main track: Solana Foundation, $50k pool. Judged on one question, "could this be a real product people will actually use?": real user and problem, working end-to-end demo, a reason it belongs on Solana, quality of execution.

## The product in one paragraph

Jupiter Perps doesn't send margin calls. Its docs say so: "Jupiter Perps does not prompt you to add collateral before a position is liquidated." On the SOL, ETH and BTC markets an hourly borrow fee comes out of your collateral, so your liquidation price creeps toward the market price even when the price doesn't move; the docs say a position "can then be liquidated without any adverse price move". No Wick is the margin call Jupiter doesn't send, with a button to answer it:

1. **Replay.** Paste a liquidated position and see the chart Jupiter doesn't show: price, and your liquidation line walking toward it hour by hour, with a ledger of where every dollar of collateral went and how much more collateral would have saved it.
2. **Watch.** Paste a wallet and see, for each open position, how many hours until borrow fees bring the liquidation price to the market price.
3. **Save.** At the threshold you choose, a Telegram alert arrives: "Your SOL long has about 6 hours left. Add $38 to make it 4 days." Tap, review, sign in your own wallet, done. The collateral goes into your Jupiter position; No Wick never holds funds.

Replay is how people find it (a shareable link answering "why did I get liquidated?"). Watch and Save are why they keep it connected.

## Name

**No Wick.** When traders get liquidated they say they got "wicked out": a sudden spike tagged their liquidation price. For a borrow-fee liquidation there was no wick, and the replay says so: "SOL moved 0.8%. There was no wick. Borrow fees moved your liquidation price $4.10 over 3 days."

## User

A retail trader on Jupiter Perps (about 67,000 monthly active traders in Q3 2026, per Pine Analytics) who opens a 10–20x SOL long and holds it for days. Concretely: opens 15x SOL long on Friday with $500, checks it Monday, it's gone, SOL is within 1% of entry. Today they post in Jupiter's Discord or on X asking whether the oracle cheated them, and support links them to the fees page.

How we reach them: every replay has a public URL with an image card. When someone posts "Jupiter liquidated me for no reason", the reply is their own replay, with "Watch your open positions" underneath.

## Scope

In: Jupiter Perps JLP markets (SOL, ETH, BTC; long and short). Read-only analysis plus one transaction type: adding collateral to the user's own existing position, signed by the user.
Out: Beta markets (hourly funding rate, different liquidation model), other venues, opening/closing/resizing trades, automatic top-ups without a signature, holding user funds.

## What's exact and what's estimated (say this in the UI and README)

- **Exact, from the chain:** every Increase/Decrease/Liquidate event for the position: entry price, size, collateral before and after, borrow fees charged (`fundingFeeUsd`), close fee, liquidation fee, liquidation price, timestamps.
- **Exact from 1 Dec onward:** the hour-by-hour borrow-fee path, from our recorder, which snapshots each custody's `fundingRateState.cumulativeInterestRate` and utilization every 60 seconds. Start it tonight: every hour it isn't running is history we can't get back.
- **Estimated before the recorder started:** the path between exact checkpoints, interpolated in proportion to custody utilization and anchored so the total equals the on-chain figure. Drawn dashed and labelled "estimated".
- **Hours left (Watch):** exact current liquidation price; the projection assumes the current borrow rate continues, and shows the range using the last 7 days' highest and lowest rates.
- **Price line:** Pyth history (to verify) as an approximation of Jupiter's oracle. Liquidation price and time come from the event, so they're exact.

## The math (from Jupiter's example code; verify against the on-chain IDL)

```
borrowFeeUsd = (collateralCustody.cumulativeInterestRate - position.cumulativeInterestSnapshot) * sizeUsd / RATE_POWER
closeFeeUsd  = sizeUsd * (decreasePositionBps + priceImpactFeeBps) / BPS_POWER
maxLossUsd   = sizeUsd / maxLeverage + closeFeeUsd + borrowFeeUsd
liqPrice     = entry ± |maxLossUsd - collateralUsd| * entry / sizeUsd
```
- Every $1 of borrow fee moves the liquidation price by `entry / sizeUsd` dollars; every $1 of added collateral moves it back by the same amount.
- **Hours left** = solve for t where liqPrice(t) reaches the current oracle price, with borrowFee(t) growing at the current hourly rate (utilization-based; linear and jump-rate modes are in `get-borrow-fee-and-funding-rate.ts`).
- **Top-up amount** = the smallest collateral that makes hours-left ≥ the user's target (default 96h), rounded up to the next $5. Show the new liquidation price before signing.
- **Replay counterfactual** = the smallest top-up at a given hour that keeps the liquidation price beyond the worst oracle price reached afterwards.

## Day 0 checks (tonight). Each one can change the plan.

1. **IDL drift.** The example repo (julianfssen/jupiter-perps-anchor-idl-parsing) was last updated Sep 2025; Beta markets shipped since. Fetch the on-chain IDL for `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` and diff events, accounts and instructions.
2. **Decode one real `LiquidateFullPositionEvent`** and reproduce its liquidation price from the formula within a cent.
3. **How adding collateral works on-chain. This decides whether Save exists.** The Sep 2025 IDL has no deposit-collateral instruction for trading positions (`depositCollateralForBorrows` is for JLP loans). Most likely a deposit is `createIncreasePositionMarketRequest` with `sizeUsdDelta = 0`, filled by Jupiter's keeper in a second transaction; `instantIncreasePosition` may need a Jupiter co-signer. Make a $2 deposit on a tiny position at jup.ag, open the transaction on Solscan, and record the instruction, params and accounts. Then build the same transaction ourselves and land it on mainnet. If we can't by Thursday night, Save falls back to a deep link into jup.ag with the amount shown (see cut order).
4. **Borrow fee settlement.** Is `fundingFeeUsd` per event the fee since the last update or since open? Does a collateral deposit settle fees and reset the snapshot?
5. **Price history source.** Pyth Benchmarks for SOL/ETH/BTC, and how far it is from Jupiter's oracle at a few liquidation timestamps. If history is hard to get, the recorder also stores oracle prices from 1 Dec.
6. **RPC.** Helius free tier: can we page position and event-authority signatures without hitting limits?
7. **What Jupiter shows today.** Screenshot jup.ag → Perps → History for a liquidated position, so we can say exactly what's new.
8. **Signing from Telegram.** Telegram doesn't render blinks inline. The alert carries a link to our own sign page (wallet adapter, works on Phantom/Solflare mobile browsers). The same endpoint follows the Solana Actions spec, so it also works as a blink on X and dial.to. Check Phantom mobile deep links open our page in the in-wallet browser.

## Build order (something demoable at the end of every day)

| Day | Date | Build | Demoable at end of day |
|---|---|---|---|
| 0 | Tue 1 Dec (eve) | Day 0 checks 1, 2, 3 (start), 7. Recorder deployed (Railway/Fly + Postgres), snapshotting all JLP custodies and oracle prices every 60s. Open a tiny real position (about $5 collateral, high leverage) to use as the demo position all week. | A table filling with real custody snapshots. |
| 1 | Wed 2 | Indexer: last 30 days of liquidations into Postgres with price move from entry and fee share of lost collateral. Test: recomputed liquidation prices match the events for 20 positions. Finish check 3: our own collateral-add transaction lands on mainnet from a script. | A ranked list of real "no wick" liquidations, and the headline number for the pitch. A script that adds $1 to the demo position. |
| 2 | Thu 3 | Replay engine (pure, unit-tested on real events): timeline, borrow-fee path, price series, counterfactual. Hours-left and top-up-amount functions, tested against the live demo position. | CLI prints a replay and "hours left / top-up needed" for the demo position. |
| 3 | Fri 4 | Replay page: chart, collateral ledger, plain summary line, shareable URL and OG image. | **Core replay works end to end on mainnet data.** |
| 4 | Sat 5 | Watch page (wallet → positions → hours left, with range). Telegram bot: link a wallet, choose a threshold (default 6h; adjustable so the demo can fire now), alerts with the top-up link. Websocket subscriptions to custody and position accounts. | A real alert in Telegram for the demo position. |
| 5 | Sun 6 | Save: `/save/<position>` page and Solana Actions endpoint. Server builds the unsigned transaction for the user's own position only, simulates it, and shows in plain words what it does and the new liquidation price. User signs in their wallet. After it lands, the page shows the confirmed new liquidation price and hours left. | **Full loop: alert → tap → sign → liquidation price moves, on mainnet.** |
| 6 | Mon 7 | README, 3-minute video, deploy, clean-browser and phone test. Share 3 replays where traders ask about liquidations; invite them to Watch; collect replies. | Submission draft. |
| 7 | Tue 8 | Buffer and fixes. Submit by 6pm Lagos. | Submitted. |

## Cut order if behind

1. Blink rendering on X/dial.to (keep our own sign page)
2. Estimated paths before 1 Dec (older positions show exact checkpoints only)
3. Replay counterfactual ("$38 would have saved it")
4. Websocket updates (poll every 60s instead)
5. Building our own transaction: if check 3 fails, the alert links to jup.ag's deposit form with the exact amount to enter. Say this plainly in the README.

Never cut: a replay of a real mainnet liquidation, the collateral ledger, the alert with hours left and the amount to add, numbers that match the chain.

## Fake honestly

- The demo position is real and on mainnet, but tiny, and its alert threshold is set high (e.g. 72h) so the alert fires during the video. Say so on screen.
- If no flat-price liquidation happens after the recorder starts, demo an older one with the path drawn dashed and labelled "estimated between on-chain checkpoints".
- The "this week" headline is a SQL query over the indexer, quoted with its date range. No dedicated page unless there's time.

## Safety rules for Save

- One transaction type only: add collateral to an existing position owned by the connected wallet. The server refuses anything else.
- Simulate before showing; show the instruction in plain words ("Adds 0.27 SOL ($38) as collateral to your SOL long. Size unchanged."), the amount, and the new liquidation price.
- Never auto-sign, never hold keys or funds, cap the amount at the user's chosen maximum.
- Alerts carry no transaction, only a link; the transaction is built fresh when the page opens, so prices are current.

## Why it belongs on Solana

- The full history of every position (borrow accruals, oracle updates, keeper liquidations) is public account state and program events. Anyone can rebuild and check it without asking Jupiter.
- Watch subscribes to the custody and position accounts and recomputes hours left on every update.
- Save is a signed Solana transaction opened from a chat message, using the Solana Actions standard. A margin call you can answer in one tap from your phone only works on a chain this cheap and fast.

## Design

It should look like a statement and a notice, not a trading terminal.
- Replay: top line in plain words, then the chart (price in neutral grey, liquidation line in one alarm colour, stepping each hour, dashed where estimated, the meeting point marked), then "Where your $500 went" as a plain ledger.
- Watch: one row per position: market, side, leverage, liquidation price, hours left (big, monospaced), "Add $X → 4 days" button.
- Save page: reads like a notice. What it does, the amount, liquidation price before → after, one Sign button. Nothing else.
- Telegram message: three lines, no emoji soup: "SOL long 15x: about 6 hours left at current borrow rates. Liquidation price $142.10, SOL $143.02. Add $38 to make it about 4 days → link"
No gradients, no purple, no hero section. Monospaced figures, one accent colour.

## Pitch copy (plain)

"Jupiter Perps doesn't send margin calls, and its borrow fee moves your liquidation price toward the market even when the price doesn't move. No Wick shows traders how they got liquidated, warns them hours before it happens, and lets them add collateral from the warning in one tap. Last week, [N] of [M] Jupiter liquidations happened with the price within 2% of entry."

## Video (under 3 minutes)

1. A trader's post: "liquidated, SOL didn't even move" (20s)
2. Paste it into No Wick: flat price, the liquidation line creeping up, the ledger (40s)
3. The week's number (15s)
4. The demo position on Watch: hours left (20s)
5. The Telegram alert arrives; tap, sign in Phantom, the liquidation price moves; Solscan link (50s)
6. Why Solana, what's exact vs estimated, what's next (25s)

## Submission checklist

- Live demo link, GitHub repo, video.
- Description says it was built during the hackathon, and lists open-source components (Jupiter IDL example repo, chart library, Actions SDK).
- The "exact vs estimated" section and the Save safety rules in the README.
- Footer everywhere: "No Wick never holds your funds. You sign every transaction yourself. Not financial advice."
