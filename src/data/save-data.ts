// Server-side data access for Save (PLAN.md phase 5). Builds and validates a real deposit
// transaction for a real position; never signs or broadcasts anything itself.
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { loadIdl } from "../chain/idl.js";
import { CUSTODY_TO_ASSET, CUSTODY_TO_TOKEN, ASSET_TO_MINT } from "../chain/custodies.js";
import { TOKEN_DECIMALS, RATE_POWER, BPS_POWER } from "../chain/constants.js";
import { validateSaveTransactionShape, simulateSaveTransaction } from "../chain/validate-save-tx.js";
import { projectedBorrowFeeUsd, baseCloseFeeUsd, maxLossUsd, liquidationPrice } from "../engine/liquidation-math.js";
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

export async function getSaveQuote(positionPubkey: string, requestedAmountUsd: number): Promise<SaveQuote> {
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

  const custodyInfo = await connection.getAccountInfo(new PublicKey(custodyPubkey));
  if (!custodyInfo) throw new Error("Custody account not found");
  const custody = accountsCoder.decode("Custody", custodyInfo.data);
  const maxLeverage = BigInt(custody.pricing.maxLeverage.toString()) / BPS_POWER;
  const decreasePositionBps = BigInt(custody.decreasePositionBps.toString());

  const sizeUsd = BigInt(position.sizeUsd.toString());
  const collateralUsd = BigInt(position.collateralUsd.toString());
  const entryPriceUsd = BigInt(position.price.toString());
  const currentBorrowFee = projectedBorrowFeeUsd(
    BigInt(custody.fundingRateState.cumulativeInterestRate.toString()),
    BigInt(position.cumulativeInterestSnapshot.toString()),
    sizeUsd,
    { ratePower: RATE_POWER, bpsPower: BPS_POWER }
  );
  // Projected: the exact close fee (incl. price impact) isn't knowable until execution, same
  // caveat as the Replay chart's pre-liquidation path (docs/CHAIN.md).
  const projectedCloseFee = baseCloseFeeUsd(sizeUsd, decreasePositionBps, { ratePower: RATE_POWER, bpsPower: BPS_POWER });
  const currentMaxLoss = maxLossUsd(sizeUsd, maxLeverage, projectedCloseFee, currentBorrowFee);
  const currentLiquidationPriceUsd = Number(liquidationPrice(entryPriceUsd, currentMaxLoss, collateralUsd, sizeUsd, side)) / 1e6;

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
  if (!res.ok) throw new Error(`Jupiter increase quote failed: ${res.status} ${await res.text()}`);
  const quote = await res.json();

  if (quote.quote.sizeUsdDelta !== "0") {
    throw new Error(`Jupiter's quote has sizeUsdDelta=${quote.quote.sizeUsdDelta}, expected 0 — refusing a transaction that resizes the position`);
  }
  if (quote.positionPubkey && quote.positionPubkey !== positionPubkey) {
    throw new Error(`Jupiter's quote targets a different position (${quote.positionPubkey}) — refusing`);
  }

  const { signerIndex } = validateSaveTransactionShape(quote.serializedTxBase64, positionPubkey, owner);

  const sim = await simulateSaveTransaction(connection, quote.serializedTxBase64);
  if (!sim.ok) throw new Error(`Simulation failed: ${sim.error}\n${sim.logs.join("\n")}`);

  // Quote amounts are micro-USD integer strings (same 1e6 scale confirmed throughout
  // docs/CHAIN.md), not plain decimals.
  const currentCollateralUsd = Number(collateralUsd) / 1e6;
  const newLiquidationPriceUsd = Number(quote.quote.liquidationPriceUsd) / 1e6;
  const newCollateralUsd = Number(quote.quote.positionCollateralUsd) / 1e6;
  const markPriceUsd = Number(quote.quote.averagePriceUsd) / 1e6;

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
  };
}
