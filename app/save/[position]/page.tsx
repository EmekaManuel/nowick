"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";

interface SaveQuote {
  positionPubkey: string;
  owner: string;
  asset: string;
  side: 1 | 2;
  collateralToken: string;
  currentCollateralUsd: number;
  currentLiquidationPriceUsd: number;
  newCollateralUsd: number;
  newLiquidationPriceUsd: number;
  depositAmountToken: number;
  depositAmountUsd: number;
  markPriceUsd: number;
  serializedTxBase64: string;
  plainDescription: string;
  rawAmount: string;
  maxUsd: number;
  maxIsFromAlert: boolean;
}

function truncate(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export default function SavePage() {
  const { position } = useParams<{ position: string }>();
  const { publicKey, signTransaction } = useWallet();

  const [amount, setAmount] = useState("10");
  const [cap, setCap] = useState<string | null>(null);
  const [quote, setQuote] = useState<SaveQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ txid: string } | null>(null);

  // An alert link carries the signed maximum (a) and the suggested amount (usd).
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setCap(query.get("a"));
    const usd = Number(query.get("usd"));
    if (usd > 0) setAmount(String(usd));
  }, []);

  async function getQuote() {
    setError(null);
    setQuote(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/save/${position}/quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountUsd: Number(amount), cap }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to get a quote");
      setQuote(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function signAndSend() {
    if (!quote || !publicKey || !signTransaction) return;
    setError(null);
    if (publicKey.toBase58() !== quote.owner) {
      setError(`Connected wallet (${truncate(publicKey.toBase58())}) doesn't own this position (owner: ${truncate(quote.owner)}). Connect the position's own wallet.`);
      return;
    }
    setLoading(true);
    try {
      const tx = VersionedTransaction.deserialize(Buffer.from(quote.serializedTxBase64, "base64"));
      const signed = await signTransaction(tx);
      const signedTxBase64 = Buffer.from(signed.serialize()).toString("base64");

      const res = await fetch(`/api/save/${position}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signedTxBase64, rawAmount: quote.rawAmount, cap }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Execute failed");
      setResult({ txid: data.txid });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <span className="badge" style={{ marginBottom: 14 }}>
        Save
      </span>
      <h1 style={{ fontSize: 24, marginBottom: 6 }}>Add collateral</h1>
      <p className="mono" style={{ color: "var(--muted)", marginBottom: 24, fontSize: 13 }}>
        position {truncate(position)}
      </p>

      <WalletMultiButton />

      {result ? (
        <div className="card" style={{ marginTop: 24 }}>
          <p style={{ marginBottom: 8 }}>Sent. Confirming on-chain — this can take a few seconds.</p>
          <a className="mono" href={`https://solscan.io/tx/${result.txid}`} target="_blank" rel="noreferrer" style={{ color: "var(--ink-soft)" }}>
            {truncate(result.txid)}
          </a>
        </div>
      ) : (
        <>
          <div style={{ marginTop: 24, display: "flex", gap: 8, alignItems: "center" }}>
            <label htmlFor="amount" style={{ fontSize: 15 }}>
              Add $
            </label>
            <input id="amount" type="text" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 110 }} />
            <button type="button" onClick={getQuote} disabled={loading}>
              Review
            </button>
          </div>

          {quote && (
            <div className="card" style={{ marginTop: 20 }}>
              <p style={{ marginBottom: 16, fontSize: 15 }}>{quote.plainDescription}</p>
              <div className="mono" style={{ fontSize: 14, color: "var(--ink-soft)", display: "flex", flexDirection: "column", gap: 4 }}>
                <div>
                  Liquidation price: ${quote.currentLiquidationPriceUsd.toFixed(4)} → <span style={{ color: "var(--ink)", fontWeight: 650 }}>${quote.newLiquidationPriceUsd.toFixed(4)}</span>
                </div>
                <div>Mark price: ${quote.markPriceUsd.toFixed(4)}</div>
                {quote.maxIsFromAlert && <div>Your alert maximum: ${quote.maxUsd}</div>}
              </div>

              {!publicKey ? (
                <p style={{ marginTop: 18, color: "var(--muted)", fontSize: 14 }}>Connect the position&apos;s own wallet above to sign.</p>
              ) : (
                <button type="button" onClick={signAndSend} disabled={loading} style={{ marginTop: 18 }}>
                  Sign and send
                </button>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p style={{ marginTop: 16, color: "var(--alarm)" }} className="mono">
          {error}
        </p>
      )}
    </main>
  );
}
