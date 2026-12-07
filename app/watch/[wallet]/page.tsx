import { getWatchData, type WatchPosition } from "../../../src/data/watch-data";
import { distanceToLiquidationPct } from "../../../src/engine/price-alert";
import { BackLink } from "../../components/PageNav";

const distance = (p: WatchPosition) => distanceToLiquidationPct(p.liquidationPriceUsd, p.markPriceUsd, p.side);

function truncate(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

function formatHours(h: number | null): string {
  if (h == null) return "—";
  if (h < 1) return `${Math.round(h * 60)}m`;
  if (h < 48) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

export default async function WatchPage({ params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  let positions;
  try {
    positions = await getWatchData(wallet);
  } catch {
    return (
      <main className="wrap">
        <BackLink />
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Couldn&apos;t load positions</h1>
        <p style={{ color: "var(--muted)" }}>Jupiter&apos;s API didn&apos;t respond for this wallet. Try again shortly.</p>
      </main>
    );
  }

  return (
    <main className="wrap">
      <BackLink />
      <span className="badge" style={{ marginBottom: 12 }}>
        Watch
      </span>
      <h1 style={{ fontSize: 24, marginBottom: 6 }}>Open positions</h1>
      <p className="mono" style={{ color: "var(--muted)", marginBottom: 28, fontSize: 13 }}>
        {truncate(wallet)}
      </p>

      {positions.length === 0 && (
        <div className="card">
          <p style={{ color: "var(--muted)" }}>No open positions for this wallet.</p>
        </div>
      )}

      {positions.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          {positions.map((p, i) => (
            <div
              key={p.positionPubkey}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "20px 24px",
                borderBottom: i < positions.length - 1 ? "1px solid var(--border)" : "none",
                gap: 16,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontWeight: 650, fontSize: 15 }}>
                  {p.asset} {p.side === 1 ? "long" : "short"} {p.leverage.toFixed(1)}x
                </div>
                <div className="mono" style={{ fontSize: 13, color: "var(--muted)", marginTop: 2 }}>
                  liq ${p.liquidationPriceUsd.toFixed(4)} · mark ${p.markPriceUsd.toFixed(4)}
                </div>
                <div className="mono" style={{ fontSize: 13, marginTop: 2, color: distance(p) < 0.5 ? "var(--alarm)" : "var(--muted)" }}>
                  price {Math.max(distance(p), 0).toFixed(2)}% from liquidation
                </div>
              </div>

              <div style={{ textAlign: "right" }}>
                <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: p.hoursLeft != null && p.hoursLeft < 24 ? "var(--alarm)" : "var(--ink)" }}>
                  {formatHours(p.hoursLeft)}
                </div>
                {p.hoursLeftRange && (
                  <div className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>
                    range {formatHours(p.hoursLeftRange.min)}–{formatHours(p.hoursLeftRange.max)}
                  </div>
                )}
              </div>

              {p.topUpForTargetUsd > 0 && (
                <a href={`/save/${p.positionPubkey}`} style={{ textDecoration: "none" }}>
                  <button type="button">
                    Add ${p.topUpForTargetUsd.toFixed(0)} → {(p.targetHours / 24).toFixed(0)}d
                  </button>
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      <p style={{ marginTop: 20, fontSize: 13, color: "var(--faint)" }}>
        Hours left counts borrow fees only, with the price held still; a price move can liquidate far sooner. It assumes the current borrow rate continues; the range uses the last 7 days&apos; highest and lowest rates (less if the recorder hasn&apos;t been running that long yet).
      </p>
    </main>
  );
}
