import { getReplayData } from "../../../src/data/replay-data";
import { PriceChart, type ChartPoint } from "../../components/PriceChart";

function truncate(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export default async function ReplayPage({ params }: { params: Promise<{ identifier: string }> }) {
  const { identifier } = await params;
  const data = await getReplayData(identifier);

  if (!data) {
    return (
      <main className="wrap">
        <h1 style={{ fontSize: 20, fontWeight: 600 }}>Not found</h1>
        <p style={{ color: "#6b7280" }}>
          No liquidation found for <span className="mono">{identifier}</span>. It may not have been indexed yet — the indexer is still working backward through recent history.
        </p>
      </main>
    );
  }

  const chartPoints: ChartPoint[] = data.liqPricePath.map((p, i) => {
    const feePoint = data.feePath[i];
    return {
      atMs: p.atMs,
      liqPriceUsd: p.liqPriceUsd,
      priceUsd: i === 0 ? data.entryPriceUsd : i === data.liqPricePath.length - 1 ? data.triggerPriceUsd : null,
      exact: p.exact && feePoint.exact,
    };
  });

  return (
    <main className="wrap">
      <p style={{ fontSize: 16, marginBottom: 20 }}>{data.summaryLine}</p>

      <PriceChart points={chartPoints} />

      <h2 style={{ fontSize: 15, fontWeight: 600, marginTop: 32, marginBottom: 8 }}>Where your ${data.originalCollateralUsd.toFixed(2)} went</h2>
      <div>
        {data.ledger.entries.map((e, i) => (
          <div className="ledger-row mono" key={i}>
            <span>{e.label}</span>
            <span>{e.amountUsd < 0 ? "-" : "+"}${Math.abs(e.amountUsd).toFixed(2)}</span>
          </div>
        ))}
        <div className="ledger-row mono" style={{ fontWeight: 600 }}>
          <span>Remaining</span>
          <span>${data.ledger.endingCollateralUsd.toFixed(2)}</span>
        </div>
      </div>

      {data.counterfactualTopUpUsd > 0 && (
        <p style={{ marginTop: 20, fontSize: 14, color: "#6b7280" }}>
          The smallest top-up that would have survived: <span className="mono">${data.counterfactualTopUpUsd.toFixed(0)}</span>.
        </p>
      )}

      <p style={{ marginTop: 24, fontSize: 13, color: "#6b7280" }} className="mono">
        {data.asset} {data.side === 1 ? "long" : "short"} · owner {truncate(data.owner)} · liquidated in{" "}
        <a href={`https://solscan.io/tx/${data.liquidationSignature}`} target="_blank" rel="noreferrer">
          {truncate(data.liquidationSignature)}
        </a>
      </p>
    </main>
  );
}
