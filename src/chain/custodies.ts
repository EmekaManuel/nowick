// Confirmed custody pubkeys — docs/CHAIN.md "Recorder running + custody pubkeys identified".
// Discovered live via the account discriminator, not guessed; hardcoded here only as a cache
// of that discovery.
export const CUSTODY_TO_TOKEN: Record<string, string> = {
  "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm": "BTC",
  "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz": "SOL",
  AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn: "ETH",
  G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa: "USDC",
  "4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk": "USDT",
};

/** Just the three trading assets (not the stable collateral custodies). */
export const CUSTODY_TO_ASSET: Record<string, string> = {
  "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm": "BTC",
  "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz": "SOL",
  AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn: "ETH",
};

export const ASSET_TO_CUSTODY: Record<string, string> = Object.fromEntries(Object.entries(CUSTODY_TO_ASSET).map(([custody, asset]) => [asset, custody]));

/** Includes USDC/USDT. Borrow fees accrue on a position's COLLATERAL custody, which for shorts is
 * one of the stables, not the market's custody. */
export const TOKEN_TO_CUSTODY: Record<string, string> = Object.fromEntries(Object.entries(CUSTODY_TO_TOKEN).map(([custody, token]) => [token, custody]));

// Mint addresses (NOT custody pubkeys — a distinct address) for Jupiter's own API and for
// token-decimals lookups. Same values independently confirmed via getParsedAccountInfo
// (src/chain/constants.ts TOKEN_DECIMALS).
export const ASSET_TO_MINT: Record<string, string> = {
  SOL: "So11111111111111111111111111111111111111112",
  BTC: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
  ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
};
