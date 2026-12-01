// Confirmed custody pubkeys for the three trading assets — docs/CHAIN.md
// "Recorder running + custody pubkeys identified". Discovered live via the account
// discriminator, not guessed; hardcoded here only as a cache of that discovery.
export const CUSTODY_TO_ASSET: Record<string, string> = {
  "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm": "BTC",
  "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz": "SOL",
  AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn: "ETH",
};

export const ASSET_TO_CUSTODY: Record<string, string> = Object.fromEntries(Object.entries(CUSTODY_TO_ASSET).map(([custody, asset]) => [asset, custody]));
