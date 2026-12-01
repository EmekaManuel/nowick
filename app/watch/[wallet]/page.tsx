import { getWatchData } from "../../../src/data/watch-data";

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
        <h1 style={{ fontSize: 20, fontWeight: 600 }}>Couldn&apos;t load positions</h1>
        <p style={{ color: "#6b7280" }}>Jupiter&apos;s API didn&apos;t respond for this wallet. Try again shortly.</p>
      </main>
    );
  }

  return (
    <main className="wrap">
      <h1 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>Watch</h1>
      <p className="mono" style={{ color: "#6b7280", marginBottom: 20, fontSize: 13 }}>
        {truncate(wallet)}
      </p>

      {positions.length === 0 && <p style={{ color: "#6b7280" }}>No open positions for this wallet.</p>}

      {positions.map((p) => (
        <div
          key={p.positionPubkey}
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 0",
            borderBottom: "1px solid #e5e7eb",
            gap: 16,
          }}
        >
          <div>
            <div style={{ fontWeight: 600 }}>
              {p.asset} {p.side === 1 ? "long" : "short"} {p.leverage.toFixed(1)}x
            </div>
            <div className="mono" style={{ fontSize: 13, color: "#6b7280" }}>
              liq ${p.liquidationPriceUsd.toFixed(4)} · mark ${p.markPriceUsd.toFixed(4)}
            </div>
          </div>

          <div style={{ textAlign: "right" }}>
            <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: p.hoursLeft != null && p.hoursLeft < 24 ? "#dc2626" : "#111827" }}>
              {formatHours(p.hoursLeft)}
            </div>
            {p.hoursLeftRange && (
              <div className="mono" style={{ fontSize: 11, color: "#6b7280" }}>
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

      <p style={{ marginTop: 20, fontSize: 12, color: "#6b7280" }}>
        Hours left assumes the current borrow rate continues; the range uses the last 7 days&apos; highest and lowest rates (less if the recorder hasn&apos;t been running that long yet).
      </p>
    </main>
  );
}
