// Phase 0b: decode one real LiquidateFullPositionEvent and reproduce its liquidation
// price from the formula in docs/PLAN.md, within $0.01. Usage:
//   pnpm decode-liquidation <tx-signature>

import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshEventCoder } from "@coral-xyz/anchor";
import bs58 from "bs58";
import { loadIdl, decodeSelfCpiEvent } from "../src/chain/idl.js";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");

async function main() {
  const signature = process.argv[2];
  if (!signature) {
    console.error("Usage: pnpm decode-liquidation <tx-signature>");
    process.exit(1);
  }

  const idl = loadIdl();
  const eventCoder = new BorshEventCoder(idl);

  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) throw new Error("HELIUS_RPC_URL not set in .env");
  const connection = new Connection(rpcUrl, "confirmed");

  const tx = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 1,
  });
  if (!tx) throw new Error(`Transaction not found: ${signature}`);

  // cache raw tx on disk per PLAN.md ("cache raw transactions on disk")
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync("data/raw-tx", { recursive: true });
  writeFileSync(`data/raw-tx/${signature}.json`, JSON.stringify(tx, null, 2));

  const events: unknown[] = [];

  // 1) Plain "Program data: <base64>" log lines (self-logged events).
  for (const log of tx.meta?.logMessages ?? []) {
    const prefix = "Program data: ";
    if (!log.startsWith(prefix)) continue;
    try {
      const decoded = eventCoder.decode(log.slice(prefix.length));
      if (decoded) events.push(decoded);
    } catch {
      // not a CPI event log line we can decode with this IDL; skip
    }
  }

  // 2) Self-CPI events emitted via the event-authority PDA (Anchor's emit_cpi!): the event
  // shows up as an inner instruction whose program id is the Perps program itself. Its data is
  // a fixed 8-byte Anchor self-CPI tag, then the real event discriminator, then the borsh
  // payload — see decodeSelfCpiEvent in scripts/idl.ts for how that was confirmed. This is the
  // "decode inner instructions" path PLAN.md points at (get-perpetuals-events.ts).
  const innerInstructions = tx.meta?.innerInstructions ?? [];
  const accountKeys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses });
  for (const group of innerInstructions) {
    for (const ix of group.instructions) {
      const programId = accountKeys.get(ix.programIdIndex);
      if (!programId?.equals(PERPS_PROGRAM_ID)) continue;
      if (!("data" in ix)) continue;
      try {
        const raw = Buffer.from(bs58.decode((ix as any).data));
        const decoded = decodeSelfCpiEvent(eventCoder, raw);
        if (decoded) events.push(decoded);
      } catch {
        // not a decodable event-authority CPI; skip
      }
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
