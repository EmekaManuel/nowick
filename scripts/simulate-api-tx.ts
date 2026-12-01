// Simulates (never signs or sends) a serializedTxBase64 returned by perps-api.jup.ag against
// real mainnet state, with sigVerify disabled — zero cost, nothing broadcasts. Confirms the
// deposit-mechanism transaction would actually succeed. Throwaway diagnostic.
import "dotenv/config";
import { Connection, VersionedTransaction } from "@solana/web3.js";

async function main() {
  const base64 = process.argv[2];
  if (!base64) throw new Error("Usage: tsx scripts/simulate-api-tx.ts <serializedTxBase64>");

  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const tx = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));

  const result = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
  console.log("err:", JSON.stringify(result.value.err));
  console.log("unitsConsumed:", result.value.unitsConsumed);
  console.log("logs:");
  for (const log of result.value.logs ?? []) console.log(" ", log);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
