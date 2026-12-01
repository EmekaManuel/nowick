# No Wick

The margin call Jupiter Perps doesn't send. Full plan: [docs/PLAN.md](docs/PLAN.md). Verified on-chain facts, with sources: [docs/CHAIN.md](docs/CHAIN.md).

Built solo for the Solana Foundation Perps & Prediction Markets hackathon (submissions close Tue 8 Dec 2026, 4pm ET).

## Status

Phase 0 (de-risk) in progress — see docs/CHAIN.md for what's verified so far.

## Setup

```bash
pnpm install
cp .env.example .env   # fill in HELIUS_API_KEY and DATABASE_URL
pnpm fetch-idl          # phase 0a: fetch + save the on-chain Perps IDL
pnpm db:migrate         # apply db/schema.sql
pnpm recorder           # phase 0f: snapshot custodies every 60s
```

## Exact vs. estimated

See the "What's exact and what's estimated" section in [docs/PLAN.md](docs/PLAN.md). This distinction is shown in the UI and must stay accurate — numbers trace to an on-chain event, account read, or recorder snapshot, or they're flagged `estimated`.

## Save safety rules

No Wick never holds funds or private keys. The only transaction it can build is adding collateral to a position owned by the requesting wallet, capped at the user's chosen maximum, simulated and shown before signing. Full rules in docs/PLAN.md.
