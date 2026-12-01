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
- **Claim:** Jupiter Perps program id `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`
- **Source:** user-provided (PLAN.md)
- **Verified:** no — not yet confirmed against mainnet

## IDL drift (reference repo vs on-chain)
- **Claim:** TBD
- **Source:** TBD
- **Verified:** no

## LiquidateFullPositionEvent decode
- **Claim:** TBD
- **Source:** TBD
- **Verified:** no

## Collateral deposit mechanism
- **Claim:** TBD — decides whether Save exists
- **Source:** TBD (needs a real $2 deposit signature from the user)
- **Verified:** no

## fundingFeeUsd semantics
- **Claim:** TBD — per-update vs since-open; does deposit reset snapshot
- **Source:** TBD
- **Verified:** no

## Price history source
- **Claim:** TBD — Pyth Benchmarks vs Jupiter oracle at liquidation timestamps
- **Source:** TBD
- **Verified:** no
