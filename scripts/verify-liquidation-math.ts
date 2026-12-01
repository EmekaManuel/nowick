// Phase 0b verification: forward-compute the liquidation price for real decoded
// LiquidateFullPositionEvents using several candidate formulas, compare against each event's
// own `price` field, and report which variant comes closest — across multiple signatures, so a
// single example can't masquerade as confirmation. Usage:
//   pnpm tsx scripts/verify-liquidation-math.ts <sig1> [sig2] [sig3] ...
import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder, BorshEventCoder } from "@coral-xyz/anchor";
import bs58 from "bs58";
import { loadIdl, decodeSelfCpiEvent } from "../src/chain/idl.js";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");

async function decodeLiquidation(connection: Connection, eventCoder: BorshEventCoder, signature: string) {
  const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 1 });
  if (!tx) throw new Error(`tx not found: ${signature}`);
  const accountKeys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses });
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      const programId = accountKeys.get(ix.programIdIndex);
      if (!programId?.equals(PERPS_PROGRAM_ID)) continue;
      const raw = Buffer.from(bs58.decode((ix as any).data));
      const decoded = decodeSelfCpiEvent(eventCoder, raw);
      if (decoded?.name === "LiquidateFullPositionEvent") return decoded.data;
    }
  }
  return null;
}

async function main() {
  const signatures = process.argv.slice(2);
  if (signatures.length === 0) throw new Error("Usage: tsx scripts/verify-liquidation-math.ts <sig> [sig...]");

  const idl = loadIdl();
  const eventCoder = new BorshEventCoder(idl);
  const accountsCoder = new BorshAccountsCoder(idl);
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const custodyCache = new Map<string, any>();

  for (const signature of signatures) {
    const liq = await decodeLiquidation(connection, eventCoder, signature);
    if (!liq) {
      console.log(`${signature}: no LiquidateFullPositionEvent found`);
      continue;
    }

    const bn = (v: any) => BigInt(v.toString());
    const sizeUsd = bn(liq.positionSizeUsd);
    const entry = bn(liq.positionPrice);
    const trigger = bn(liq.price);
    const collateral = bn(liq.originalPositionCollateralUsd);
    const positionFeeUsd = bn(liq.positionFeeUsd);
    const fundingFeeUsd = bn(liq.fundingFeeUsd);
    const liquidationFeeUsd = bn(liq.liquidationFeeUsd);
    const priceImpactFeeUsd = bn(liq.priceImpactFeeUsd);
    const side = liq.positionSide; // 1 observed so far (long)

    const custodyKey = liq.positionCustody.toString();
    if (!custodyCache.has(custodyKey)) {
      const info = await connection.getAccountInfo(new PublicKey(custodyKey));
      custodyCache.set(custodyKey, accountsCoder.decode("Custody", info!.data));
    }
    const custody = custodyCache.get(custodyKey);
    const maxLeverage = bn(custody.pricing.maxLeverage) / 10000n;

    function predict(label: string, maxLossUsd: bigint) {
      const diff = collateral > maxLossUsd ? collateral - maxLossUsd : maxLossUsd - collateral;
      const offset = (diff * entry) / sizeUsd;
      const predicted = side === 1 ? entry - offset : entry + offset;
      const err = predicted > trigger ? predicted - trigger : trigger - predicted;
      console.log(`  ${label.padEnd(45)} maxLoss=${(Number(maxLossUsd) / 1e6).toFixed(6)} predicted=${(Number(predicted) / 1e6).toFixed(6)} err=$${(Number(err) / 1e6).toFixed(6)}`);
    }

    console.log(`${signature} (lev=${maxLeverage}x, entry=${Number(entry) / 1e6}, trigger=${Number(trigger) / 1e6}):`);
    predict("size/lev + posFee + funding", sizeUsd / maxLeverage + positionFeeUsd + fundingFeeUsd);
    predict("size/lev + posFee + funding + liqFee", sizeUsd / maxLeverage + positionFeeUsd + fundingFeeUsd + liquidationFeeUsd);
    predict("size/lev + posFee + impact + funding", sizeUsd / maxLeverage + positionFeeUsd + priceImpactFeeUsd + fundingFeeUsd);
    predict("size/lev + funding only", sizeUsd / maxLeverage + fundingFeeUsd);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
