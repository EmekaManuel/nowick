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
import { buildBorrowFeePath, type FeePathPoint } from "../engine/borrow-fee-path.js";
import { buildLiqPricePath, type LiqPricePathPoint } from "../engine/price-path.js";
import { maxLossUsd, baseCloseFeeUsd } from "../engine/liquidation-math.js";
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

  const { rows: allEvents } = await pool.query(
    `SELECT signature, block_time, event_type, side, entry_price_usd, trigger_price_usd, size_usd,
            original_collateral_usd, position_fee_usd, funding_fee_usd, price_impact_fee_usd, liquidation_fee_usd,
            pnl_delta_usd, has_profit
     FROM position_events WHERE position_pubkey = $1 ORDER BY block_time`,
    [positionPubkey]
  );

  const liquidatedAtMs = new Date(liqRow.block_time).getTime();
  // A Position account is reused across many open/close cycles (docs/CHAIN.md phase 0d), so only
  // events at or before THIS liquidation belong to it, and "the first increase event ever seen for
  // this key" is not this trade's open. The liquidation event itself carries positionOpenTime — the
  // open of the current cycle.
  const events: PositionEvent[] = allEvents.map(rowToPositionEvent).filter((e) => e.blockTimeMs <= liquidatedAtMs);
  const openedAtMs = liqRow.position_open_time ? new Date(liqRow.position_open_time).getTime() : events[0]?.blockTimeMs ?? liquidatedAtMs;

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
  const decreasePositionBps = BigInt(custody.decreasePositionBps.toString());

  const { rows: snapshotRows } = await pool.query(
    `SELECT taken_at, cumulative_interest_rate, oracle_price FROM custody_snapshots
     WHERE custody_pubkey = $1 AND taken_at >= to_timestamp($2/1000.0) AND taken_at <= to_timestamp($3/1000.0)
     ORDER BY taken_at`,
    [await findCollateralCustody(connection, accountsCoder, positionPubkey, side, custodyPubkey), openedAtMs, liquidatedAtMs]
  );
  const snapshots: CustodySnapshot[] = snapshotRows.map((r: any) => ({
    takenAtMs: new Date(r.taken_at).getTime(),
    cumulativeInterestRate: BigInt(Math.round(Number(r.cumulative_interest_rate ?? 0))),
    oraclePriceUsd: r.oracle_price != null ? BigInt(Math.round(Number(r.oracle_price) * 1e6)) : null,
  }));

  const feePath = buildBorrowFeePath({
    openMs: openedAtMs,
    closeMs: liquidatedAtMs,
    totalBorrowFeeUsd: fundingFee,
    sizeUsd,
    rateConstants: { ratePower: RATE_POWER, bpsPower: BPS_POWER },
    snapshots,
  });

  const finalMaxLoss = maxLossUsd(sizeUsd, maxLeverage, positionFee, fundingFee);
  const projectedCloseFee = baseCloseFeeUsd(sizeUsd, decreasePositionBps, { ratePower: RATE_POWER, bpsPower: BPS_POWER });

  const liqPricePath = buildLiqPricePath({
    entryPriceUsd: entry,
    sizeUsd,
    collateralUsd: collateral,
    maxLeverage,
    baseCloseFeeUsd: projectedCloseFee,
    side,
    feePath,
    finalExactMaxLossUsd: finalMaxLoss,
  });

  const ledger = buildLedger(events);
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
  const liqPriceDeltaUsd = Math.abs(liqPricePath[liqPricePath.length - 1].liqPriceUsd - liqPricePath[0].liqPriceUsd);
  const summaryLine = buildSummaryLine({ asset, priceMovePct, liqPriceDeltaUsd, days });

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

function rowToPositionEvent(r: any): PositionEvent {
  return {
    signature: r.signature,
    blockTimeMs: new Date(r.block_time).getTime(),
    eventType: r.event_type,
    side: r.side === 1 ? 1 : 2,
    entryPriceUsd: r.entry_price_usd != null ? toBigInt(r.entry_price_usd) : null,
    triggerPriceUsd: toBigInt(r.trigger_price_usd),
    sizeUsd: toBigInt(r.size_usd),
    originalCollateralUsd: r.original_collateral_usd != null ? toBigInt(r.original_collateral_usd) : null,
    positionFeeUsd: toBigInt(r.position_fee_usd),
    fundingFeeUsd: toBigInt(r.funding_fee_usd),
    priceImpactFeeUsd: toBigInt(r.price_impact_fee_usd),
    liquidationFeeUsd: r.liquidation_fee_usd != null ? toBigInt(r.liquidation_fee_usd) : null,
    pnlDeltaUsd: r.pnl_delta_usd != null ? toBigInt(r.pnl_delta_usd) : null,
    hasProfit: r.has_profit,
  };
}
