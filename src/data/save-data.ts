// Server-side data access for Save (PLAN.md phase 5). Builds and validates a real deposit
// transaction for a real position; never signs or broadcasts anything itself.
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { loadIdl } from "../chain/idl.js";
import { CUSTODY_TO_ASSET, CUSTODY_TO_TOKEN, ASSET_TO_MINT } from "../chain/custodies.js";
import { TOKEN_DECIMALS } from "../chain/constants.js";
import { validateSaveTransaction, simulateSaveTransaction } from "../chain/validate-save-tx.js";
import { readCapToken } from "../chain/cap-token.js";
import { pool } from "./db.js";
import { getWatchData } from "./watch-data.js";
import { priceMovePerDollar } from "../engine/liquidation-math.js";
import type { Side } from "../engine/types.js";

export interface SaveQuote {
  positionPubkey: string;
  owner: string;
  asset: string;
  side: Side;
  collateralToken: string;
  currentCollateralUsd: number;
  currentLiquidationPriceUsd: number;
  newCollateralUsd: number;
  newLiquidationPriceUsd: number;
  depositAmountToken: number;
  depositAmountUsd: number;
  markPriceUsd: number;
  serializedTxBase64: string;
  signerIndex: number;
  plainDescription: string;
  /** Deposit in the collateral token's base units: the figure the transaction is checked against. */
  rawAmount: string;
  maxUsd: number;
  /** True when maxUsd is the maximum set in Telegram (the link came from an alert). */
  maxIsFromAlert: boolean;
}

/** Jupiter's refusal in words a trader can act on. */
function quoteError(status: number, body: string, token: string): string {
  let parsed: { code?: string; message?: string } = {};
  try {
    parsed = JSON.parse(body);
  } catch {
    /* not JSON */
  }
  if (parsed.code === "insufficient_funds") {
    return `The position's wallet doesn't hold enough ${token} for this deposit${token === "SOL" ? " plus network fees" : ", or lacks SOL for network fees"}.`;
  }
  return parsed.message ? `Jupiter refused the quote: ${parsed.message}` : `Jupiter couldn't quote this deposit (${status}). Try again.`;
}

/** The position's liquidation price as Jupiter reports it now. */
async function getLiquidationPriceUsd(owner: string, positionPubkey: string): Promise<number> {
  const res = await fetch(`https://perps-api.jup.ag/v1/positions?walletAddress=${owner}&includeClosedPositions=false`, {
    headers: { "x-perps-api-version": "v2" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Jupiter positions API failed: ${res.status}`);
  const position = (await res.json()).dataList?.find((p: any) => p.positionPubkey === positionPubkey);
  if (!position) throw new Error("Jupiter does not list this position as open.");
  return Number(position.liquidationPriceUsd) / 1e6;
}

const DEFAULT_MAX_USD = 10_000;

/** The user's Telegram maximum when the link came from an alert, otherwise a fixed ceiling. A bad
 * or outdated token is refused rather than silently falling back to the higher ceiling. */
async function resolveMaxUsd(position: string, owner: string, capToken?: string | null): Promise<{ maxUsd: number; maxIsFromAlert: boolean }> {
  if (!capToken) return { maxUsd: DEFAULT_MAX_USD, maxIsFromAlert: false };
  const secret = process.env.TELEGRAM_BOT_TOKEN;
  const id = secret ? readCapToken(capToken, position, secret) : null;
  const row = id ? (await pool.query(`SELECT wallet_address, max_topup_usd FROM watch_subscriptions WHERE id = $1`, [id])).rows[0] : null;
  if (!row || row.wallet_address !== owner) {
    throw new Error("This alert link is no longer valid. Open the position from Watch, or wait for a new alert.");
  }
  return { maxUsd: Math.min(Number(row.max_topup_usd), DEFAULT_MAX_USD), maxIsFromAlert: true };
}

async function getTokenPriceUsd(token: string): Promise<number> {
  if (token === "USDC" || token === "USDT") return 1;
  const mint = ASSET_TO_MINT[token];
  if (!mint) throw new Error(`No mint known for token ${token}`);
  const res = await fetch(`https://perps-api.jup.ag/v1/market-stats?mint=${mint}`, { headers: { "x-perps-api-version": "v2" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`market-stats failed: ${res.status}`);
  const data = await res.json();
  return Number(data.price);
}

export interface SaveSummary {
  owner: string;
  asset: string;
  side: Side;
  leverage: number;
  sizeUsd: number;
  collateralUsd: number;
  collateralToken: string;
  liquidationPriceUsd: number;
  markPriceUsd: number;
  pricePerDollar: number;
  hoursLeft: number | null;
  maxUsd: number;
  maxIsFromAlert: boolean;
}

/** What the Save page shows before an amount is chosen. */
export async function getSaveSummary(positionPubkey: string, capToken?: string | null): Promise<SaveSummary> {
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const info = await connection.getAccountInfo(new PublicKey(positionPubkey));
  if (!info) throw new Error("Position not found on-chain. It may be closed, or the link is wrong.");
  const position = new BorshAccountsCoder(loadIdl()).decode("Position", info.data);
  if (position.sizeUsd.isZero()) throw new Error("This position is closed.");
  const owner = position.owner.toString();
  const collateralToken = CUSTODY_TO_TOKEN[position.collateralCustody.toString()];
  const open = (await getWatchData(owner)).find((p) => p.positionPubkey === positionPubkey);
  if (!open || !collateralToken) throw new Error("Jupiter does not list this position as open on a supported market.");
  const { maxUsd, maxIsFromAlert } = await resolveMaxUsd(positionPubkey, owner, capToken);
  const { asset, side, leverage, sizeUsd, collateralUsd, liquidationPriceUsd, markPriceUsd, pricePerDollar, hoursLeft } = open;
  return { owner, asset, side, leverage, sizeUsd, collateralUsd, collateralToken, liquidationPriceUsd, markPriceUsd, pricePerDollar, hoursLeft, maxUsd, maxIsFromAlert };
}

/** Re-checks a signed transaction before it is relayed. Owner and collateral token come from the
 * chain, not from the client. */
export async function verifySignedSave(positionPubkey: string, signedTxBase64: string, rawAmount: string, capToken?: string | null): Promise<void> {
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const info = await connection.getAccountInfo(new PublicKey(positionPubkey));
  if (!info) throw new Error("Position not found on-chain");
  const position = new BorshAccountsCoder(loadIdl()).decode("Position", info.data);
  const owner = position.owner.toString();
  const token = CUSTODY_TO_TOKEN[position.collateralCustody.toString()];
  if (!token) throw new Error("Unsupported collateral token");
  if (!/^[1-9]\d{0,18}$/.test(rawAmount)) throw new Error("Invalid amount");

  const { maxUsd } = await resolveMaxUsd(positionPubkey, owner, capToken);
  const valueUsd = (Number(rawAmount) / 10 ** TOKEN_DECIMALS[token]) * (await getTokenPriceUsd(token));
  // 2% allows for the price moving between the quote and the signature.
  if (valueUsd > maxUsd * 1.02) throw new Error(`Deposit of about $${valueUsd.toFixed(2)} is over the $${maxUsd} maximum`);

  await validateSaveTransaction(connection, signedTxBase64, {
    position: positionPubkey,
    owner,
    collateralMint: ASSET_TO_MINT[token],
    rawAmount: BigInt(rawAmount),
  });
}

/** Reads the position and applies the checks every Save request must pass before anything is built:
 * it exists, is open, is on a supported market, and the amount is within the maximum. */
export async function loadSaveTarget(positionPubkey: string, requestedAmountUsd: number, capToken?: string | null) {
  const idl = loadIdl();
  const accountsCoder = new BorshAccountsCoder(idl);
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");

  const positionInfo = await connection.getAccountInfo(new PublicKey(positionPubkey));
  if (!positionInfo) throw new Error("Position not found on-chain — it may be closed or the key is wrong.");
  const position = accountsCoder.decode("Position", positionInfo.data);

  const custodyPubkey = position.custody.toString();
  const collateralCustodyPubkey = position.collateralCustody.toString();
  const asset = CUSTODY_TO_ASSET[custodyPubkey];
  const collateralToken = CUSTODY_TO_TOKEN[collateralCustodyPubkey];
  if (!asset || !collateralToken) throw new Error("Position is on a custody No Wick doesn't support (out of scope: only SOL/BTC/ETH markets).");

  // Anchor decodes the `Side` enum (variants None/Long/Short) as an object keyed by the exact
  // variant name — confirmed by testing against a real position to come back "Short" (PascalCase,
  // matching the Rust name), not lowercased as might be assumed from other anchor versions.
  // Jupiter's own API wants lowercase, so normalize once here.
  const sideKey = Object.keys(position.side)[0]?.toLowerCase();
  if (sideKey !== "long" && sideKey !== "short") throw new Error(`Position side is "${sideKey}", not Long or Short — can't Save this`);
  const side: Side = sideKey === "short" ? 2 : 1;
  const sideStr = sideKey;
  const owner = position.owner.toString();

  // A closed position's account stays on-chain with zero size; a deposit would open a new one.
  if (position.sizeUsd.isZero()) throw new Error("This position is closed.");

  const { maxUsd, maxIsFromAlert } = await resolveMaxUsd(positionPubkey, owner, capToken);
  if (!(requestedAmountUsd > 0) || requestedAmountUsd > maxUsd) {
    throw new Error(maxIsFromAlert ? `Your alert maximum is $${maxUsd}. Enter that or less.` : `Enter an amount up to $${maxUsd}.`);
  }

  return { connection, position, asset, collateralToken, side, sideStr, owner, maxUsd, maxIsFromAlert };
}

export async function getSaveQuote(positionPubkey: string, requestedAmountUsd: number, capToken?: string | null): Promise<SaveQuote> {
  const { connection, position, asset, collateralToken, side, sideStr, owner, maxUsd, maxIsFromAlert } = await loadSaveTarget(positionPubkey, requestedAmountUsd, capToken);

  const sizeUsd = BigInt(position.sizeUsd.toString());
  const collateralUsd = BigInt(position.collateralUsd.toString());
  const entryPriceUsd = BigInt(position.price.toString());

  const decimals = TOKEN_DECIMALS[collateralToken];
  const tokenPriceUsd = await getTokenPriceUsd(collateralToken);
  const depositAmountToken = requestedAmountUsd / tokenPriceUsd;
  const rawAmount = Math.round(depositAmountToken * 10 ** decimals).toString();

  const res = await fetch("https://perps-api.jup.ag/v1/positions/increase", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-perps-api-version": "v2" },
    body: JSON.stringify({
      asset,
      inputToken: collateralToken,
      inputTokenAmount: rawAmount,
      side: sideStr,
      maxSlippageBps: "100",
      walletAddress: owner,
      sizeUsdDelta: "0",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(quoteError(res.status, await res.text(), collateralToken));
  const quote = await res.json();

  if (quote.quote.sizeUsdDelta !== "0") {
    throw new Error(`Jupiter's quote has sizeUsdDelta=${quote.quote.sizeUsdDelta}, expected 0 — refusing a transaction that resizes the position`);
  }
  if (quote.positionPubkey && quote.positionPubkey !== positionPubkey) {
    throw new Error(`Jupiter's quote targets a different position (${quote.positionPubkey}) — refusing`);
  }

  const { signerIndex } = await validateSaveTransaction(connection, quote.serializedTxBase64, {
    position: positionPubkey,
    owner,
    collateralMint: ASSET_TO_MINT[collateralToken],
    rawAmount: BigInt(rawAmount),
  });

  const sim = await simulateSaveTransaction(connection, quote.serializedTxBase64);
  if (!sim.ok) {
    console.error(`[save] simulation failed for ${positionPubkey}: ${sim.error}\n${sim.logs.join("\n")}`);
    throw new Error(`This deposit failed in simulation, so there is nothing to sign (${sim.error}).`);
  }

  // Quote amounts are micro-USD integer strings (same 1e6 scale confirmed throughout
  // docs/CHAIN.md), not plain decimals.
  const currentCollateralUsd = Number(collateralUsd) / 1e6;
  const newCollateralUsd = Number(quote.quote.positionCollateralUsd) / 1e6;
  const markPriceUsd = Number(quote.quote.averagePriceUsd) / 1e6;
  // The quote's own liquidationPriceUsd is not used: it differs from the simulated outcome by the
  // borrow fee the deposit collects (docs/CHAIN.md "A deposit settles the borrow fee"). Settling
  // that fee leaves the liquidation price where it was, so only the deposit moves it, by
  // entry / size per dollar.
  const currentLiquidationPriceUsd = await getLiquidationPriceUsd(owner, positionPubkey);
  const shift = (Number(quote.quote.collateralUsdDelta) / 1e6) * priceMovePerDollar(entryPriceUsd, sizeUsd);
  const newLiquidationPriceUsd = side === 1 ? currentLiquidationPriceUsd - shift : currentLiquidationPriceUsd + shift;

  const plainDescription = `Adds ${depositAmountToken.toFixed(4)} ${collateralToken} ($${requestedAmountUsd.toFixed(2)}) as collateral to your ${asset} ${sideStr}. Size unchanged.`;

  return {
    positionPubkey,
    owner,
    asset,
    side,
    collateralToken,
    currentCollateralUsd,
    currentLiquidationPriceUsd,
    newCollateralUsd,
    newLiquidationPriceUsd,
    depositAmountToken,
    depositAmountUsd: requestedAmountUsd,
    markPriceUsd,
    serializedTxBase64: quote.serializedTxBase64,
    signerIndex,
    plainDescription,
    rawAmount,
    maxUsd,
    maxIsFromAlert,
  };
}
