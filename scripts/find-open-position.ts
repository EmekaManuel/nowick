// Finds a recently-opened position and checks via Jupiter's public read-only
// GET /positions endpoint whether it's still open, so we have a real target to test
// the increase/deposit quote endpoint against. Throwaway helper, not part of the product.
import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshEventCoder } from "@coral-xyz/anchor";
import bs58 from "bs58";
import { loadIdl, decodeSelfCpiEvent } from "../src/chain/idl.js";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");

async function main() {
  const idl = loadIdl();
  const eventCoder = new BorshEventCoder(idl);
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const apiKey = process.env.HELIUS_API_KEY!;

  let before: string | undefined;
  for (let batch = 0; batch < 10; batch++) {
    const sigInfos = await connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 100, before });
    before = sigInfos[sigInfos.length - 1].signature;

    const res = await fetch(`https://api.helius.xyz/v0/transactions?api-key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactions: sigInfos.map((s) => s.signature) }),
    });
    const txs: any[] = await res.json();

    for (const tx of txs) {
      for (const ix of tx.instructions ?? []) {
        for (const inner of ix.innerInstructions ?? []) {
          if (inner.programId !== PERPS_PROGRAM_ID.toBase58() || !inner.data) continue;
          try {
            const raw = Buffer.from(bs58.decode(inner.data));
            const decoded = decodeSelfCpiEvent(eventCoder, raw);
            if (decoded?.name === "IncreasePositionEvent" || decoded?.name === "InstantIncreasePositionEvent") {
              const owner = decoded.data.owner.toString();
              const positionKey = decoded.data.positionKey.toString();
              const check = await fetch(`https://perps-api.jup.ag/v1/positions?walletAddress=${owner}&includeClosedPositions=false`, {
                headers: { "x-perps-api-version": "v2" },
              });
              const positions = await check.json();
              if (positions?.count > 0) {
                console.log(`OPEN POSITION FOUND: owner=${owner} positionKey=${positionKey} sig=${tx.signature}`);
                console.log(JSON.stringify(positions, null, 2));
                return;
              }
            }
          } catch {
            /* skip */
          }
        }
      }
    }
    console.log(`Batch ${batch + 1}: no open position found yet among scanned increases, continuing...`);
  }
  console.log("No open position found in scanned range.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
