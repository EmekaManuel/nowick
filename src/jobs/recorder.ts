// One recorder tick: snapshot the five custody accounts No Wick uses (SOL, BTC, ETH, USDC, USDT;
// pubkeys discovered on-chain, docs/CHAIN.md) plus a market price for the three trading assets.
// Reading them by key costs 1 Helius credit; searching the program for them cost 11.
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { pool } from "../data/db.js";
import { loadIdl, jsonSafe } from "../chain/idl.js";
import { CUSTODY_TO_TOKEN } from "../chain/custodies.js";
import { STORE_RAW, withRetry } from "./util.js";

const CUSTODIES = Object.keys(CUSTODY_TO_TOKEN).map((key) => new PublicKey(key));

// Trading-asset mints. Only these three have a meaningful market price; USDC/USDT/JLP don't.
const TRADING_ASSET_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // SOL
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // BTC
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // ETH
]);

/**
 * docs/CHAIN.md "Price history source": the oracle Jupiter reads (Doves) has no public IDL, and
 * Pyth's historical API needs a key we don't have — Jupiter's own market-stats endpoint is the
 * proven stand-in (matched a real on-chain liquidation price in phase 0c).
 */
async function fetchMarketPrice(mint: string): Promise<string | null> {
  try {
    const res = await fetch(`https://perps-api.jup.ag/v1/market-stats?mint=${mint}`, {
      headers: { "x-perps-api-version": "v2" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.price ?? null;
  } catch {
    return null;
  }
}

function bnToString(v: unknown): string | null {
  if (v == null) return null;
  return typeof v === "object" ? (v as any).toString() : String(v);
}

let cached: { coder: BorshAccountsCoder; connection: Connection } | null = null;
function deps() {
  if (!cached) {
    const idl = loadIdl();
    if (!idl.accounts?.find((a: any) => a.name === "Custody")) {
      throw new Error('IDL has no "Custody" account type — layout differs from what PLAN.md assumed.');
    }
    cached = { coder: new BorshAccountsCoder(idl), connection: new Connection(process.env.HELIUS_RPC_URL!, "confirmed") };
  }
  return cached;
}

export async function recordOnce(): Promise<number> {
  const { coder, connection } = deps();
  const { context, value } = await withRetry(() => connection.getMultipleAccountsInfoAndContext(CUSTODIES, "confirmed"), 3);
  const slot = context.slot;

  let recorded = 0;
  for (const [i, account] of value.entries()) {
    const pubkey = CUSTODIES[i];
    if (!account) {
      console.error(`[recorder] custody ${pubkey.toBase58()} not found`);
      continue;
    }
    let decoded: any;
    try {
      decoded = coder.decode("Custody", account.data);
    } catch (err) {
      console.error(`[recorder] failed to decode Custody ${pubkey.toBase58()}:`, err);
      continue;
    }
    const mint = decoded.mint ? new PublicKey(decoded.mint).toBase58() : null;
    const oraclePrice = mint && TRADING_ASSET_MINTS.has(mint) ? await fetchMarketPrice(mint) : null;

    await pool.query(
      `INSERT INTO custody_snapshots
         (slot, custody_pubkey, mint, assets_owned, assets_locked, cumulative_interest_rate,
          funding_rate_state_raw, jump_rate_params_raw, oracle_price, raw_account)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        slot,
        pubkey.toBase58(),
        mint,
        bnToString(decoded.assets?.owned),
        bnToString(decoded.assets?.locked),
        bnToString(decoded.fundingRateState?.cumulativeInterestRate),
        JSON.stringify(jsonSafe(decoded.fundingRateState ?? null)),
        JSON.stringify(jsonSafe(decoded.jumpRateState ?? null)),
        oraclePrice,
        STORE_RAW ? JSON.stringify(jsonSafe(decoded)) : null,
      ]
    );
    recorded++;
  }
  console.log(`[recorder] ${new Date().toISOString()} slot ${slot}: recorded ${recorded} custody snapshot(s).`);
  return recorded;
}

/** Keeps the hosted database inside a free tier. 14 days comfortably covers the 7-day rate window
 * Watch uses and any replay of a recently-opened position. */
export async function pruneSnapshots(days = 14): Promise<number> {
  const res = await pool.query(`DELETE FROM custody_snapshots WHERE taken_at < now() - make_interval(days => $1)`, [days]);
  return res.rowCount ?? 0;
}
