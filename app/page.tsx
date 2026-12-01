"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function HomePage() {
  const [replayValue, setReplayValue] = useState("");
  const [walletValue, setWalletValue] = useState("");
  const router = useRouter();

  function goReplay(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = replayValue.trim();
    if (trimmed) router.push(`/replay/${trimmed}`);
  }

  function goWatch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = walletValue.trim();
    if (trimmed) router.push(`/watch/${trimmed}`);
  }

  return (
    <main className="wrap">
      <h1 style={{ fontSize: 22, fontWeight: 600, marginBottom: 8 }}>No Wick</h1>
      <p style={{ color: "#6b7280", marginBottom: 24 }}>The margin call Jupiter Perps doesn&apos;t send.</p>

      <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>Replay a liquidation</h2>
      <form onSubmit={goReplay} style={{ display: "flex", gap: 8, marginBottom: 32 }}>
        <input type="text" value={replayValue} onChange={(e) => setReplayValue(e.target.value)} placeholder="Position key or transaction signature" />
        <button type="submit">Replay</button>
      </form>

      <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>Watch your open positions</h2>
      <form onSubmit={goWatch} style={{ display: "flex", gap: 8 }}>
        <input type="text" value={walletValue} onChange={(e) => setWalletValue(e.target.value)} placeholder="Wallet address" />
        <button type="submit">Watch</button>
      </form>
    </main>
  );
}
