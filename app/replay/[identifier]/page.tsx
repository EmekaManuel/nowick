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
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Not found</h1>
        <p style={{ color: "var(--muted)" }}>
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
      <span className="badge" style={{ marginBottom: 14 }}>
        Replay
      </span>
      <h1 style={{ fontSize: 26, lineHeight: 1.3, marginBottom: 28 }}>{data.summaryLine}</h1>

      <div className="card">
        <PriceChart points={chartPoints} />
      </div>

      <h2 style={{ fontSize: 16, marginTop: 36, marginBottom: 12 }}>Where your ${data.originalCollateralUsd.toFixed(2)} went</h2>
      <div className="card" style={{ padding: "4px 24px" }}>
        {data.ledger.entries.map((e, i) => (
          <div className="ledger-row mono" key={i}>
            <span style={{ fontFamily: "var(--font-sans)" }}>{e.label}</span>
            <span style={{ color: e.amountUsd < 0 ? "var(--alarm)" : "var(--ink)" }}>
              {e.amountUsd < 0 ? "-" : "+"}${Math.abs(e.amountUsd).toFixed(2)}
            </span>
          </div>
        ))}
        <div className="ledger-row mono" style={{ fontWeight: 650 }}>
          <span style={{ fontFamily: "var(--font-sans)" }}>Remaining</span>
          <span>${data.ledger.endingCollateralUsd.toFixed(2)}</span>
        </div>
      </div>

      {data.counterfactualTopUpUsd > 0 && (
        <p style={{ marginTop: 24, fontSize: 15, color: "var(--ink-soft)" }}>
          The smallest top-up that would have survived: <span className="mono">${data.counterfactualTopUpUsd.toFixed(0)}</span>.
        </p>
      )}

      <p style={{ marginTop: 28, fontSize: 13, color: "var(--faint)" }} className="mono">
        {data.asset} {data.side === 1 ? "long" : "short"} · owner {truncate(data.owner)} · liquidated in{" "}
        <a href={`https://solscan.io/tx/${data.liquidationSignature}`} target="_blank" rel="noreferrer" style={{ color: "var(--muted)" }}>
          {truncate(data.liquidationSignature)}
        </a>
      </p>
    </main>
  );
}
