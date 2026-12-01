// Phase 1 indexer: walks backward through Perps-program history via Helius's bulk Enhanced
// Transactions API (proven fast in phase 0b — one HTTP call per 100 signatures, not one RPC
// call per transaction), decoding self-CPI position-lifecycle events into Postgres. Resumable:
// the cursor is persisted in indexer_state, so stopping and restarting continues where it left
// off rather than rescanning from the tip. Target: last 30 days (PLAN.md phase 1), reached over
// however many runs that takes given real mainnet volume — see docs/CHAIN.md if adding a note
// on throughput.

import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshEventCoder } from "@coral-xyz/anchor";
import bs58 from "bs58";
import { loadIdl, decodeSelfCpiEvent, jsonSafe } from "../src/chain/idl.js";
import { pool } from "../src/data/db.js";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
const PERPS_PROGRAM_ID_STR = PERPS_PROGRAM_ID.toBase58();
const TARGET_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
const RELEVANT_EVENTS = new Set([
  "IncreasePositionEvent",
  "InstantIncreasePositionEvent",
  "DecreasePositionEvent",
  "InstantDecreasePositionEvent",
  "LiquidateFullPositionEvent",
]);

async function withRetry<T>(fn: () => Promise<T>, attempts = 8): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, Math.min(500 * 2 ** i, 30_000)));
    }
  }
  throw lastErr;
}

function num(v: any): string | null {
  return v === undefined || v === null ? null : v.toString();
}

async function getCursor(): Promise<string | undefined> {
  const res = await pool.query("SELECT value FROM indexer_state WHERE key = 'before_signature'");
  return res.rows[0]?.value ?? undefined;
}

async function setCursor(value: string) {
  await pool.query(
    `INSERT INTO indexer_state (key, value, updated_at) VALUES ('before_signature', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
    [value]
  );
}

async function main() {
  const idl = loadIdl();
  const eventCoder = new BorshEventCoder(idl);
  const apiKey = process.env.HELIUS_API_KEY!;
  const rpcUrl = process.env.HELIUS_RPC_URL!;
  const connection = new Connection(rpcUrl, "confirmed");

  let before = await getCursor();
  console.log(before ? `Resuming from cursor ${before}` : "No cursor found, starting from the tip");

  const cutoff = Date.now() - TARGET_LOOKBACK_MS;
  let totalLiquidations = 0;
  let batch = 0;

  while (true) {
    batch++;
    let sigInfos: Awaited<ReturnType<typeof connection.getSignaturesForAddress>>;
    let txs: any[];
    try {
      sigInfos = await withRetry(() => connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 100, before }));
      if (sigInfos.length === 0) {
        console.log("Reached the beginning of program history.");
        break;
      }

      const res = await withRetry(() =>
        fetch(`https://api.helius.xyz/v0/transactions?api-key=${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transactions: sigInfos.map((s) => s.signature) }),
        })
      );
      if (!res.ok) throw new Error(`Helius bulk fetch failed: ${res.status}`);
      txs = await res.json();
    } catch (err) {
      // Cursor isn't advanced yet, so this same batch is simply retried next iteration —
      // a transient network blip shouldn't kill a process meant to run for hours.
      console.error(`Batch ${batch} failed, will retry: ${err instanceof Error ? err.message : err}`);
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }

    // Only now that the batch is fully fetched do we commit to having scanned past it.
    before = sigInfos[sigInfos.length - 1].signature;
    await setCursor(before);

    const oldestBlockTime = sigInfos[sigInfos.length - 1].blockTime;
    if (oldestBlockTime && oldestBlockTime * 1000 < cutoff) {
      console.log("Reached the 30-day lookback target.");
    }

    let batchEvents = 0;
    for (const tx of txs) {
      if (!tx?.instructions) continue;
      const blockTime = tx.timestamp ? new Date(tx.timestamp * 1000) : null;
      const found: { name: string; data: any }[] = [];

      const walk = (instructions: any[]) => {
        for (const ix of instructions ?? []) {
          if (ix.programId === PERPS_PROGRAM_ID_STR && ix.data) {
            try {
              const raw = Buffer.from(bs58.decode(ix.data));
              const decoded = decodeSelfCpiEvent(eventCoder, raw);
              if (decoded && RELEVANT_EVENTS.has(decoded.name)) found.push(decoded);
            } catch {
              /* not decodable; skip */
            }
          }
          if (ix.innerInstructions?.length) walk(ix.innerInstructions);
        }
      };
      walk(tx.instructions);

      for (const { name, data: d } of found) {
        batchEvents++;
        if (name === "LiquidateFullPositionEvent") totalLiquidations++;

        const entryPrice = num(d.positionPrice);
        const triggerPrice = num(d.price);
        const originalCollateral = num(d.originalPositionCollateralUsd);
        const positionFee = num(d.positionFeeUsd);
        const fundingFee = num(d.fundingFeeUsd);
        const liquidationFee = num(d.liquidationFeeUsd);

        let priceMovePct: string | null = null;
        let feeShare: string | null = null;
        if (entryPrice && triggerPrice) {
          priceMovePct = (((Number(entryPrice) - Number(triggerPrice)) / Number(entryPrice)) * 100).toString();
        }
        if (originalCollateral && Number(originalCollateral) > 0) {
          const fees = Number(positionFee ?? 0) + Number(fundingFee ?? 0) + Number(liquidationFee ?? 0);
          feeShare = (fees / Number(originalCollateral)).toString();
        }

        await pool.query(
          `INSERT INTO position_events
             (signature, slot, block_time, event_type, position_pubkey, owner_pubkey, custody_pubkey, side,
              entry_price_usd, trigger_price_usd, size_usd, original_collateral_usd, position_fee_usd,
              funding_fee_usd, price_impact_fee_usd, liquidation_fee_usd, pnl_delta_usd, has_profit,
              price_move_pct, fee_share_of_collateral, raw_event)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
           ON CONFLICT (signature, event_type, position_pubkey) DO NOTHING`,
          [
            tx.signature,
            tx.slot,
            blockTime,
            name,
            d.positionKey?.toString() ?? null,
            d.owner?.toString() ?? null,
            d.positionCustody?.toString() ?? null,
            d.positionSide ?? null,
            entryPrice,
            triggerPrice,
            num(d.positionSizeUsd ?? d.sizeUsdDelta),
            originalCollateral,
            positionFee,
            fundingFee,
            num(d.priceImpactFeeUsd),
            liquidationFee,
            num(d.pnlDelta),
            d.hasProfit ?? null,
            priceMovePct,
            feeShare,
            JSON.stringify(jsonSafe(d)),
          ]
        );
      }
    }

    console.log(
      `[batch ${batch}] scanned ${txs.length} tx, ${batchEvents} position-events (total liquidations so far: ${totalLiquidations}), oldest reached: ${
        oldestBlockTime ? new Date(oldestBlockTime * 1000).toISOString() : "unknown"
      }`
    );

    if (oldestBlockTime && oldestBlockTime * 1000 < cutoff) break;
  }

  console.log(`Done. Total liquidations indexed this run: ${totalLiquidations}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
