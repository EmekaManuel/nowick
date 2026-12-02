// Server-side data access for the Replay page. Not pure — this is the one place allowed to
// touch Postgres/RPC; everything downstream (src/engine/*) stays pure and gets plain data
// passed in. V1 limitation: only resolves liquidations the phase-1 indexer has already found
// (scripts/indexer.ts is running continuously toward a 30-day window) — it does not fall back
// to a live on-chain decode for un-indexed signatures yet.
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { loadIdl } from "../chain/idl.js";
import { CUSTODY_TO_ASSET } from "../chain/custodies.js";
import { RATE_POWER, BPS_POWER } from "../chain/constants.js";
import { pool } from "./db.js";
import { fetchTradeEvents } from "./position-history.js";
import { buildBorrowFeePath, type FeePathPoint } from "../engine/borrow-fee-path.js";
import { buildLiqPricePath, type LiqPricePathPoint } from "../engine/price-path.js";
import { maxLossUsd, priceMovePerDollar } from "../engine/liquidation-math.js";
import { buildLedger, smallestSurvivingTopUp, buildSummaryLine, type Ledger } from "../engine/replay.js";
import type { PositionEvent, CustodySnapshot, Side } from "../engine/types.js";

export interface ReplayData {
  positionPubkey: string;
  owner: string;
  asset: string;
  side: Side;
  entryPriceUsd: number;
  triggerPriceUsd: number;
  liquidationSignature: string;
  liquidatedAtMs: number;
  openedAtMs: number;
  /** The open, or the last change to the position if it had one. */
  chartStartMs: number;
  chartStartPriceUsd: number;
  changedAfterOpen: boolean;
  sizeUsd: number;
  originalCollateralUsd: number;
  priceMovePct: number;
  summaryLine: string;
  ledger: Ledger;
  feePath: FeePathPoint[];
  liqPricePath: LiqPricePathPoint[];
  counterfactualTopUpUsd: number;
}

function toBigInt(v: string | number | null): bigint {
  if (v == null) return 0n;
  return BigInt(Math.round(Number(v)));
}

export async function getReplayData(identifier: string): Promise<ReplayData | null> {
  let liqRow = await findLiquidationRow({ positionPubkey: identifier });
  if (!liqRow) liqRow = await findLiquidationRow({ signature: identifier });
  if (!liqRow) return null;

  const positionPubkey: string = liqRow.position_pubkey;

  const liquidatedAtMs = new Date(liqRow.block_time).getTime();
  // A Position account is reused across many trades (docs/CHAIN.md phase 0d). The liquidation
  // event itself carries positionOpenTime, the open of this one.
  const openedAtMs = liqRow.position_open_time ? new Date(liqRow.position_open_time).getTime() : liquidatedAtMs;

  const sizeUsd = toBigInt(liqRow.size_usd);
  const entry = toBigInt(liqRow.entry_price_usd);
  const trigger = toBigInt(liqRow.trigger_price_usd);
  const collateral = toBigInt(liqRow.original_collateral_usd);
  const positionFee = toBigInt(liqRow.position_fee_usd);
  const fundingFee = toBigInt(liqRow.funding_fee_usd);
  const side: Side = liqRow.side === 1 ? 1 : 2;
  const custodyPubkey: string = liqRow.custody_pubkey;

  const idl = loadIdl();
  const accountsCoder = new BorshAccountsCoder(idl);
  const connection = new Connection(process.env.HELIUS_RPC_URL!, "confirmed");
  const custodyInfo = await connection.getAccountInfo(new PublicKey(custodyPubkey));
  if (!custodyInfo) return null;
  const custody = accountsCoder.decode("Custody", custodyInfo.data);
  const maxLeverage = BigInt(custody.pricing.maxLeverage.toString()) / BPS_POWER;

  // The whole trade, read from the chain. If it can't be read, only the liquidation itself is known.
  const events = liqRow.position_open_time
    ? await fetchTradeEvents(connection, positionPubkey, liqRow.signature, openedAtMs / 1000).catch((err) => {
        console.error(`[replay] trade history for ${liqRow.signature} unavailable:`, err instanceof Error ? err.message : err);
        return null;
      })
    : null;
  const ledger = buildLedger(events ?? [liquidationEvent(liqRow)]);
  // Collateral and size are only constant after the last change to the position, and the
  // liquidation's borrow fee covers only that stretch, so the chart starts there.
  const lastChange = events && events.length > 2 ? events[events.length - 2] : null;
  const chartStartMs = lastChange?.blockTimeMs ?? openedAtMs;
  const chartStartPrice = lastChange?.priceUsd ?? entry;

  const { rows: snapshotRows } = await pool.query(
    `SELECT taken_at, cumulative_interest_rate, oracle_price FROM custody_snapshots
     WHERE custody_pubkey = $1 AND taken_at >= to_timestamp($2/1000.0) AND taken_at <= to_timestamp($3/1000.0)
     ORDER BY taken_at`,
    [await findCollateralCustody(connection, accountsCoder, positionPubkey, side, custodyPubkey), chartStartMs, liquidatedAtMs]
  );
  const snapshots: CustodySnapshot[] = snapshotRows.map((r: any) => ({
    takenAtMs: new Date(r.taken_at).getTime(),
    cumulativeInterestRate: BigInt(Math.round(Number(r.cumulative_interest_rate ?? 0))),
    oraclePriceUsd: r.oracle_price != null ? BigInt(Math.round(Number(r.oracle_price) * 1e6)) : null,
  }));

  const feePath = buildBorrowFeePath({
    openMs: chartStartMs,
    closeMs: liquidatedAtMs,
    totalBorrowFeeUsd: fundingFee,
    sizeUsd,
    rateConstants: { ratePower: RATE_POWER, bpsPower: BPS_POWER },
    snapshots,
  });

  const finalMaxLoss = maxLossUsd(sizeUsd, maxLeverage, positionFee, fundingFee);

  // The close fee, price impact included, is known from the liquidation itself. Using it along the
  // whole path means the line moves only because of borrow fees.
  const liqPricePath = buildLiqPricePath({
    entryPriceUsd: entry,
    sizeUsd,
    collateralUsd: collateral,
    maxLeverage,
    closeFeeUsd: positionFee,
    side,
    feePath,
    finalExactMaxLossUsd: finalMaxLoss,
  });

  const priceMovePct = (Number(entry - trigger) / Number(entry)) * 100;

  const counterfactualTopUpUsd = smallestSurvivingTopUp({
    entryPriceUsd: Number(entry) / 1e6,
    triggerPriceUsd: Number(trigger) / 1e6,
    sizeUsd: Number(sizeUsd) / 1e6,
    maxLossUsd: Number(finalMaxLoss) / 1e6,
    collateralUsd: Number(collateral) / 1e6,
    side,
  });

  const asset = CUSTODY_TO_ASSET[custodyPubkey] ?? "UNKNOWN";
  const days = (liquidatedAtMs - openedAtMs) / (24 * 60 * 60 * 1000);
  const liqPriceDeltaUsd = (Number(fundingFee) / 1e6) * priceMovePerDollar(entry, sizeUsd);
  const sinceLastChangeDays = !events ? "unknown" : lastChange ? (liquidatedAtMs - chartStartMs) / (24 * 60 * 60 * 1000) : undefined;
  const summaryLine = buildSummaryLine({ asset, priceMovePct, liqPriceDeltaUsd, days, sinceLastChangeDays });

  return {
    positionPubkey,
    owner: liqRow.owner_pubkey,
    asset,
    side,
    entryPriceUsd: Number(entry) / 1e6,
    triggerPriceUsd: Number(trigger) / 1e6,
    liquidationSignature: liqRow.signature,
    liquidatedAtMs,
    openedAtMs,
    chartStartMs,
    chartStartPriceUsd: Number(chartStartPrice) / 1e6,
    changedAfterOpen: lastChange != null,
    sizeUsd: Number(sizeUsd) / 1e6,
    originalCollateralUsd: Number(collateral) / 1e6,
    priceMovePct,
    summaryLine,
    ledger,
    feePath,
    liqPricePath,
    counterfactualTopUpUsd,
  };
}

/** The custody whose borrow rate this position paid. The collateral custody is part of the
 * Position account's identity, so the account still names it after a liquidation. If the account
 * is gone, a long's is its market custody; a short's is unknown, so no snapshots are used and the
 * fee path is drawn as estimated. */
async function findCollateralCustody(
  connection: Connection,
  coder: BorshAccountsCoder,
  positionPubkey: string,
  side: Side,
  marketCustody: string
): Promise<string | null> {
  const info = await connection.getAccountInfo(new PublicKey(positionPubkey));
  if (info) return coder.decode("Position", info.data).collateralCustody.toString();
  return side === 1 ? marketCustody : null;
}

async function findLiquidationRow(by: { positionPubkey?: string; signature?: string }) {
  const column = by.positionPubkey ? "position_pubkey" : "signature";
  const value = by.positionPubkey ?? by.signature;
  const { rows } = await pool.query(
    `SELECT * FROM position_events WHERE event_type = 'LiquidateFullPositionEvent' AND ${column} = $1
     ORDER BY block_time DESC LIMIT 1`,
    [value]
  );
  return rows[0] ?? null;
}

/** The liquidation as the indexer stored it, for when the trade's history can't be read. */
function liquidationEvent(r: any): PositionEvent {
  const positionFee = toBigInt(r.position_fee_usd);
  const fundingFee = toBigInt(r.funding_fee_usd);
  return {
    signature: r.signature,
    blockTimeMs: new Date(r.block_time).getTime(),
    eventType: "LiquidateFullPositionEvent",
    priceUsd: toBigInt(r.trigger_price_usd),
    collateralUsdDelta: null,
    feeUsd: positionFee + fundingFee,
    positionFeeUsd: positionFee,
    fundingFeeUsd: fundingFee,
    priceImpactFeeUsd: toBigInt(r.price_impact_fee_usd),
    liquidationFeeUsd: toBigInt(r.liquidation_fee_usd),
    originalCollateralUsd: toBigInt(r.original_collateral_usd),
    positionCollateralUsd: 0n,
    transferAmountUsd: null,
    pnlDeltaUsd: toBigInt(r.pnl_delta_usd),
    hasProfit: r.has_profit,
  };
}
