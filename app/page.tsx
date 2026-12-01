import { getHeadlineStat } from "../src/data/headline-data";
import { ReplayForm, WatchForm } from "./components/HomeForms";

export default async function HomePage() {
  const stat = await getHeadlineStat().catch(() => null);

  return (
    <main>
      <section className="wrap" style={{ paddingBottom: 0 }}>
        <h1 style={{ fontSize: 40, maxWidth: 640 }}>Jupiter Perps doesn&apos;t send margin calls.</h1>
        <p style={{ fontSize: 18, color: "var(--ink-soft)", marginTop: 20, maxWidth: 620 }}>
          An hourly borrow fee comes out of your collateral on SOL, ETH and BTC positions, so your liquidation price creeps toward the market even when nothing moves. No Wick is the margin call Jupiter doesn&apos;t send — with a button to answer it.
        </p>

        {stat && (
          <div className="stat-banner" style={{ marginTop: 32 }}>
            <span className="mono" style={{ fontSize: 30, fontWeight: 700 }}>
              {stat.pctNoWick}%
            </span>
            <span style={{ color: "var(--muted)", fontSize: 15 }}>
              of Jupiter liquidations in the last 7 days ({stat.noWickLiquidations} of {stat.totalLiquidations}) happened with price within 2% of entry. Not a crash — borrow fees did it quietly.
            </span>
          </div>
        )}
      </section>

      <section className="wrap">
        <div className="pillar-grid">
          <div className="card" id="replay">
            <span className="badge" style={{ marginBottom: 12 }}>
              Replay
            </span>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>See exactly how it happened</h2>
            <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 20 }}>Paste a liquidated position or transaction. See the chart Jupiter doesn&apos;t show you — price flat, liquidation line walking toward it — and a ledger of where every dollar of collateral went.</p>
            <ReplayForm />
          </div>

          <div className="card" id="watch">
            <span className="badge" style={{ marginBottom: 12 }}>
              Watch
            </span>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>See it coming</h2>
            <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 20 }}>Paste a wallet. See every open position&apos;s hours left at current borrow rates, before it&apos;s a problem.</p>
            <WatchForm />
          </div>

          <div className="card">
            <span className="badge" style={{ marginBottom: 12 }}>
              Save
            </span>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Answer it in one tap</h2>
            <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 20 }}>
              An alert arrives with the exact top-up needed. Tap, review the new liquidation price, sign in your own wallet. No Wick never holds your funds — opened from a Watch row or a Telegram alert.
            </p>
            <a className="btn btn-secondary" href="https://t.me/NowickSolanaBot" target="_blank" rel="noreferrer">
              Open the bot
            </a>
          </div>
        </div>
      </section>

      <section className="wrap">
        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 20 }}>
          <div>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Get alerted before it happens</h2>
            <p style={{ color: "var(--muted)", fontSize: 14, maxWidth: 440 }}>
              Message <span className="mono">@NowickSolanaBot</span> on Telegram: <span className="mono">/watch &lt;wallet&gt; &lt;threshold hours&gt; &lt;max top-up $&gt;</span>. It alerts you here, with the exact top-up and a link to sign.
            </p>
          </div>
          <a className="btn" href="https://t.me/NowickSolanaBot" target="_blank" rel="noreferrer">
            Message the bot
          </a>
        </div>
      </section>

      <section className="wrap">
        <h2 style={{ fontSize: 18, marginBottom: 16 }}>The math</h2>
        <div style={{ color: "var(--muted)", fontSize: 15, display: "flex", flexDirection: "column", gap: 10 }}>
          <p>Every hour, a borrow fee comes out of your collateral. Every dollar of that fee moves your liquidation price toward the market by <span className="mono">entry ÷ size</span> dollars — the same way a dollar of added collateral moves it back.</p>
          <p>Hold a position for days without a top-up, and the fee adds up even if price never moves. Eventually the liquidation price reaches the market on its own. That&apos;s a no-wick liquidation: no spike, no crash — just time and fees.</p>
        </div>
      </section>
    </main>
  );
}
