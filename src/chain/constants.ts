// Confirmed in docs/CHAIN.md "Formula reproduction" — the divisors used throughout the
// liquidation-price/fee math, verified against real liquidations, not assumed.
export const RATE_POWER = 1_000_000_000n;
export const BPS_POWER = 10_000n;
