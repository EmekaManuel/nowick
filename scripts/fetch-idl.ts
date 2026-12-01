import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { Program } from "@coral-xyz/anchor";
import { writeFileSync } from "node:fs";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");

async function main() {
  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) {
    throw new Error("HELIUS_RPC_URL not set — copy .env.example to .env and fill in HELIUS_API_KEY");
  }

  const connection = new Connection(rpcUrl, "confirmed");
  const idl = await Program.fetchIdl(PERPS_PROGRAM_ID, { connection } as any);

  if (!idl) {
    console.error("No on-chain IDL found at that address (not published, or address wrong).");
    process.exit(1);
  }

  writeFileSync("src/idl/perpetuals-onchain.json", JSON.stringify(idl, null, 2));
  console.log(`Fetched on-chain IDL: ${idl.instructions?.length ?? 0} instructions, ${idl.accounts?.length ?? 0} accounts, ${idl.events?.length ?? 0} events.`);
  console.log("Written to src/idl/perpetuals-onchain.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
