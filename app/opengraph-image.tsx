import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 96,
          background: "#fafaf9",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 40 }}>
          <svg width="40" height="40" viewBox="0 0 32 32" fill="none">
            <line x1="4" y1="16" x2="28" y2="16" stroke="#d4d1cc" strokeWidth="1.75" />
            <rect x="14" y="8.5" width="4" height="15" rx="2" fill="#c0272d" />
          </svg>
          <div style={{ fontSize: 32, fontWeight: 700, color: "#111111", letterSpacing: -1 }}>No Wick</div>
        </div>
        <div style={{ fontSize: 56, fontWeight: 700, color: "#111111", letterSpacing: -2, lineHeight: 1.1, display: "flex" }}>The margin call</div>
        <div style={{ fontSize: 56, fontWeight: 700, color: "#111111", letterSpacing: -2, lineHeight: 1.1, display: "flex" }}>Jupiter doesn&apos;t send.</div>
        <div style={{ fontSize: 24, color: "#6b6b6b", marginTop: 28, display: "flex" }}>Replay a liquidation. Watch your positions. Save them in one tap.</div>
      </div>
    ),
    { ...size }
  );
}
