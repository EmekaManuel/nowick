// Phase 0c: decode the user's real collateral-deposit transaction. This decides
// whether Save exists as built-in-house, or falls back to a jup.ag deep link
// (see PLAN.md "cut order" #5). Usage:
//   pnpm decode-deposit <tx-signature>
//
// Dumps every instruction belonging to the Perps program: name, decoded args,
// and the account list in order, so we can see whether a keeper fills it in a
// second transaction and whether any Jupiter co-signer is required.

import "dotenv/config";
import { readFileSync, existsSync } from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshInstructionCoder } from "@coral-xyz/anchor";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
const IDL_PATH = "src/idl/perpetuals-onchain.json";

async function main() {
  const signature = process.argv[2];
  if (!signature) {
    console.error("Usage: pnpm decode-deposit <tx-signature>");
    process.exit(1);
  }
  if (!existsSync(IDL_PATH)) throw new Error(`${IDL_PATH} missing — run \`pnpm fetch-idl\` first.`);

  const idl = JSON.parse(readFileSync(IDL_PATH, "utf8"));
  const ixCoder = new BorshInstructionCoder(idl);

  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) throw new Error("HELIUS_RPC_URL not set in .env");
  const connection = new Connection(rpcUrl, "confirmed");

  const tx = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx) throw new Error(`Transaction not found: ${signature}`);

  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync("data/raw-tx", { recursive: true });
  writeFileSync(`data/raw-tx/${signature}.json`, JSON.stringify(tx, null, 2));

  const accountKeys = tx.transaction.message.getAccountKeys({
    accountKeysFromLookups: tx.meta?.loadedAddresses,
  });

  console.log(`Fee payer / signer: ${accountKeys.get(0)?.toBase58()}`);
  console.log(`Slot: ${tx.slot}, blockTime: ${tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : "unknown"}`);
  console.log("");

  const compiledIxs = tx.transaction.message.compiledInstructions;
  compiledIxs.forEach((ix, i) => {
    const programId = accountKeys.get(ix.programIdIndex);
    if (!programId?.equals(PERPS_PROGRAM_ID)) return;

    const accounts = ix.accountKeyIndexes.map((idx) => accountKeys.get(idx)?.toBase58());
    let decoded: ReturnType<typeof ixCoder.decode> = null;
    try {
      decoded = ixCoder.decode(Buffer.from(ix.data));
    } catch (err) {
      console.log(`[ix ${i}] Perps program — could not decode with current IDL:`, err);
    }

    console.log(`--- Instruction ${i}: ${decoded?.name ?? "UNKNOWN"} ---`);
    console.log("args:", JSON.stringify(decoded?.data ?? null, null, 2));
    console.log("accounts (in order):", JSON.stringify(accounts, null, 2));
    console.log("");
  });

  console.log(`Signers on this tx: ${accountKeys.staticAccountKeys.filter((_, i) => tx.transaction.message.isAccountSigner(i)).map((k) => k.toBase58())}`);
  console.log("\nCheck: does this instruction alone move collateral, or is there a second tx (keeper fill) needed? Record findings in docs/CHAIN.md.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
