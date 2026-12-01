// Phase 0b: decode one real LiquidateFullPositionEvent and reproduce its liquidation
// price from the formula in docs/PLAN.md, within $0.01. Usage:
//   pnpm decode-liquidation <tx-signature>

import "dotenv/config";
import { readFileSync, existsSync } from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshEventCoder } from "@coral-xyz/anchor";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
const IDL_PATH = "src/idl/perpetuals-onchain.json";

async function main() {
  const signature = process.argv[2];
  if (!signature) {
    console.error("Usage: pnpm decode-liquidation <tx-signature>");
    process.exit(1);
  }
  if (!existsSync(IDL_PATH)) throw new Error(`${IDL_PATH} missing — run \`pnpm fetch-idl\` first.`);

  const idl = JSON.parse(readFileSync(IDL_PATH, "utf8"));
  const eventCoder = new BorshEventCoder(idl);

  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) throw new Error("HELIUS_RPC_URL not set in .env");
  const connection = new Connection(rpcUrl, "confirmed");

  const tx = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx) throw new Error(`Transaction not found: ${signature}`);

  // cache raw tx on disk per PLAN.md ("cache raw transactions on disk")
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync("data/raw-tx", { recursive: true });
  writeFileSync(`data/raw-tx/${signature}.json`, JSON.stringify(tx, null, 2));

  const logs = tx.meta?.logMessages ?? [];
  const events: unknown[] = [];

  for (const log of logs) {
    const prefix = "Program data: ";
    if (!log.startsWith(prefix)) continue;
    const base64 = log.slice(prefix.length);
    try {
      const decoded = eventCoder.decode(base64);
      if (decoded) events.push(decoded);
    } catch {
      // not a CPI event log line we can decode with this IDL; skip
    }
  }

  const liquidation = events.find((e: any) => e.name?.includes("Liquidate"));
  console.log(`Found ${events.length} decodable event(s) in ${signature}.`);
  console.log(JSON.stringify(events, null, 2));

  if (!liquidation) {
    console.warn("No LiquidateFullPositionEvent decoded. Either the IDL is missing this event, the log format differs (check get-perpetuals-events.ts for inner-instruction decoding instead of Program data logs), or this tx isn't a liquidation.");
    return;
  }

  console.log("\n--- Liquidation event found ---");
  console.log(JSON.stringify(liquidation, null, 2));
  console.log("\nNext: reproduce liqPrice from this event's fields using the formula in docs/PLAN.md and compare within $0.01. Record the result in docs/CHAIN.md.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
