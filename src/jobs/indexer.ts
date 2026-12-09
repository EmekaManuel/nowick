// Indexer core shared by the long-running backward scan (scripts/indexer.ts) and the forward
// tail used by the hosted worker. Decodes Anchor self-CPI position events out of Helius's bulk
// Enhanced Transactions API and upserts them into Postgres.
import { Connection, PublicKey } from "@solana/web3.js";
import { rpc } from "../chain/rpc.js";
import { BorshEventCoder } from "@coral-xyz/anchor";
import bs58 from "bs58";
import { loadIdl, decodeSelfCpiEvent, jsonSafe } from "../chain/idl.js";
import { pool } from "../data/db.js";
import { num, noRetry, withRetry, STORE_RAW, ONLY_LIQUIDATIONS } from "./util.js";

export const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
const PERPS_PROGRAM_ID_STR = PERPS_PROGRAM_ID.toBase58();
const RELEVANT_EVENTS = new Set(["IncreasePositionEvent", "InstantIncreasePositionEvent", "DecreasePositionEvent", "InstantDecreasePositionEvent", "LiquidateFullPositionEvent"]);

let cached: { eventCoder: BorshEventCoder; connection: Connection } | null = null;
function deps() {
  if (!cached) {
    cached = { eventCoder: new BorshEventCoder(loadIdl()), connection: rpc() };
  }
  return cached;
}

export async function getState(key: string): Promise<string | undefined> {
  const res = await pool.query("SELECT value FROM indexer_state WHERE key = $1", [key]);
  return res.rows[0]?.value ?? undefined;
}

export async function setState(key: string, value: string | null) {
  if (value === null) {
    await pool.query("DELETE FROM indexer_state WHERE key = $1", [key]);
    return;
  }
  await pool.query(
    `INSERT INTO indexer_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`,
    [key, value]
  );
}

export interface ParsedTx {
  signature: string;
  slot: number;
  timestamp: number;
  /** Top-level and inner instructions in execution order; empty if the transaction failed. */
  instructions: { programId: string; data: string }[];
}

/** One Helius Parsed Events call for up to 100 signatures: 10 credits, against 100 for the Enhanced
 * Transactions API it replaced (the two gave identical position events on 100 transactions).
 * Transactions Helius could not parse are left out of the result. */
export async function fetchParsedTxs(signatures: string[]): Promise<ParsedTx[]> {
  const res = await withRetry(() =>
    fetch(`https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=${process.env.HELIUS_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactions: signatures }),
      signal: AbortSignal.timeout(30_000),
    }).then(async (r) => {
      if (r.status === 429) {
        const body = await r.text().catch(() => "");
        if (/max usage/i.test(body)) throw noRetry("Helius parse failed: plan credits used up (429 max usage reached)");
      }
      if (!r.ok) throw new Error(`Helius parse failed: ${r.status}`);
      return r;
    })
  );
  const results: any[] = await res.json();
  const parsed = results.filter((r) => r.parserStatus === "OK" && r.parsed);
  if (parsed.length < signatures.length) console.warn(`[helius] ${signatures.length - parsed.length} of ${signatures.length} transactions not parsed`);
  return parsed.map((r) => ({
    signature: r.signature,
    slot: r.parsed.slot,
    timestamp: r.parsed.blockTime,
    instructions: r.parsed.transactionStatus === "OK" ? r.parsed.instructions.map((ix: any) => ({ programId: ix.programId, data: ix.rawData })) : [],
  }));
}

export interface InsertResult {
  events: number;
  liquidations: number;
}

/** The position events in one Helius-parsed transaction, in instruction order. */
export function decodeEventsFromTx(tx: any): { name: string; data: any }[] {
  const { eventCoder } = deps();
  const found: { name: string; data: any }[] = [];
  for (const ix of tx?.instructions ?? []) {
    if (ix.programId !== PERPS_PROGRAM_ID_STR || !ix.data) continue;
    try {
      const decoded = decodeSelfCpiEvent(eventCoder, Buffer.from(bs58.decode(ix.data)));
      if (decoded && RELEVANT_EVENTS.has(decoded.name)) found.push(decoded);
    } catch {
      /* not decodable with this IDL; skip */
    }
  }
  return found;
}

export async function insertEventsFromTxs(txs: any[]): Promise<InsertResult> {
  const result: InsertResult = { events: 0, liquidations: 0 };

  for (const tx of txs) {
    if (!tx?.instructions) continue;
    const blockTime = tx.timestamp ? new Date(tx.timestamp * 1000) : null;
    const found = decodeEventsFromTx(tx);

    for (const { name, data: d } of found) {
      if (ONLY_LIQUIDATIONS && name !== "LiquidateFullPositionEvent") continue;
      result.events++;
      if (name === "LiquidateFullPositionEvent") result.liquidations++;

      const entryPrice = num(d.positionPrice);
      const triggerPrice = num(d.price);
      const originalCollateral = num(d.originalPositionCollateralUsd);
      const positionFee = num(d.positionFeeUsd);
      const fundingFee = num(d.fundingFeeUsd);
      const liquidationFee = num(d.liquidationFeeUsd);

      let priceMovePct: string | null = null;
      let feeShare: string | null = null;
      if (entryPrice && triggerPrice) priceMovePct = (((Number(entryPrice) - Number(triggerPrice)) / Number(entryPrice)) * 100).toString();
      if (originalCollateral && Number(originalCollateral) > 0) {
        feeShare = ((Number(positionFee ?? 0) + Number(fundingFee ?? 0) + Number(liquidationFee ?? 0)) / Number(originalCollateral)).toString();
      }

      // Open of the current trade cycle — only present on Decrease/Liquidate events.
      const openSeconds = d.positionOpenTime ? Number(d.positionOpenTime.toString()) : null;
      const positionOpenTime = openSeconds && openSeconds > 1_500_000_000 ? new Date(openSeconds * 1000) : null;

      await pool.query(
        `INSERT INTO position_events
           (signature, slot, block_time, event_type, position_pubkey, owner_pubkey, custody_pubkey, side,
            entry_price_usd, trigger_price_usd, size_usd, original_collateral_usd, position_fee_usd,
            funding_fee_usd, price_impact_fee_usd, liquidation_fee_usd, pnl_delta_usd, has_profit,
            price_move_pct, fee_share_of_collateral, position_open_time, raw_event)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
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
          positionOpenTime,
          STORE_RAW ? JSON.stringify(jsonSafe(d)) : null,
        ]
      );
    }
  }
  return result;
}

const FWD_NEWEST = "fwd_newest"; // newest signature that is fully covered, contiguously back to the old data
const FWD_PENDING = "fwd_pending_newest"; // tip of an in-progress catch-up, promoted to FWD_NEWEST when it completes
const FWD_RESUME = "fwd_resume_before"; // where the in-progress catch-up should continue from
const FWD_HEAD = "fwd_head"; // newest signature covered contiguously down to the in-progress catch-up's tip
const HEAD_MAX_PAGES = 10; // 1,000 signatures: about 15 minutes of Perps activity at 66 a minute (7 Dec)

/**
 * Newest-first pass, run before the catch-up: indexes from the chain tip down to the newest signature
 * already covered, so fresh liquidations are stored within one run even while an older gap is being
 * filled. If the gap at the head is wider than one pass, the newest pages are still stored and the
 * catch-up covers the rest after it is promoted (re-reading those pages, which inserts nothing twice).
 */
async function indexHead(out: ForwardResult, deadline: number): Promise<void> {
  const { connection } = deps();
  const newest = await getState(FWD_NEWEST);
  const pending = await getState(FWD_PENDING);
  const until = (await getState(FWD_HEAD)) ?? pending ?? newest;
  if (!until) return;

  let before: string | undefined;
  let top: string | undefined;
  for (let page = 0; page < HEAD_MAX_PAGES && Date.now() < deadline; page++) {
    const sigs = await withRetry(() => connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 100, before, until }));
    if (sigs.length > 0) {
      top ??= sigs[0].signature;
      const succeeded = sigs.filter((s) => !s.err).map((s) => s.signature);
      const r = await insertEventsFromTxs(succeeded.length ? await fetchParsedTxs(succeeded) : []);
      out.batches++;
      out.events += r.events;
      out.liquidations += r.liquidations;
      before = sigs[sigs.length - 1].signature;
    }
    if (sigs.length < 100) {
      // Reached `until`: everything from the tip down to it is stored.
      if (!top) return;
      if (pending) await setState(FWD_HEAD, top);
      else await setState(FWD_NEWEST, top);
      return;
    }
  }
}

export interface ForwardResult {
  batches: number;
  events: number;
  liquidations: number;
  caughtUp: boolean;
}

/**
 * Index everything newer than what's already covered. Pages from the tip down toward the last
 * covered signature (`until`), so progress is only promoted once the whole stretch is contiguous —
 * a time-limited run that gets cut off resumes exactly where it stopped instead of leaving a hole.
 */
export async function indexForwardOnce(budgetMs: number): Promise<ForwardResult> {
  const { connection } = deps();
  const out: ForwardResult = { batches: 0, events: 0, liquidations: 0, caughtUp: false };

  let newest = await getState(FWD_NEWEST);
  if (!newest) {
    const r = await pool.query(`SELECT signature FROM position_events ORDER BY block_time DESC LIMIT 1`);
    newest = r.rows[0]?.signature;
    if (!newest) {
      const tip = await withRetry(() => connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 1 }));
      newest = tip[0]?.signature;
    }
    if (!newest) return { ...out, caughtUp: true };
    await setState(FWD_NEWEST, newest);
  }

  const deadline = Date.now() + budgetMs;
  await indexHead(out, Date.now() + budgetMs / 2);

  newest = (await getState(FWD_NEWEST)) ?? newest;
  let pendingNewest = await getState(FWD_PENDING);
  let before = await getState(FWD_RESUME);

  while (Date.now() < deadline) {
    const sigs = await withRetry(() => connection.getSignaturesForAddress(PERPS_PROGRAM_ID, { limit: 100, before, until: newest }));
    if (sigs.length === 0) {
      // The catch-up is complete. If the head pass already covered everything above it, the
      // covered stretch now runs all the way up to where the head pass reached.
      const top = (await getState(FWD_HEAD)) ?? pendingNewest;
      if (top) await setState(FWD_NEWEST, top);
      await setState(FWD_HEAD, null);
      await setState(FWD_PENDING, null);
      await setState(FWD_RESUME, null);
      out.caughtUp = true;
      return out;
    }
    if (!pendingNewest) {
      pendingNewest = sigs[0].signature;
      await setState(FWD_PENDING, pendingNewest);
    }

    const succeeded = sigs.filter((s) => !s.err).map((s) => s.signature); // failed ones emit nothing worth paying for
    const r = await insertEventsFromTxs(succeeded.length ? await fetchParsedTxs(succeeded) : []);
    out.batches++;
    out.events += r.events;
    out.liquidations += r.liquidations;

    before = sigs[sigs.length - 1].signature;
    await setState(FWD_RESUME, before);
  }
  return out;
}
