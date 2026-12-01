# Claude Code kickoff prompt: No Wick

Paste everything below the line into Claude Code in an empty folder. Full plan: `claude/no-wick-build-plan.md` in the hackathon project; paste it into `docs/PLAN.md` first.

---

I'm building No Wick, solo, for the Solana Foundation's Perps & Prediction Markets hackathon. Submissions close Tue 8 Dec 2026, 4pm ET (10pm Lagos); I want to submit by 6pm Lagos. I write TypeScript, React, Python and Rust. The full plan is in `docs/PLAN.md`; read it before anything else.

## The product

Jupiter Perps doesn't send margin calls. On its JLP markets (SOL, ETH, BTC) an hourly borrow fee comes out of collateral, so the liquidation price creeps toward market even when price is flat. No Wick is the margin call Jupiter doesn't send:
1. **Replay:** position key or liquidation tx → price vs liquidation price over time, every fee charged, where the collateral went, the smallest top-up that would have survived.
2. **Watch:** wallet → open positions → hours until the liquidation price reaches market at current borrow rates, with a range from the last 7 days' rates.
3. **Save:** a Telegram alert at the user's threshold with a link to a page that builds one transaction, adding collateral to the user's own position, which the user signs in their own wallet. Same endpoint follows the Solana Actions spec.

Out of scope: Beta markets, other venues, opening/closing/resizing trades, any transaction without the user's signature, holding funds.

## Platform rules

- Jupiter Perps program: `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`. Starting point: github.com/julianfssen/jupiter-perps-anchor-idl-parsing (last updated Sep 2025, likely stale). Fetch the on-chain IDL and diff before relying on any layout. Record every verified fact and its source in `docs/CHAIN.md`. Never guess a field, discriminator, account order or formula.
- Events are Anchor CPI events via the event authority; decode inner instructions as in `get-perpetuals-events.ts`.
- RPC: Helius (key in `.env`). Cache raw transactions on disk.
- Numbers: BN or bigint end to end; floats only for display. Every figure must trace to an on-chain event, account read or recorder snapshot. Interpolated values are flagged `estimated` in the data model and drawn dashed.
- Save: server builds and simulates the unsigned transaction; refuses any instruction other than adding collateral to a position owned by the requesting wallet; caps the amount at the user's maximum. Never store keys.

## Phases. Stop after each, show me it working, and list what you verified and what you couldn't.

0. **De-risk** (tonight):
   a. Fetch and diff the on-chain IDL.
   b. Decode one real `LiquidateFullPositionEvent` and reproduce its liquidation price from the formula in `docs/PLAN.md` within $0.01.
   c. **Collateral deposit:** I'll make a $2 deposit on a tiny position at jup.ag and give you the signature. Decode it: instruction, params, accounts, whether a keeper fills it in a second transaction, whether any Jupiter co-signer is required. Then write a script that builds the same transaction for my wallet, simulates it, and (after I confirm) sends it. This decides whether Save exists, so report plainly.
   d. Is `fundingFeeUsd` per update or since open; does a deposit settle fees and reset the snapshot?
   e. Price history source for SOL/ETH/BTC (Pyth Benchmarks first); compare with Jupiter's oracle at a few liquidation timestamps.
   f. Recorder: every 60s snapshot each JLP custody's `fundingRateState`, jump-rate params, `assets.owned/locked`, and oracle prices into Postgres. Dockerfile for Railway. I deploy it tonight.
1. **Indexer:** last 30 days of liquidations with price move from entry, borrow fees, fee share of lost collateral. Test recomputed liquidation prices against 20 events. Give me the SQL for the headline: liquidations last week with price within 2% of entry.
2. **Engine** (pure functions, unit-tested on recorded real data): replay timeline, borrow-fee path (exact from recorder, else utilization-weighted interpolation anchored to the on-chain total), counterfactual, hours-left with range, top-up amount for a target number of hours.
3. **Replay page** (Next.js): chart, collateral ledger, plain summary line, shareable URL, OG image.
4. **Watch + alerts:** Watch page; Telegram bot (link wallet, threshold, max top-up); websocket subscriptions to custody and position accounts (fallback: poll every 60s).
5. **Save:** `/save/<position>` page with wallet adapter, plus a Solana Actions GET/POST endpoint for the same transaction. Show what the transaction does in words, amount, liquidation price before → after; after confirmation show the new values and the Solscan link. Test on Phantom mobile from a Telegram link.
6. README (including "exact vs estimated" and the Save safety rules), demo script, deploy.

If phase 0c fails (we can't build the deposit ourselves), tell me immediately. The fallback is an alert linking to jup.ag with the amount to enter, and we re-plan phase 5.

## Ground rules

- One journey working end to end on mainnet beats breadth. Cut in this order if behind: blink rendering on X/dial.to, pre-recorder estimated paths, replay counterfactual, websockets, our own deposit transaction. Never cut the real replay, the collateral ledger, or the alert with hours left and the amount to add.
- Copy is plain and concrete, like: "SOL moved 0.8%. There was no wick. Borrow fees moved your liquidation price $4.10 over 3 days." / "SOL long 15x: about 6 hours left at current borrow rates. Add $38 to make it about 4 days." No "seamless", "empowering", "revolutionize".
- Design: a statement and a notice, not a trading terminal. Neutral greys, one alarm colour for the liquidation line, monospaced figures, no gradients, no hero section.
- Footer everywhere: "No Wick never holds your funds. You sign every transaction yourself. Not financial advice."
- Truncate wallet addresses on public pages.
- Before any mainnet send, show me the simulated transaction and wait for my yes.
- Disagree with me when I'm wrong. Ask before anything expensive to reverse.

Start with phase 0.
