// Confirmed in docs/CHAIN.md "Formula reproduction" — the divisors used throughout the
// liquidation-price/fee math, verified against real liquidations, not assumed.
export const RATE_POWER = 1_000_000_000n;
export const BPS_POWER = 10_000n;

// Verified live via getParsedAccountInfo on each mint (not assumed) — 2026-12-01.
export const TOKEN_DECIMALS: Record<string, number> = {
  SOL: 9,
  BTC: 8,
  ETH: 8,
  USDC: 6,
  USDT: 6,
};
