![No Wick](brand/readme-header.png)

<div align="center">

# No Wick

### The margin call Jupiter Perps doesn't send

[![Network](https://img.shields.io/badge/Network-Solana_Mainnet-black?logo=solana)](https://solscan.io/account/PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu)
[![Markets](https://img.shields.io/badge/Markets-SOL_%7C_ETH_%7C_BTC-blue)](#what-it-does)
[![Tests](https://img.shields.io/badge/Tests-36_passing-success)](src)
[![Web](https://img.shields.io/badge/Web-nowick.vercel.app-black?logo=vercel)](https://nowick.vercel.app)
[![Telegram](https://img.shields.io/badge/Telegram-@NowickSolanaBot-26A5E4?logo=telegram&logoColor=white)](https://t.me/NowickSolanaBot)

<br/>

**[Live App](https://nowick.vercel.app)** · **[Telegram Bot](https://t.me/NowickSolanaBot)** · **[Verified On-Chain Facts](docs/CHAIN.md)** · **[Build Plan](docs/PLAN.md)** · **[Deploy Guide](docs/DEPLOY.md)**

---

</div>

> **Status, honestly stated.** Replay, Watch and the Telegram bot run against real Solana mainnet data. **Save** builds, checks and simulates a real collateral deposit on real positions, but **no one has yet signed and sent one through No Wick**, and it has not been tested in Phantom mobile. Background work depends on one free external scheduler, so alerts stop if it does. See [Known Limits](#known-limits).

## Executive Pitch

### The Problem: Liquidation Arrives Without a Warning

Jupiter Perps does not prompt traders to add collateral before a position is liquidated. Fees come out of collateral, including an hourly borrow fee on the SOL, ETH and BTC markets, and every dollar taken moves the liquidation price closer to the market.

Afterwards, the trader is left asking why a position vanished when the price barely moved.

### The Solution: Replay, Watch, Save

- **Replay.** Paste a liquidated position or transaction. See the liquidation price against the market and a ledger of where every dollar of collateral went: fees versus price move.
- **Watch.** Paste a wallet. See how far the price is from each position's liquidation price, and the hours left before borrow fees alone would close that gap.
- **Save.** A Telegram warning states the distance or the hours left and the top-up needed, and links to a page that builds one transaction: add collateral to your own position. You sign it in your own wallet.

Two warnings, checked every minute: **price** (the market is within your distance of the liquidation price, 0.5% by default, repeated hourly or sooner if the gap halves) and **fees** (borrow fees alone leave fewer hours than your threshold). On high leverage the price warning is the one that fires; borrow fees take days or weeks.

---

## What the Data Says

Measured from indexed on-chain liquidation events, 7-day window, read from the live site on 2 December 2026. The index held about six days of history at that point.

| Finding | Value |
| :--- | :--- |
| Liquidations where price was within 2% of entry | **84.8%** |
| Median time a liquidated position had been open | **1.5 hours** |
| Median borrow fee over the whole trade, as a share of collateral at liquidation ¹ | **0.12%** |

¹ Summed over every event of 3,127 liquidated trades in the full local index. The live site shows a lower figure (about 0.09%) that counts only the fee charged at liquidation, because the hosted database stores liquidations only.

**What this does not show.** Most of these liquidations were not caused by borrow fees. They were typically short-lived, highly leveraged positions that a small move wiped out. Borrow-fee creep is real and measurable, but it decides the outcome mainly for positions held for days, which is what Watch is for.

---

## What It Does

| Route | What you get |
| :--- | :--- |
| [`/`](https://nowick.vercel.app) | Live statistics, a real example chart and recent liquidations |
| `/replay/<position or signature>` | Summary line, price and liquidation-price chart, collateral ledger, smallest surviving top-up, share image |
| `/watch/<wallet>` | Open positions with leverage, liquidation price, distance from it, hours left and a suggested top-up |
| `/save/<position>` | Distance from liquidation, a live estimate of what each amount buys, a checked and simulated quote, wallet signature. On phones without a wallet, a link into Phantom |
| `/api/actions/save/<position>` | Solana Actions endpoint that checks the wallet and hands off to the Save page (mapped in `/actions.json`) |

### Telegram

```
/watch <wallet> [fee warning hours, default 6] [max top-up $, default 50] [price warning %, default 0.5, 0 = off]
/stop <wallet>
/list
```

---

## How It Was Verified

Every layout and formula was checked against mainnet before being relied on. Sources and signatures are logged in [docs/CHAIN.md](docs/CHAIN.md).

| Check | Result |
| :--- | :--- |
| Liquidation-price formula against 279 real liquidations | Median relative error **0.009%**, 90th percentile **0.049%**, worst **0.179%** |
| Same sample in dollars | 97 within $0.01, 178 within $0.10. Dollar error grows with asset price |
| Long and short sides | Both reproduced on real events |
| Collateral deposit | Quotes for real long and short positions simulated successfully on mainnet, nothing signed or sent |
| Save's transaction check | Accepts captured real deposits; refuses a changed amount, an added transfer, an unknown program or a different position |
| Borrow fee behaviour | Accrues on the collateral custody (USDC or USDT for shorts). A deposit collects what is outstanding |
| Replay's ledger | 60 sampled liquidations, including ones with later deposits and partial closes, reconcile to the cent against the program's collateral figures |

```
maxLoss  = size / maxLeverage + positionFee + borrowFee
liqPrice = entry ∓ |collateral − maxLoss| × entry / size     (− long, + short)
```

### What Is Exact and What Is Estimated

- **Exact, from the chain:** entry price, trigger price, size, collateral, fees, liquidation time. The ledger adds up every event from the trade's open; if it cannot read or reconcile them, the page says it covers the liquidation only.
- **Exact where recorded:** the borrow-fee path between recorder snapshots.
- **Estimated:** the path where no snapshot exists. It is drawn dashed and anchored to the on-chain fee total.
- **Approximate:** the market price line usually has only the entry and trigger points. Recorded prices come from Jupiter's market API, not its on-chain oracle.
- **Assumed:** Replay's line uses the closing fee and price impact charged at liquidation for the whole stretch, so it moves only with borrow fees.
- **Projected:** hours left assumes the borrow rate of the past hour continues and the price holds still.
- **Live:** the price warning uses Jupiter's current mark and liquidation price. It is checked once a minute, so a fast move can liquidate before a message arrives.

---

## Architecture

```mermaid
flowchart TD
    subgraph S1["1. Chain Data"]
        A["Jupiter Perps Program"] -->|Self-CPI Events| B["Indexer"]
        A -->|Custody Accounts| C["Recorder"]
        B --> D[("Postgres")]
        C --> D
    end

    subgraph S2["2. Engine, Pure Functions"]
        D --> E["Liquidation Price and Fee Path"]
        E --> F["Ledger, Hours Left, Top-Up"]
    end

    subgraph S3["3. Surfaces"]
        F --> G["Replay and Watch Pages"]
        F --> H["Telegram Alerts"]
    end

    subgraph S4["4. Save"]
        H -->|Link| I["Save Page"]
        I -->|Request Quote| J["Jupiter Perps API"]
        J --> K["Decode, Check and Simulate"]
        K --> L["User Signs in Own Wallet"]
        L -->|Keeper Co-Signature| J
        J --> A
    end
```

| Layer | Hosted On |
| :--- | :--- |
| Web app, API routes, Telegram webhook | Vercel |
| Postgres | Supabase |
| Recorder and alerts (every minute), indexer (every 10) | cron-job.org calling [`/api/cron/tick`](app/api/cron/tick/route.ts) on Vercel |

---

## Why Solana

- **The history is public.** Position changes and liquidations are program events anyone can rebuild and check without asking Jupiter.
- **State is readable live.** Custody accounts expose the borrow-fee accumulator that drives the projection.
- **A warning can be answered.** The deposit is a single signed transaction, cheap and fast enough to act on from a chat message.

---

## Save Safety Rules

- No Wick never holds funds or private keys.
Before showing a transaction, and again before relaying a signed one, the server checks it instruction by instruction ([validate-save-tx.ts](src/chain/validate-save-tx.ts)):

- Exactly one Jupiter Perps instruction: `instantIncreasePosition`, size change zero, on the expected position, owned by the expected wallet, funded from that wallet's own token account.
- The deposit inside the transaction equals the amount requested, to the base unit. For SOL collateral the wrapping transfer must match it too.
- Only the other instructions seen in real Jupiter deposits are allowed: compute budget (priority fee capped at 0.005 SOL), signature verification, Jupiter's oracle update (never with your accounts) and wrapped SOL setup and close. Anything else is refused.
- Amounts are capped. A link from a Telegram alert is signed and enforces the maximum you set with `/watch`; other entry points have a $10,000 ceiling. The relay check allows 2% for price movement.
- The quote is simulated against mainnet before it is shown.
- Jupiter's keeper accounts co-sign; the transaction is completed through Jupiter's own execute endpoint.

Review the transaction in your wallet before signing.

---

## Known Limits

- Save has not been signed and sent end to end, and has not been tested on Phantom mobile.
- You cannot deposit inside a blink. The transaction needs Jupiter's keeper signatures, which only Jupiter's execute endpoint adds, so the Solana Action returns an external link to the Save page. It has not been tried in a blink client, and not every client may support external-link actions.
- The alert maximum applies to the alert's link. Opening Save without it uses the $10,000 ceiling.
- Replay's chart starts at the last change to a position; earlier stretches are in the ledger but not drawn. Trades with more than 600 transactions get a liquidation-only ledger.
- Replay covers only liquidations the indexer has stored.
- Watch's rate range spans only the recorder history available, at most 14 days on the hosted database.
- Beta markets and other venues are out of scope, as are opening, closing and resizing trades.

---

## Local Development

Requires Node (see [.nvmrc](.nvmrc)), pnpm, Postgres and a Helius API key.

```bash
pnpm install
cp .env.example .env     # fill in Helius, DATABASE_URL, Telegram token
pnpm db:migrate
pnpm dev                 # web app on http://localhost:3000
```

```bash
pnpm recorder            # snapshot custodies every 60s
pnpm indexer             # walk history backward
pnpm index-forward       # catch up to the chain tip
pnpm telegram-bot        # local long-polling bot
```

### Verify It Yourself

```bash
pnpm test                       # engine and Save-check tests, with real mainnet fixtures
pnpm test-formula               # formula against every indexed liquidation
pnpm decode-liquidation <sig>   # decode one liquidation event
pnpm test-save-quote <position> # quote, check and simulate; signs nothing
```

---

## Built With

Built solo by **Emeka Manuel** during the Solana Foundation Perps & Prediction Markets hackathon.

Open-source components: [Next.js](https://nextjs.org), [React](https://react.dev), [@solana/web3.js](https://github.com/solana-foundation/solana-web3.js), [Anchor](https://github.com/solana-foundation/anchor), [Solana Wallet Adapter](https://github.com/anza-xyz/wallet-adapter), [node-postgres](https://github.com/brianc/node-postgres) and [bs58](https://github.com/cryptocoinjs/bs58). Starting references: [jupiter-perps-anchor-idl-parsing](https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing) and the `jupiter-perps-api-sdk` package, both by julianfssen. Data from [Helius](https://helius.dev) and Jupiter's perps API.

No Wick is not affiliated with Jupiter.

---

<div align="center">
<b>No Wick never holds your funds. You sign every transaction yourself. Not financial advice.</b><br>
Built for the Solana Foundation Perps & Prediction Markets Hackathon.
</div>
