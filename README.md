![No Wick](brand/readme-header.png)

<div align="center">

# No Wick

### The margin call Jupiter Perps doesn't send

[![Network](https://img.shields.io/badge/Network-Solana_Mainnet-black?logo=solana)](https://solscan.io/account/PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu)
[![Markets](https://img.shields.io/badge/Markets-SOL_%7C_ETH_%7C_BTC-blue)](#what-it-does)
[![Engine Tests](https://img.shields.io/badge/Engine_Tests-17_passing-success)](src/engine)
[![Web](https://img.shields.io/badge/Web-nowick.vercel.app-black?logo=vercel)](https://nowick.vercel.app)
[![Telegram](https://img.shields.io/badge/Telegram-@NowickSolanaBot-26A5E4?logo=telegram&logoColor=white)](https://t.me/NowickSolanaBot)

<br/>

**[Live App](https://nowick.vercel.app)** · **[Telegram Bot](https://t.me/NowickSolanaBot)** · **[Verified On-Chain Facts](docs/CHAIN.md)** · **[Build Plan](docs/PLAN.md)** · **[Deploy Guide](docs/DEPLOY.md)**

---

</div>

> **Status, honestly stated.** Replay, Watch and the Telegram bot run against real Solana mainnet data. **Save** builds, checks and simulates a real collateral deposit on real positions, but **no one has yet signed and sent one through No Wick**, and it has not been tested in Phantom mobile. The hosted background worker runs on a best-effort schedule, so data can lag. See [Known Limits](#known-limits).

## Executive Pitch

### The Problem: Liquidation Arrives Without a Warning

Jupiter Perps does not prompt traders to add collateral before a position is liquidated. Fees come out of collateral, including an hourly borrow fee on the SOL, ETH and BTC markets, and every dollar taken moves the liquidation price closer to the market.

Afterwards, the trader is left asking why a position vanished when the price barely moved.

### The Solution: Replay, Watch, Save

- **Replay.** Paste a liquidated position or transaction. See the liquidation price against the market and a ledger of where every dollar of collateral went: fees versus price move.
- **Watch.** Paste a wallet. See each open position's hours left before borrow fees alone bring the liquidation price to the market, with a range from recent rates.
- **Save.** A Telegram alert states the hours left and the top-up needed, and links to a page that builds one transaction: add collateral to your own position. You sign it in your own wallet.

---

## What the Data Says

Measured from indexed on-chain liquidation events, 7-day window, read from the live site on 2 December 2026. The index held about six days of history at that point.

| Finding | Value |
| :--- | :--- |
| Liquidations where price was within 2% of entry | **84.8%** |
| Median time a liquidated position had been open | **1.5 hours** |
| Median borrow fee as a share of collateral | **0.09%** |

**What this does not show.** Most of these liquidations were not caused by borrow fees. They were typically short-lived, highly leveraged positions that a small move wiped out. Borrow-fee creep is real and measurable, but it decides the outcome mainly for positions held for days, which is what Watch is for.

---

## What It Does

| Route | What you get |
| :--- | :--- |
| [`/`](https://nowick.vercel.app) | Live statistics, a real example chart and recent liquidations |
| `/replay/<position or signature>` | Summary line, price and liquidation-price chart, collateral ledger, smallest surviving top-up, share image |
| `/watch/<wallet>` | Open positions with leverage, liquidation price, hours left and a suggested top-up |
| `/save/<position>` | Quote, plain-words description, liquidation price before and after, wallet signature |
| `/api/actions/save/<position>` | Solana Actions GET/POST endpoint for the same deposit |

### Telegram

```
/watch <wallet> [threshold hours, default 6] [max top-up $, default 50]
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
| Collateral deposit | Quote for a real position simulated successfully on mainnet, nothing signed or sent |
| Borrow fee behaviour | Accumulates from position open; adding collateral does not reset it |

```
maxLoss  = size / maxLeverage + positionFee + borrowFee
liqPrice = entry ∓ |collateral − maxLoss| × entry / size     (− long, + short)
```

### What Is Exact and What Is Estimated

- **Exact, from the chain:** entry price, trigger price, size, collateral, fees, liquidation time.
- **Exact where recorded:** the borrow-fee path between recorder snapshots.
- **Estimated:** the path where no snapshot exists. It is drawn dashed and anchored to the on-chain fee total.
- **Approximate:** the market price line usually has only the entry and trigger points. Recorded prices come from Jupiter's market API, not its on-chain oracle.
- **Projected:** hours left assumes the current borrow rate continues.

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
| Recorder, forward indexer, alert loop | GitHub Actions ([worker.yml](.github/workflows/worker.yml)) |

---

## Why Solana

- **The history is public.** Position changes and liquidations are program events anyone can rebuild and check without asking Jupiter.
- **State is readable live.** Custody accounts expose the borrow-fee accumulator that drives the projection.
- **A warning can be answered.** The deposit is a single signed transaction, cheap and fast enough to act on from a chat message.

---

## Save Safety Rules

- No Wick never holds funds or private keys.
- Before showing a transaction, and again before relaying a signed one, the server checks that it has exactly one Jupiter Perps instruction, that the instruction is `instantIncreasePosition` with a size change of zero, and that it names the expected position and owner.
- The quote is simulated against mainnet before it is shown.
- Jupiter's keeper accounts co-sign; the transaction is completed through Jupiter's own execute endpoint.

**Not yet enforced:** the check does not restrict instructions for other programs in the same transaction, and does not compare the deposit amount inside the transaction with the amount requested. The Save page caps requests at $10,000, not at the user's Telegram maximum. Review the transaction in your wallet before signing.

---

## Known Limits

- Save has not been signed and sent end to end, and has not been tested on Phantom mobile.
- The Solana Actions endpoint has not been tested as a blink, and its icon is a placeholder.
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
pnpm test                       # engine unit tests, including real-liquidation fixtures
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
