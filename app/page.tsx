"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function HomePage() {
  const [value, setValue] = useState("");
  const router = useRouter();

  function go(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed) router.push(`/replay/${trimmed}`);
  }

  return (
    <main className="wrap">
      <h1 style={{ fontSize: 22, fontWeight: 600, marginBottom: 8 }}>No Wick</h1>
      <p style={{ color: "#6b7280", marginBottom: 24 }}>The margin call Jupiter Perps doesn&apos;t send. Paste a liquidated position key or liquidation transaction signature.</p>
      <form onSubmit={go} style={{ display: "flex", gap: 8 }}>
        <input type="text" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Position key or transaction signature" />
        <button type="submit">Replay</button>
      </form>
    </main>
  );
}
