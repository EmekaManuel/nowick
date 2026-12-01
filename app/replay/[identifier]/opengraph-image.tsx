import { ImageResponse } from "next/og";
import { getReplayData } from "../../../src/data/replay-data";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OgImage({ params }: { params: Promise<{ identifier: string }> }) {
  const { identifier } = await params;
  const data = await getReplayData(identifier);

  if (!data) {
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#fafaf9", fontSize: 40, color: "#6b6b6b", fontFamily: "sans-serif" }}>
          No Wick — replay not found
        </div>
      ),
      { ...size }
    );
  }

  const moveStr = `${Math.abs(data.priceMovePct).toFixed(1)}%`;
  const entryToTrigger = `$${data.entryPriceUsd.toFixed(2)} → $${data.triggerPriceUsd.toFixed(2)}`;
  const assetLine = `${data.asset} ${data.side === 1 ? "long" : "short"} liquidated`;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 90, background: "#fafaf9", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none" style={{ display: "flex" }}>
            <line x1="4" y1="16" x2="28" y2="16" stroke="#d4d1cc" strokeWidth="1.75" />
            <rect x="14" y="8.5" width="4" height="15" rx="2" fill="#c0272d" />
          </svg>
          <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#111111" }}>No Wick</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 28, color: "#6b6b6b" }}>{assetLine}</div>
          <div style={{ display: "flex", fontSize: 46, fontWeight: 700, color: "#111111", letterSpacing: -1.5, lineHeight: 1.15 }}>{data.summaryLine}</div>
        </div>

        <div style={{ display: "flex", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 20, color: "#9c9c9c" }}>Price moved</div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: "#111111", fontFamily: "monospace" }}>{moveStr}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 20, color: "#9c9c9c" }}>Entry → trigger</div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: "#111111", fontFamily: "monospace" }}>{entryToTrigger}</div>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
