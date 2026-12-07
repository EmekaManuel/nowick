# No Wick

**A margin call for Jupiter Perps traders: see why a position was liquidated, get a Telegram warning before the next one, and add collateral from the message.**

No Wick reads Jupiter Perps (the perpetual futures exchange on Solana) straight from the chain. It rebuilds each position's liquidation price and every fee taken from its collateral, warns on Telegram when price or fees bring a position close to liquidation, and builds a deposit transaction that the trader signs in their own wallet.

**Status: live on Solana mainnet, with small real amounts.** Replay, Watch and the Telegram alerts run on real mainnet data. Save has sent one real deposit end to end: $0.30 of SOL into the builder's own position on 7 Dec 2026 ([transaction](https://solscan.io/tx/4WFbRv2idujurJHHUHBxtZTAbjos9nYnUjM1Cc3z8VcWgQizkHj8BYsNpBHWKy3fHZy4DzAcw6wUtUFCpPWNhxWB)). Phantom and Solflare currently warn that the site may be malicious; see [Limitations](#limitations).

| | |
|---|---|
| Live app | [nowick.vercel.app](https://nowick.vercel.app) |
| Telegram bot | [@NowickSolanaBot](https://t.me/NowickSolanaBot) |
| Demo video | [Product pitch, 2:10](https://youtu.be/5s7iI_DLoQw) · [Technical walkthrough, 2:07](https://youtu.be/VAzrtXGuryM) |
| Proof | [First Save deposit on mainnet](https://solscan.io/tx/4WFbRv2idujurJHHUHBxtZTAbjos9nYnUjM1Cc3z8VcWgQizkHj8BYsNpBHWKy3fHZy4DzAcw6wUtUFCpPWNhxWB) · [docs/CHAIN.md](docs/CHAIN.md): every on-chain fact we rely on, with signatures |
| Source | [github.com/EmekaManuel/nowick](https://github.com/EmekaManuel/nowick) |

Built for the Perps and Prediction Markets hackathon (Solana Foundation, Dec 2026). Entered in the main track.

**Contents:** [Problem](#the-problem) · [Result](#the-headline-result) · [What it does](#what-it-does) · [Check it yourself](#check-it-yourself) · [How it works](#how-it-works) · [Judging criteria](#judging-criteria) · [Proof](#proof) · [Run it](#run-it) · [Status](#status-what-is-real-and-what-is-not-yet) · [Limitations](#limitations) · [Disclosure](#disclosure)

Judging? Start at [Check it yourself](#check-it-yourself).

---

## The problem

A trader opens a BTC long on Jupiter Perps at about 210x. Jupiter sends no margin call. Fees come out of collateral as they are charged: an opening fee, a borrow fee every hour, and a closing fee. Each dollar taken moves the liquidation price toward the market. In [our example](https://nowick.vercel.app/replay/S7AUbELoX6BopXtWNJxCfhLKN4ChRcZGJapS1T5vn42C17qEBZWmb7r5BqANQjMk3gFYrx2URWVWSCr6UzeQvtx), BTC moved 0.2% in 8 minutes and the position was gone. A $5 top-up would have kept it open. On the live home page on 7 Dec 2026, **7,459 of 13,275 Jupiter liquidations in the past 7 days (56.2%) happened within 2% of the entry price.**

## The headline result

**We rebuild Jupiter's liquidation price from public chain data alone, and it matches the real trigger price closely.** Across 5,663 real liquidations indexed from 21 Nov to 2 Dec 2026, the median relative error is **0.0092%** (90th percentile 0.056%, worst 0.60%). In dollars, 2,218 are within $0.01 and 3,767 within $0.10. Dollar error grows with the asset price, so BTC positions show the largest gaps. We re-ran this on 7 Dec with `pnpm test-formula`. It needs a Helius key and the local index ([script](scripts/test-formula-against-indexed.ts)).

**Replay's collateral ledger adds up.** In 60 sampled liquidated trades, including ones with later deposits and partial closes, every dollar deposited is matched to a fee, the price move or the remainder, and all 60 agree with the program's own collateral figures to the cent ([docs/CHAIN.md, "Event fees are per event"](docs/CHAIN.md#event-fees-are-per-event)).

## What it does

| Who | What they can do |
|---|---|
| A trader who was liquidated | Paste the position or transaction into **Replay**. See the price against the liquidation price, and a ledger of where every dollar of collateral went. |
| A trader with open positions | Paste a wallet into **Watch**. See each position's distance from liquidation, the hours until borrow fees alone would close that gap, and a suggested top-up. |
| A trader who wants warnings | Send `/watch <wallet>` to the Telegram bot. Get a **price** warning (the market is within 0.5% of the liquidation price by default) and a **fee** warning (borrow fees leave fewer hours than you set). Both are checked every minute. |
| The same trader, after an alert | Tap the link to **Save**. It builds one transaction that only adds collateral to your own position, checks it, simulates it, and shows the new liquidation price. You sign in your own wallet. |
| A wallet or blink client | `GET /api/actions/save/<position>` is a Solana Action (the standard behind "blinks", shareable transaction links). It checks that the connecting wallet owns the position, then sends you to the Save page. |

Telegram commands:

```
/watch <wallet> [fee warning hours, default 6] [max top-up $, default 50] [price warning %, default 0.5, 0 = off]
/stop <wallet>
/list
```

## Check it yourself

About 5 minutes. No keys, no wallet, no funds.

**1. See a finished result.** Open a Replay of a real BTC liquidation from 1 Dec 2026:
[nowick.vercel.app/replay/S7AUbELo…Qvtx](https://nowick.vercel.app/replay/S7AUbELoX6BopXtWNJxCfhLKN4ChRcZGJapS1T5vn42C17qEBZWmb7r5BqANQjMk3gFYrx2URWVWSCr6UzeQvtx).
You should see "BTC moved 0.2%. There was no wick.", a ledger that starts "Where your $18.25 went" (position fees $4.03, price impact $0.67, borrow fees $0.01, liquidation fee $6.70, price move $6.85, remaining $0.00), and "The smallest top-up that would have survived: $5."

**2. Don't trust our site.** Open the same transaction on Solscan:
[solscan.io/tx/S7AUbELo…Qvtx](https://solscan.io/tx/S7AUbELoX6BopXtWNJxCfhLKN4ChRcZGJapS1T5vn42C17qEBZWmb7r5BqANQjMk3gFYrx2URWVWSCr6UzeQvtx).
It calls the Jupiter Perps program [`PERPHjGB…qJu`](https://solscan.io/account/PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu). Its `LiquidateFullPositionEvent` gives entry price $60,879.32 and trigger price $60,755.19, a 0.204% move. The decoding is written up in [docs/CHAIN.md](docs/CHAIN.md#liquidatefullpositionevent-decode).

**2b. See a real deposit.** [This transaction](https://solscan.io/tx/4WFbRv2idujurJHHUHBxtZTAbjos9nYnUjM1Cc3z8VcWgQizkHj8BYsNpBHWKy3fHZy4DzAcw6wUtUFCpPWNhxWB) is a $0.30 Save deposit sent through No Wick on 7 Dec. Its logs show `Instruction: InstantIncreasePosition` and `Collateral added in USD: 300576`, signed by the owner and by Jupiter's two keepers. If you try Save yourself, Phantom and Solflare will currently warn about the site ([why](#limitations)).

**3. Watch it refuse.** Save's relay endpoint checks a signed transaction again before passing it to Jupiter. Send it junk:

```bash
curl -s -X POST -H 'content-type: application/json' \
  -d '{"signedTxBase64":"AAAA","rawAmount":"1"}' \
  https://nowick.vercel.app/api/save/DR8CRsTQepbMyAntqnPLxXTZ5XZ4MNZiar8BMh34wvNM/execute
# {"error":"Refusing to relay: Reached end of buffer unexpectedly"}
```

Step 4 below runs the full set of refusals against tampered copies of real Jupiter deposit transactions.

**4. Run the checks locally.** The tests use real mainnet transactions saved as fixtures, so they need no keys and no `.env`:

```bash
git clone https://github.com/EmekaManuel/nowick && cd nowick
pnpm install
pnpm test
```

You should see `ℹ tests 36`, `ℹ pass 36`, `ℹ fail 0`. Tests to look for:
- `liquidationPrice reproduces the real BTC long liquidation within $0.31`
- `buildLedger accounts for every dollar of a trade with a later deposit`
- `token: refuses an added transfer of the owner's SOL`
- `sol: refuses redirecting the SOL wrap to someone else`

## How it works

```
 Jupiter Perps program (Solana mainnet)
   |  position events                 |  custody accounts (borrow rate)
   v                                  v
 indexer, every 10 min           recorder, every 1 min
   \                                 /
    +--------> Postgres <-----------+
                  |
                  v
 engine: liquidation price, fee path, hours left, top-up
     |                    |                     |
  Replay, Watch      Telegram alerts ----> Save page
                                              |
              Jupiter quote -> our check + simulation -> your wallet signs
                                              |
                     Jupiter co-signs and sends (/transaction/execute)
```

1. **Index.** The indexer reads Jupiter Perps events (increase, decrease, liquidate) from mainnet. Jupiter emits them as Anchor self-CPI events (event data passed to the program's own log instruction), which carry an extra 8-byte tag before the event ID. `src/jobs/indexer.ts`, `src/chain/idl.ts`.
2. **Record.** Every minute the recorder reads the custody accounts (Jupiter's per-asset pool accounts for SOL, ETH, BTC, USDC and USDT) for their cumulative borrow rate, plus market prices from Jupiter's API. `src/jobs/recorder.ts`.
3. **Compute.** Pure functions turn that into a liquidation price, a fee path, hours left and a top-up. `src/engine/liquidation-math.ts`, `src/engine/borrow-rate.ts`, `src/engine/replay.ts`, `src/engine/price-alert.ts`.

   ```
   maxLoss  = size / maxLeverage + positionFee + borrowFee
   liqPrice = entry ∓ |collateral − maxLoss| × entry / size     (− long, + short)
   ```

4. **Warn.** Each minute, alerts check every subscription against the price and fee thresholds. A warning repeats hourly, or sooner if the gap halves. `src/jobs/alerts.ts`, `src/jobs/telegram.ts`.
5. **Save.** Our server asks Jupiter's API for a deposit transaction, decodes it instruction by instruction, simulates it on mainnet, and only then shows it. The user signs. The server checks the signed transaction again, then posts it to Jupiter's execute endpoint. Jupiter's keepers (its own signing services) add their co-signatures and send it. `src/data/save-data.ts`, `src/chain/validate-save-tx.ts`, `app/api/save/[position]/execute/route.ts`.
6. **Schedule.** One external scheduler (cron-job.org) calls `app/api/cron/tick/route.ts` on Vercel every minute. The tick runs the recorder and alerts each minute and the indexer every 10 minutes. `src/jobs/tick.ts`.

### Save's transaction check

No Wick never holds funds or keys. Before it shows a transaction, and again before it relays a signed one, `src/chain/validate-save-tx.ts` requires:

- exactly one Jupiter Perps instruction: `instantIncreasePosition`, with zero size change, on the expected position, owned by the expected wallet, funded from that wallet's own token account
- a deposit equal to the requested amount, to the base unit (for SOL, the wrapping transfer must match too)
- no other instructions except those seen in real Jupiter deposits: compute budget (priority fee capped at 0.005 SOL), signature verification, Jupiter's oracle update (which must not touch your accounts), and wrapped-SOL setup and close
- an amount within the cap: the maximum you set with `/watch` for links from alerts (signed with `src/chain/cap-token.ts`), otherwise $10,000, with 2% allowed for price movement at relay

Anything else is refused with a reason, for example `Refusing this transaction: it would change your position size` or `Refusing this transaction: unrecognised program <id>`.

## Judging criteria

We entered the **main track** ($50,000, awarded by the Solana Foundation). No sponsor bounty applies: the only prize bounty is for PREDICT's pm-AMM, and No Wick does not use it. On the hackathon's list of what to build, No Wick is under *Perpetuals: "margin and risk engines, liquidations and keepers"* and *Infrastructure: "risk dashboards"*.

The main track asks one question: "could this be a real product that people will actually use?"

| Requirement (the hackathon's own words) | Evidence | Code |
|---|---|---|
| "a real user and problem" | Jupiter Perps sends no margin call. In the 7 days to 7 Dec, 7,459 of 13,275 liquidations happened within 2% of entry ([home page](https://nowick.vercel.app)). 3 outside users set Telegram alerts on positions they were watching (our count; we do not publish their wallets). | `db/headline_query.sql`, `src/data/headline-data.ts` |
| "a working end-to-end demo" | Replay and Watch on live mainnet data. Telegram alerts delivered on 1 and 3 Dec. Save sent a real $0.30 deposit through No Wick's page, our relay check and Jupiter's keepers ([tx](https://solscan.io/tx/4WFbRv2idujurJHHUHBxtZTAbjos9nYnUjM1Cc3z8VcWgQizkHj8BYsNpBHWKy3fHZy4DzAcw6wUtUFCpPWNhxWB), 7 Dec). Done once, by the builder. | `src/jobs/alerts.ts`, `src/data/save-data.ts` |
| "a reason it belongs on Solana" | Every position change and liquidation is a public program event we decode without asking Jupiter ([Solscan example](https://solscan.io/tx/S7AUbELoX6BopXtWNJxCfhLKN4ChRcZGJapS1T5vn42C17qEBZWmb7r5BqANQjMk3gFYrx2URWVWSCr6UzeQvtx)). The borrow-fee counter sits in custody accounts anyone can read each minute. The fix is a single collateral deposit you sign from a phone. | `src/chain/idl.ts`, `src/jobs/recorder.ts` |
| "quality of execution" | Liquidation price matches 5,663 real liquidations with a median relative error of 0.0092%. 60 of 60 sampled ledgers reconcile to the cent. 36 offline tests, including 6 kinds of tampered deposit that Save refuses. | `pnpm test`, [Proof](#proof) |
| "make it clear what's new" | Everything was built during the hackathon. First commit on 1 Dec 2026. | [Disclosure](#disclosure) |
| "Open-source components are fine if you say so" | Libraries and starting references are listed. | [Disclosure](#disclosure) |

## Proof

| What | Result | Check it |
|---|---|---|
| Liquidation-price formula, 5,663 real liquidations (21 Nov–2 Dec) | Median relative error 0.0092%, p90 0.056%, worst 0.60%. Re-run 7 Dec. | `pnpm test-formula` (needs Helius key and local index) |
| Formula on two fixed real liquidations | BTC long within $0.31, SOL short within $0.01 | `pnpm test`, `src/engine/liquidation-math.test.ts` |
| Pre-deposit liquidation price against Jupiter's own API | $73.102696 vs Jupiter's $73.110078 (0.01%), SOL long, 1 Dec | [docs/CHAIN.md](docs/CHAIN.md#phase-5-save--end-to-end-quotevalidatesimulate-confirmed-on-real-positions) |
| Replay ledger reconciliation | 60 of 60 sampled trades reconcile to the cent | [docs/CHAIN.md](docs/CHAIN.md#event-fees-are-per-event) |
| **Save, signed and sent**, builder's own SOL long at 1.1x | One `InstantIncreasePosition`, `Collateral added in USD: 300576` ($0.30), co-signed by Jupiter's keepers. Wallet paid 0.004859 SOL including network fees. 7 Dec, 11:49 UTC. | [Solscan](https://solscan.io/tx/4WFbRv2idujurJHHUHBxtZTAbjos9nYnUjM1Cc3z8VcWgQizkHj8BYsNpBHWKy3fHZy4DzAcw6wUtUFCpPWNhxWB) |
| Save deposit quote, real open SOL short, $2 USDC | Mainnet simulation succeeded (`err: null`), logs `Collateral added in USD: 1999638`. Nothing signed or sent. 1 Dec. | [docs/CHAIN.md](docs/CHAIN.md#collateral-deposit-mechanism-empirical--answered-save-exists-architecture-revised) |
| A deposit settles the outstanding borrow fee | SOL long, $2 deposit: logs `Collected fee: 7951875`, `Collateral added in USD: 2000030`. Simulation only. | [docs/CHAIN.md](docs/CHAIN.md#a-deposit-settles-the-borrow-fee-corrects-the-1-dec-conclusion-above) |
| Telegram alert delivered | A real alert for a real open 53x SOL short reached Telegram, 1 Dec. A later live alert was captured for the demo on 3 Dec. | commit `3983b9c` |
| Live indexing | The home page listed liquidations from 4–5 hours earlier when read on 7 Dec | [nowick.vercel.app](https://nowick.vercel.app) |

### What Save refuses

Every row is a test in `src/chain/validate-save-tx.test.ts` (rows 1–4 run on both fixtures), run against a real captured Jupiter deposit (one SOL-collateral, one token-collateral) that was then altered.

| # | Tampering | What it shows | Stopped by |
|---|---|---|---|
| 1 | Deposit amount changed | You get exactly the amount you approved | `the deposit does not match the amount you asked for` |
| 2 | Extra transfer of the owner's SOL added | Nothing can ride along with the deposit | an error starting `Refusing this transaction` |
| 3 | Instruction for an unknown program added | Only known programs are allowed | `unrecognised program <id>` |
| 4 | A different position | The deposit goes to the position you chose | `wrong position` |
| 5 | SOL wrap redirected to another account | Your SOL goes only into your own wrapped-SOL account | `unexpected system instruction` |
| 6 | Alert cap token used for another position | An alert's limit cannot be moved to another position | `src/chain/cap-token.ts` rejects it |

### What the data says (live, 7 Dec 2026)

Read from the [home page](https://nowick.vercel.app). These figures update as the indexer runs.

| Finding | Value |
|---|---|
| Liquidations in the past 7 days within 2% of entry price | 56.2% (7,459 of 13,275) |
| Median time a liquidated position had been open | 1.1 h (48.8% under an hour, 20.4% over a day) |
| Median borrow fee charged at liquidation, as a share of remaining collateral | 0.04% |

**What this does not show.** Borrow fees did not cause most of these liquidations. Most were short-lived, high-leverage positions that a small move wiped out. Borrow fees matter mainly for positions held for days, which is what Watch and the fee warning are for. On 2 Dec the same home-page figure read 84.8%. The share changes with the market.

## Run it

Requires Node 24.12.0 (see `.nvmrc`) and pnpm 10 (we used 10.26.2).

**No keys needed:**

```bash
pnpm install     # install dependencies
pnpm test        # 36 engine and Save-check tests on real mainnet fixtures
```

**Full app** (needs Postgres, a [Helius](https://helius.dev) RPC key, and a Telegram bot token for alerts):

```bash
cp .env.example .env     # then fill in Helius, Postgres and Telegram values
pnpm db:migrate          # create tables from db/schema.sql
pnpm dev                 # web app on http://localhost:3000
pnpm recorder            # read custody accounts every 60 s
pnpm index-forward       # index events up to the chain tip
pnpm indexer             # walk history backward
pnpm telegram-bot        # local long-polling bot
```

| Do this | See this |
|---|---|
| Open `/replay/<liquidation signature>` | Price chart, collateral ledger, smallest top-up that would have survived |
| Open `/watch/<wallet>` | Each open position's distance from liquidation and hours left |
| `pnpm decode-liquidation <signature>` | The decoded `LiquidateFullPositionEvent` fields |
| `pnpm test-save-quote <open position>` | Quote, check and mainnet simulation. Signs and sends nothing. |
| `pnpm test-formula` | The formula against every indexed liquidation, with the error summary |

Hosting (Vercel, Supabase, cron-job.org) is described in [docs/DEPLOY.md](docs/DEPLOY.md).

## Status: what is real and what is not yet

| Part | State |
|---|---|
| Replay, Watch, home-page statistics | Live on mainnet data |
| Telegram price and fee warnings | Live. Real alerts delivered on 1 Dec and 3 Dec. 3 outside users so far (our count) |
| Indexer and recorder | Live, run every 10 min and every 1 min by an external scheduler |
| Save quote, check and simulation | Live on mainnet for real open positions |
| Save sign and send | Live. Run once end to end on mainnet, by the builder, for $0.30 ([tx](https://solscan.io/tx/4WFbRv2idujurJHHUHBxtZTAbjos9nYnUjM1Cc3z8VcWgQizkHj8BYsNpBHWKy3fHZy4DzAcw6wUtUFCpPWNhxWB)). |
| Save on Phantom mobile | Built (deep link into Phantom). Not tested. |
| Wallet reputation | Phantom and Solflare flag the site (see Limitations) |
| Solana Action (blink) | Live endpoint. Not tried in a blink client. |

## Limitations

- **Wallets warn about the site.** On 7 Dec, Solflare (via Blockaid) showed "Scam site detected" and Phantom showed "This dApp could be malicious" for `nowick.vercel.app`, and both blocked the deposit until overridden. We think this is because the site is new, on a shared `vercel.app` domain, names Jupiter, and builds Jupiter Perps transactions. The transaction itself passes our checks and simulation. We have asked both wallets for a review. Until it clears, a normal user would likely stop at this warning.
- **Save has run end to end once.** One $0.30 deposit from the builder's own wallet. No outside user has used it yet.
- **Jupiter is trusted for the deposit.** Jupiter's API builds the transaction and its keepers co-sign and send it. We check what we are given, but we depend on Jupiter's endpoint being up.
- **A blink cannot deposit directly.** The transaction needs Jupiter's keeper signatures, so the Action links out to the Save page. Not every blink client supports external links.
- **The alert's cap applies only to the alert's link.** Opening Save directly uses the $10,000 ceiling.
- **Alerts can arrive late.** Price is checked once a minute, so a fast move can liquidate before a message arrives.
- **One scheduler, no backup.** If cron-job.org stops calling us, recording and alerts stop. The tick route returns `500` when the newest snapshot is over 10 minutes old, but nothing pages us.
- **Hours left is a projection.** It assumes the last hour's borrow rate continues and the price holds still.
- **Replay has gaps.** Its chart starts at the last change to a position. Trades with more than 600 transactions get a liquidation-only ledger. Borrow-fee paths between recorder snapshots are estimated, drawn dashed, and anchored to the on-chain total. Market prices come from Jupiter's API, not its on-chain oracle.
- **Free-tier hosting.** Supabase pauses after about a week idle. Snapshots are pruned to 14 days. Vercel Hobby is for non-commercial use.
- **Small, unverified traction.** 3 outside users, counted by us. The feedback is informal and nobody has paid.
- **Scope.** SOL, ETH and BTC markets only. No opening, closing or resizing trades.

## Costs, business model, traction, next

- **Costs:** $0 a month so far on free tiers (Vercel, Supabase, cron-job.org, Helius). Helius use is estimated at about 6,000 credits a day against a 1M-a-month free plan. This is an estimate from published credit prices and a measured 23 transactions a minute on 2 Dec ([docs/DEPLOY.md](docs/DEPLOY.md)).
- **Who pays us:** nobody yet. No payment is built. The plan is a monthly subscription for the Telegram bot: watch up to 3 open positions free, then pay for more.
- **Traction:** 3 outside users have tried the Telegram bot and set alerts on positions they were watching. This is our own count; we do not publish their wallets. No payments.
- **Feedback:** these users told us the suggested top-up and the timing of the warnings were accurate, and that they want the warning because Jupiter does not send one. Nothing has shipped from this feedback yet.
- **Next:**
  1. Clear the wallet warnings: a custom domain, "Jupiter" out of the page title, and reviews with Phantom and Blockaid.
  2. Test Save in Phantom mobile and in a blink client.
  3. Add a second scheduler so alerts survive one failing.
  4. Backfill oracle price history so Replay charts need no estimate.

## Layout

| Folder | What it is |
|---|---|
| `app/` | Next.js pages (`/`, `/replay`, `/watch`, `/save`) and API routes (Save quote and execute, Solana Action, Telegram webhook, cron tick) |
| `src/engine/` | Pure functions: liquidation price, fee path, borrow rate, price alerts, Replay ledger. Unit tests live beside them. |
| `src/chain/` | Jupiter Perps IDL, constants, Save transaction check, alert cap tokens, real transaction fixtures |
| `src/data/` | Database access and the data behind each page |
| `src/jobs/` | Indexer, recorder, alerts, Telegram, and the per-minute tick |
| `scripts/` | Command-line tools: decoders, verifiers, indexer and recorder runners, migrations |
| `db/` | Postgres schema and the headline query |
| `docs/` | `CHAIN.md` (verified on-chain facts), `DEPLOY.md` (hosting), `PLAN.md` (build plan) |

## Disclosure

- **Built during the hackathon.** First commit `7e8271d` on 1 Dec 2026; 29 commits to 3 Dec. Submissions close 8 Dec 2026, 4:00 pm ET. No earlier code.
- **Starting references:** [jupiter-perps-anchor-idl-parsing](https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing) and the `jupiter-perps-api-sdk` npm package, both by julianfssen. The SDK is how we found Jupiter's perps API. We checked every claim from both against mainnet before using it ([docs/CHAIN.md](docs/CHAIN.md)), and fetched the program IDL from chain (`src/idl/perpetuals-onchain.json`).
- **AI use:** built solo by Emeka Manuel with Claude Code. The demo narration uses an ElevenLabs voice.
- **Main libraries and services:** Next.js, React, `@solana/web3.js`, Anchor, Solana Wallet Adapter, node-postgres, bs58. Data from Helius RPC and Jupiter's perps API. Hosted on Vercel, Supabase and cron-job.org.
- No Wick is not affiliated with Jupiter. Not financial advice.

## License

MIT. See [LICENSE](LICENSE).
