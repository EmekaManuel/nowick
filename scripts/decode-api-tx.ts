// Decodes a serializedTxBase64 returned by Jupiter's perps-api.jup.ag, to see which
// instruction(s) it actually uses and who is required to sign. Throwaway diagnostic.
import "dotenv/config";
import { VersionedTransaction } from "@solana/web3.js";
import { BorshInstructionCoder } from "@coral-xyz/anchor";
import { loadIdl } from "../src/chain/idl.js";

const PERPS_PROGRAM_ID = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";

async function main() {
  const base64 = process.argv[2];
  if (!base64) throw new Error("Usage: tsx scripts/decode-api-tx.ts <serializedTxBase64>");

  const idl = loadIdl();
  const ixCoder = new BorshInstructionCoder(idl);

  const tx = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
  const msg = tx.message;
  const accountKeys = msg.staticAccountKeys;

  console.log("numRequiredSignatures:", msg.header.numRequiredSignatures);
  console.log("Signers (by account index):");
  for (let i = 0; i < msg.header.numRequiredSignatures; i++) {
    console.log(`  [${i}] ${accountKeys[i].toBase58()}`);
  }
  console.log();

  for (const [i, ix] of msg.compiledInstructions.entries()) {
    const programId = accountKeys[ix.programIdIndex];
    console.log(`--- Instruction ${i}: program ${programId.toBase58()} ---`);
    if (programId.toBase58() === PERPS_PROGRAM_ID) {
      try {
        const decoded = ixCoder.decode(Buffer.from(ix.data));
        console.log("  decoded name:", decoded?.name);
        console.log("  decoded args:", JSON.stringify(decoded?.data, null, 2));
      } catch (err) {
        console.log("  could not decode:", err);
      }
      console.log("  accounts:", ix.accountKeyIndexes.map((idx) => accountKeys[idx]?.toBase58()));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
