// Reads one trade's whole event history from the chain: every position event from its open to its
// liquidation. The hosted database keeps only liquidations, and fees are reported per event, so a
// complete ledger has to come from here.
import { Connection, PublicKey } from "@solana/web3.js";
import { decodeEventsFromTx, fetchParsedTxs } from "../jobs/indexer.js";
import type { PositionEvent } from "../engine/types.js";

const MAX_TRANSACTIONS = 600; // a Position account is reused, and bots touch theirs constantly
const CLOCK_SLACK_SECONDS = 30; // block time and the program's clock can differ slightly

/** Events in chain order, ending with the liquidation, or null if the trade is too long to read. */
export async function fetchTradeEvents(
  connection: Connection,
  positionPubkey: string,
  liquidationSignature: string,
  openTimeSeconds: number
): Promise<PositionEvent[] | null> {
  const signatures = [liquidationSignature];
  let before = liquidationSignature;
  for (;;) {
    const page = await connection.getSignaturesForAddress(new PublicKey(positionPubkey), { before, limit: 1000 });
    const inTrade = page.filter((s) => (s.blockTime ?? 0) >= openTimeSeconds - CLOCK_SLACK_SECONDS);
    signatures.push(...inTrade.filter((s) => !s.err).map((s) => s.signature));
    if (signatures.length > MAX_TRANSACTIONS) return null;
    if (inTrade.length < page.length || page.length < 1000) break;
    before = page[page.length - 1].signature;
  }
  signatures.reverse(); // oldest first

  const bySignature = new Map<string, any>();
  for (let i = 0; i < signatures.length; i += 100) {
    for (const tx of await fetchParsedTxs(signatures.slice(i, i + 100))) bySignature.set(tx.signature, tx);
  }

  const events: PositionEvent[] = [];
  for (const signature of signatures) {
    const tx = bySignature.get(signature);
    if (!tx) return null; // a gap would silently drop money from the ledger
    for (const { name, data } of decodeEventsFromTx(tx)) {
      if (data.positionKey?.toString() !== positionPubkey) continue;
      // The same account holds earlier trades. Increases carry their own time; others name the open.
      const belongs = name.endsWith("IncreasePositionEvent")
        ? Number(data.openTime) >= openTimeSeconds
        : Number(data.positionOpenTime) === openTimeSeconds;
      if (belongs) events.push(toPositionEvent(signature, tx.timestamp, name, data));
    }
  }
  return events;
}

function toPositionEvent(signature: string, timestamp: number, name: string, d: any): PositionEvent {
  const big = (v: any) => (v == null ? null : BigInt(v.toString()));
  return {
    signature,
    blockTimeMs: timestamp * 1000,
    eventType: name as PositionEvent["eventType"],
    priceUsd: big(d.price) ?? 0n,
    collateralUsdDelta: big(d.collateralUsdDelta),
    feeUsd: big(d.feeUsd) ?? 0n,
    positionFeeUsd: big(d.positionFeeUsd) ?? 0n,
    fundingFeeUsd: big(d.fundingFeeUsd) ?? 0n,
    priceImpactFeeUsd: big(d.priceImpactFeeUsd) ?? 0n,
    liquidationFeeUsd: big(d.liquidationFeeUsd),
    originalCollateralUsd: big(d.originalPositionCollateralUsd),
    positionCollateralUsd: big(d.positionCollateralUsd),
    transferAmountUsd: big(d.transferAmountUsd),
    pnlDeltaUsd: big(d.pnlDelta),
    hasProfit: d.hasProfit ?? null,
  };
}
