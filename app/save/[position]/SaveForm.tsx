"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import type { SaveQuote, SaveSummary } from "../../../src/data/save-data";
import { distanceToLiquidationPct, topUpForDistance } from "../../../src/engine/price-alert";
import { BackLink } from "../../components/PageNav";

/** Instant quotes expire quickly on-chain, so an older one is refreshed before signing. */
const QUOTE_FRESH_MS = 30_000;

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const money = (v: number, digits = 2) => `$${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const price = (v: number) => money(v, v < 1000 ? 3 : 2);
const percent = (v: number) => `${Math.max(v, 0).toFixed(2)}%`;
const duration = (hours: number) => (hours < 48 ? `${hours.toFixed(hours < 10 ? 1 : 0)} hours` : `${Math.round(hours / 24)} days`);

export function SaveForm({ position, cap, initialUsd, summary }: { position: string; cap: string | null; initialUsd: number | null; summary: SaveSummary }) {
  const { publicKey, signTransaction } = useWallet();
  const [amount, setAmount] = useState(String(initialUsd ?? Math.min(10, summary.maxUsd)));
  const [quote, setQuote] = useState<SaveQuote | null>(null);
  const [quotedAt, setQuotedAt] = useState(0);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"quote" | "sign" | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const [phantomLink, setPhantomLink] = useState<string | null>(null);

  // On a phone browser with no wallet (Telegram opens links in one), offer Phantom's browser.
  // Format: docs.phantom.com/phantom-deeplinks/other-methods/browse
  useEffect(() => {
    const w = window as { phantom?: unknown; solana?: unknown };
    if (/Android|iPhone|iPad/i.test(navigator.userAgent) && !w.phantom && !w.solana) {
      setPhantomLink(`https://phantom.com/ul/browse/${encodeURIComponent(window.location.href)}?ref=${encodeURIComponent(window.location.origin)}`);
    }
  }, []);

  useEffect(() => {
    if (!quote) return;
    const timer = setTimeout(() => setStale(true), Math.max(0, quotedAt + QUOTE_FRESH_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [quote, quotedAt]);

  const { side, asset, markPriceUsd: mark, liquidationPriceUsd: liqNow, maxUsd } = summary;
  const usd = Number(amount);
  const amountOk = usd > 0 && usd <= maxUsd;
  // Before a quote this is an estimate: each dollar moves the liquidation price by entry / size.
  const liqAfter = quote ? quote.newLiquidationPriceUsd : amountOk ? liqNow + (side === 1 ? -1 : 1) * usd * summary.pricePerDollar : null;
  const before = quote ? quote.currentLiquidationPriceUsd : liqNow;
  const distNow = distanceToLiquidationPct(before, mark, side);
  const distAfter = liqAfter == null ? null : distanceToLiquidationPct(liqAfter, mark, side);
  const wrongWallet = publicKey != null && publicKey.toBase58() !== summary.owner;
  // On a large position a round amount can do next to nothing; offer the amount that matters.
  const barely = distAfter != null && distAfter - distNow < 0.1;
  const onePointUsd = topUpForDistance(distNow, distNow + 1, mark, summary.pricePerDollar);

  const chips = [...new Set([initialUsd, 10, 25, 50, maxUsd < 10_000 ? maxUsd : 100].filter((v): v is number => v != null && v > 0 && v <= maxUsd))].sort((a, b) => a - b);

  function choose(value: string) {
    setAmount(value);
    setQuote(null);
    setError(null);
  }

  async function getQuote() {
    setError(null);
    setQuote(null);
    setBusy("quote");
    try {
      const res = await fetch(`/api/save/${position}/quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amountUsd: usd, cap }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't get a quote");
      setStale(false);
      setQuotedAt(Date.now());
      setQuote(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function signAndSend() {
    if (!quote || !signTransaction) return;
    setError(null);
    setBusy("sign");
    try {
      const tx = VersionedTransaction.deserialize(Buffer.from(quote.serializedTxBase64, "base64"));
      const signed = await signTransaction(tx);
      const res = await fetch(`/api/save/${position}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signedTxBase64: Buffer.from(signed.serialize()).toString("base64"), rawAmount: quote.rawAmount, cap }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't send the transaction");
      setTxid(data.txid);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="wrap save">
      <BackLink />
      <p className="eyebrow">Add collateral</p>
      <h1 className="serif save-title">
        {asset} {side === 1 ? "long" : "short"} {summary.leverage.toFixed(0)}x
      </h1>
      <p className="save-sub mono">
        {money(summary.sizeUsd, 0)} size · {money(summary.collateralUsd)} collateral · wallet {short(summary.owner)}
      </p>

      <section className="card">
        <div className="save-distance">
          <span className="big-num" style={{ color: distNow < 1 ? "var(--alarm)" : "var(--ink)" }}>
            {percent(distNow)}
          </span>
          <span>from liquidation. {asset} is at {price(mark)}.</span>
        </div>
        <Gauge side={side} now={distNow} after={distAfter} exact={quote != null} />
        <table className="save-table mono">
          <thead>
            <tr>
              <th />
              <th>Now</th>
              <th>After{quote ? "" : " (estimate)"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Liquidation price</th>
              <td>{price(before)}</td>
              <td>{liqAfter == null ? "—" : price(liqAfter)}</td>
            </tr>
            <tr>
              <th>Price can move against you</th>
              <td>{percent(distNow)}</td>
              <td>{distAfter == null ? "—" : percent(distAfter)}</td>
            </tr>
            {summary.hoursLeft != null && distNow > 0 && (
              <tr>
                <th>Borrow fees alone take</th>
                <td>{duration(summary.hoursLeft)}</td>
                <td>{distAfter == null ? "—" : duration((summary.hoursLeft * distAfter) / distNow)}</td>
              </tr>
            )}
          </tbody>
        </table>
        {barely && !txid && (
          <p className="save-note">
            On a position this size, ${usd} barely moves it. One more point of room takes about {money(onePointUsd, 0)}
            {onePointUsd <= maxUsd ? (
              <>
                .{" "}
                <button type="button" className="save-hint" onClick={() => choose(String(onePointUsd))}>
                  Use {money(onePointUsd, 0)}
                </button>
              </>
            ) : (
              `, over the ${money(maxUsd, 0)} maximum.`
            )}
          </p>
        )}
      </section>

      {txid ? (
        <section className="card save-step">
          <h2>Sent</h2>
          <p>Confirming on-chain. This can take a few seconds.</p>
          <p className="save-links">
            <a className="btn" href={`https://solscan.io/tx/${txid}`} target="_blank" rel="noreferrer">
              View transaction
            </a>
          </p>
        </section>
      ) : (
        <>
          <section className="save-step">
            <h2>How much?</h2>
            <div className="save-chips">
              {chips.map((v) => (
                <button key={v} type="button" className={usd === v ? "chip chip-on" : "chip"} onClick={() => choose(String(v))}>
                  ${v}
                </button>
              ))}
              <label className="save-input">
                $
                <input type="text" inputMode="decimal" aria-label="Amount in dollars" value={amount} onChange={(e) => choose(e.target.value.replace(/[^0-9.]/g, ""))} />
              </label>
            </div>
            <p className="save-note">
              {summary.maxIsFromAlert ? `Your alert maximum is $${maxUsd}.` : `Up to $${maxUsd.toLocaleString("en-US")}.`} Paid in {summary.collateralToken}. Position size does not change.
            </p>
            {!quote && (
              <button type="button" className="save-primary" onClick={getQuote} disabled={!amountOk || busy != null}>
                {busy === "quote" ? "Checking with Jupiter…" : amountOk ? `Review $${usd} deposit` : `Enter up to $${maxUsd}`}
              </button>
            )}
          </section>

          {quote && (
            <section className="card save-step">
              <h2>
                Add {quote.depositAmountToken.toFixed(quote.collateralToken === "SOL" ? 4 : 2)} {quote.collateralToken}
              </h2>
              <ul className="save-checks">
                <li>Only adds collateral to this position. Size unchanged.</li>
                <li>The amount in the transaction matches what you asked for.</li>
                <li>Simulated on mainnet just now. Nothing has been sent.</li>
              </ul>

              {stale ? (
                <button type="button" className="save-primary" onClick={getQuote} disabled={busy != null}>
                  {busy === "quote" ? "Refreshing…" : "Quote expired. Refresh"}
                </button>
              ) : publicKey && !wrongWallet ? (
                <button type="button" className="save-primary" onClick={signAndSend} disabled={busy != null}>
                  {busy === "sign" ? "Waiting for your wallet…" : "Sign and send"}
                </button>
              ) : (
                <p className="save-note">{wrongWallet ? "" : `Connect wallet ${short(summary.owner)} below to sign.`}</p>
              )}
            </section>
          )}

          <section className="save-step save-wallet">
            {phantomLink && !publicKey && (
              <a className="btn save-primary" href={phantomLink}>
                Open in Phantom to sign
              </a>
            )}
            <WalletMultiButton />
            {wrongWallet && (
              <p className="save-error">
                Connected wallet {short(publicKey.toBase58())} doesn&apos;t own this position. Switch to {short(summary.owner)}.
              </p>
            )}
          </section>
        </>
      )}

      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

/** Market price and liquidation price on one line, to scale. Longs liquidate to the left of the
 * market, shorts to the right. The new level is dashed until a quote confirms it. */
function Gauge({ side, now, after, exact }: { side: 1 | 2; now: number; after: number | null; exact: boolean }) {
  const scale = Math.max(now, after ?? 0, 0.01) * 1.12;
  const at = (distance: number) => `${side === 1 ? 92 - (Math.max(distance, 0) / scale) * 84 : 8 + (Math.max(distance, 0) / scale) * 84}%`;
  return (
    <div className="gauge" role="img" aria-label={`Liquidation ${percent(now)} from the market now${after == null ? "" : `, ${percent(after)} after the deposit`}`}>
      <div className="gauge-line" />
      <div className="gauge-mark gauge-market" style={{ left: at(0) }}>
        <span>market</span>
      </div>
      <div className="gauge-mark gauge-now" style={{ left: at(now) }}>
        <span>liquidation</span>
      </div>
      {after != null && (
        <div className={`gauge-mark gauge-after${exact ? "" : " gauge-estimate"}`} style={{ left: at(after) }}>
          <span>after</span>
        </div>
      )}
    </div>
  );
}
