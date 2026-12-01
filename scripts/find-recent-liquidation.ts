// Scans recent Perps-program signatures for ones that decode a LiquidateFullPositionEvent,
// so we have real signatures to feed decode-liquidation.ts for phase 0b. Liquidations are a
// small fraction of total program traffic, and fetching transactions one at a time (even with
// concurrency) was too slow / got rate-limited. Instead this uses Helius's bulk Enhanced
// Transactions API (POST /v0/transactions, up to 100 signatures per call) to fetch whole
// batches in a single HTTP round trip. Throwaway helper, not part of the product.

import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshEventCoder } from "@coral-xyz/anchor";
import bs58 from "bs58";
import { loadIdl, decodeSelfCpiEvent } from "../src/chain/idl.js";

const PERPS_PROGRAM_ID_STR = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
const PERPS_PROGRAM_ID = new PublicKey(PERPS_PROGRAM_ID_STR);
const MAX_FOUND = 5;

function decodeInstructionsForEvents(
  instructions: any[],
  eventCoder: BorshEventCoder,
  signature: string,
  found: { signature: string; name: string }[]
) {
  for (const ix of instructions) {
    if (ix.programId === PERPS_PROGRAM_ID_STR && ix.data) {
      try {
        const raw = Buffer.from(bs58.decode(ix.data));
        const decoded = decodeSelfCpiEvent(eventCoder, raw);
        if (decoded?.name?.includes("Liquidate")) {
          console.log(`FOUND: ${decoded.name} in ${signature}`);
          found.push({ signature, name: decoded.name });
        }
      } catch {
        /* not decodable with this IDL; skip */
      }
    }
    if (ix.innerInstructions?.length) {
      decodeInstructionsForEvents(ix.innerInstructions, eventCoder, signature, found);
    }
  }
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw lastErr;
}

async function main() {
  const idl = loadIdl();
  const eventCoder = new BorshEventCoder(idl);

  const apiKey = process.env.HELIUS_API_KEY;
  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!apiKey || !rpcUrl) throw new Error("HELIUS_API_KEY / HELIUS_RPC_URL not set in .env");
  const connection = new Connection(rpcUrl, "confirmed");

  let before: string | undefined;
  const maxBatches = Number(process.argv[2] ?? 40);
  const found: { signature: string; name: string }[] = [];

  for (let batch = 0; batch < maxBatches && found.length < MAX_FOUND; batch++) {
    const sigInfos = await withRetry(() => connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 100, before }));
    if (sigInfos.length === 0) {
      console.log("No more signatures.");
      break;
    }
    before = sigInfos[sigInfos.length - 1].signature;

    const res = await withRetry(() =>
      fetch(`https://api.helius.xyz/v0/transactions?api-key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactions: sigInfos.map((s) => s.signature) }),
      })
    );
    if (!res.ok) {
      console.error(`Helius bulk fetch failed: ${res.status} ${await res.text()}`);
      continue;
    }
    const txs: any[] = await res.json();

    for (const tx of txs) {
      if (!tx?.instructions) continue;
      decodeInstructionsForEvents(tx.instructions, eventCoder, tx.signature, found);
    }

    console.log(`Batch ${batch + 1}: scanned ${txs.length} transactions, ${found.length} liquidation(s) found so far.`);
  }

  console.log(`\nDone. ${found.length} liquidation signature(s):`);
  for (const f of found) console.log(`  ${f.name}: ${f.signature}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
