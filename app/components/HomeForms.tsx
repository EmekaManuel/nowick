"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ReplayForm() {
  const [value, setValue] = useState("");
  const router = useRouter();

  function go(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed) router.push(`/replay/${trimmed}`);
  }

  return (
    <form onSubmit={go} style={{ display: "flex", gap: 8 }}>
      <input type="text" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Position key or transaction signature" />
      <button type="submit">Replay</button>
    </form>
  );
}

export function WatchForm() {
  const [value, setValue] = useState("");
  const router = useRouter();

  function go(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed) router.push(`/watch/${trimmed}`);
  }

  return (
    <form onSubmit={go} style={{ display: "flex", gap: 8 }}>
      <input type="text" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Wallet address" />
      <button type="submit">Watch</button>
    </form>
  );
}
