// Phase 1: "Test recomputed liquidation prices against 20 events" (PLAN.md). Runs the
// confirmed formula (docs/CHAIN.md: sizeUsd/maxLeverage + positionFeeUsd + fundingFeeUsd)
// against every LiquidateFullPositionEvent the indexer has found so far. Grows automatically
// as scripts/indexer.ts accumulates more history.
import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { loadIdl } from "../src/chain/idl.js";
import { pool } from "../src/data/db.js";

async function main() {
  const idl = loadIdl();
  const accountsCoder = new BorshAccountsCoder(idl);
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const custodyCache = new Map<string, any>();

  const { rows } = await pool.query(
    `SELECT signature, entry_price_usd, trigger_price_usd, size_usd, original_collateral_usd,
            position_fee_usd, funding_fee_usd, side, custody_pubkey
     FROM position_events WHERE event_type = 'LiquidateFullPositionEvent'
     ORDER BY block_time`
  );

  console.log(`Testing formula against ${rows.length} indexed liquidation(s).\n`);
  const errors: number[] = [];
  const relErrors: number[] = [];

  for (const r of rows) {
    const sizeUsd = BigInt(r.size_usd);
    const entry = BigInt(r.entry_price_usd);
    const trigger = BigInt(r.trigger_price_usd);
    const collateral = BigInt(r.original_collateral_usd);
    const positionFee = BigInt(r.position_fee_usd);
    const fundingFee = BigInt(r.funding_fee_usd);

    const custodyKey = r.custody_pubkey;
    if (!custodyCache.has(custodyKey)) {
      const info = await connection.getAccountInfo(new PublicKey(custodyKey));
      if (!info) continue;
      custodyCache.set(custodyKey, accountsCoder.decode("Custody", info.data));
    }
    const custody = custodyCache.get(custodyKey);
    const maxLeverage = BigInt(custody.pricing.maxLeverage.toString()) / 10000n;

    const maxLossUsd = sizeUsd / maxLeverage + positionFee + fundingFee;
    const diff = collateral > maxLossUsd ? collateral - maxLossUsd : maxLossUsd - collateral;
    const offset = (diff * entry) / sizeUsd;
    const predicted = r.side === 1 ? entry - offset : entry + offset;
    const err = predicted > trigger ? predicted - trigger : trigger - predicted;
    const errUsd = Number(err) / 1e6;
    errors.push(errUsd);
    relErrors.push(Number(err) / Number(trigger));

    console.log(`${r.signature.slice(0, 12)}  lev=${maxLeverage}x  predicted=${(Number(predicted) / 1e6).toFixed(4)}  actual=${(Number(trigger) / 1e6).toFixed(4)}  err=$${errUsd.toFixed(6)}  rel=${(100 * (Number(err) / Number(trigger))).toFixed(5)}%`);
  }

  if (errors.length > 0) {
    const within1c = errors.filter((e) => e <= 0.01).length;
    const within10c = errors.filter((e) => e <= 0.1).length;
    console.log(`\n${within1c}/${errors.length} within $0.01, ${within10c}/${errors.length} within $0.10. Mean abs error: $${(errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(4)}`);

    relErrors.sort((a, b) => a - b);
    const pct = (p: number) => relErrors[Math.min(relErrors.length - 1, Math.floor(p * relErrors.length))];
    console.log(`Relative error — median: ${(pct(0.5) * 100).toFixed(5)}%, p90: ${(pct(0.9) * 100).toFixed(5)}%, max: ${(relErrors[relErrors.length - 1] * 100).toFixed(5)}%`);
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
