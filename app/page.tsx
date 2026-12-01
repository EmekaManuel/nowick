import Link from "next/link";
import { getHeadlineStat, getRecentLiquidations } from "../src/data/headline-data";
import { getReplayData } from "../src/data/replay-data";
import { PriceChart } from "./components/PriceChart";
import { toChartPoints } from "./components/chart-points";
import { ReplayForm, WatchForm } from "./components/HomeForms";

// A real liquidation (SOL long, 15 minutes, almost entirely inside the recorder's coverage so
// most of its path is exact). Falls back to omitting the window if the database doesn't have it.
const EXAMPLE_SIGNATURE = "yLJv5DnQowh3yBhnzt1QE9JNyPP8K3KVracvihqoNfme3pWNBato35EvAhyGKPHN6namErscECxgaHZSDKZbdJN";
const BOT_URL = "https://t.me/NowickSolanaBot";

function formatLife(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const h = minutes / 60;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} d`;
}

function timeAgo(ms: number): string {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export default async function HomePage() {
  const [stat, example, recent] = await Promise.all([
    getHeadlineStat().catch(() => null),
    getReplayData(EXAMPLE_SIGNATURE).catch(() => null),
    getRecentLiquidations(8).catch(() => []),
  ]);

  return (
    <main>
      <div className="wrap-wide">
        <section className="hero">
          <div>
            <div className="eyebrow" style={{ marginBottom: 20 }}>
              For Jupiter Perps traders
            </div>
            <h1 className="display">
              Jupiter Perps doesn&apos;t send margin calls. <em>We do.</em>
            </h1>
            <p className="lede" style={{ marginTop: 28 }}>
              Replay how a liquidation really happened. Watch your open positions. Add collateral in one tap before the next one fires — signed in your own wallet, never ours.
            </p>
            <div className="cta-row">
              <a className="btn btn-lg" href="#replay">
                Replay a liquidation
              </a>
              <a className="link-arrow" href={BOT_URL} target="_blank" rel="noreferrer">
                Get Telegram alerts →
              </a>
            </div>
          </div>

          {example && (
            <div className="window">
              <div className="window-bar">
                <div className="dots">
                  <span />
                  <span />
                  <span />
                </div>
                <span>
                  replay / {example.asset} {example.side === 1 ? "long" : "short"}
                </span>
                <span className="tag">Example</span>
              </div>
              <div className="window-body">
                <div className="window-title">
                  <span>Price vs. liquidation price</span>
                  <span className="mono" style={{ fontWeight: 400, color: "var(--muted)" }}>
                    real position
                  </span>
                </div>
                <PriceChart points={toChartPoints(example)} width={500} height={230} />
              </div>
              <div className="window-stats">
                <div>
                  <div className="k">price moved</div>
                  <div className="v">{Math.abs(example.priceMovePct).toFixed(2)}%</div>
                </div>
                <div>
                  <div className="k">open for</div>
                  <div className="v">{formatLife(Math.round((example.liquidatedAtMs - example.openedAtMs) / 60000))}</div>
                </div>
                <div>
                  <div className="k">collateral</div>
                  <div className="v">${example.originalCollateralUsd.toFixed(2)}</div>
                </div>
              </div>
            </div>
          )}
        </section>

        {stat && (
          <section className="cols" aria-label="Last 7 days of Jupiter liquidations">
            <div className="col">
              <div className="big-num">{stat.pctWithinTwo}%</div>
              <p>
                of Jupiter liquidations in the last 7 days happened within 2% of entry price ({stat.withinTwoPct.toLocaleString()} of {stat.totalLiquidations.toLocaleString()}). No wick, no crash.
              </p>
            </div>
            <div className="col">
              <div className="big-num">{stat.medianLifeHours != null ? formatLife(Math.round(stat.medianLifeHours * 60)) : "—"}</div>
              <p>median time a liquidated position had been open. {stat.pctUnderOneHour}% lasted under an hour; {stat.pctOverOneDay}% lasted over a day.</p>
            </div>
            <div className="col">
              <div className="big-num">{stat.medianBorrowFeePctOfCollateral != null ? `${stat.medianBorrowFeePctOfCollateral.toFixed(2)}%` : "—"}</div>
              <p>median borrow fee as a share of the collateral lost. Slow per hour — it only decides the outcome on positions held for days, which is what Watch tracks.</p>
            </div>
          </section>
        )}

        <section className="section" id="replay">
          <div className="cols" style={{ borderTop: "none" }}>
            <div className="col">
              <div className="eyebrow" style={{ marginBottom: 12 }}>
                01 · Replay
              </div>
              <h3>See exactly how it happened</h3>
              <p style={{ marginBottom: 20 }}>Paste a liquidated position or transaction. See price against your liquidation price, and a ledger of where every dollar of collateral went — price move versus fees.</p>
              <ReplayForm />
            </div>
            <div className="col" id="watch">
              <div className="eyebrow" style={{ marginBottom: 12 }}>
                02 · Watch
              </div>
              <h3>See it coming</h3>
              <p style={{ marginBottom: 20 }}>Paste a wallet. See each open position&apos;s hours left at current borrow rates, with a range from recent history.</p>
              <WatchForm />
            </div>
            <div className="col">
              <div className="eyebrow" style={{ marginBottom: 12 }}>
                03 · Save
              </div>
              <h3>Answer it in one tap</h3>
              <p style={{ marginBottom: 20 }}>An alert arrives with the exact top-up needed. Tap, review the new liquidation price, sign in your own wallet. No Wick never holds your funds.</p>
              <a className="btn btn-secondary" href={BOT_URL} target="_blank" rel="noreferrer">
                Open the Telegram bot
              </a>
            </div>
          </div>
        </section>

        {recent.length > 0 && (
          <section className="section" style={{ paddingTop: 0 }}>
            <h2 className="serif" style={{ fontSize: 34, letterSpacing: "-0.02em", fontWeight: 400, marginBottom: 6 }}>
              Recent liquidations
            </h2>
            <p style={{ color: "var(--muted)", marginBottom: 28, fontSize: 15 }}>Every one moved under 2% from entry. Click any to replay it.</p>
            <div className="table-head">
              <span>POSITION</span>
              <span>PRICE MOVED</span>
              <span>OPEN FOR</span>
              <span>COLLATERAL</span>
              <span />
            </div>
            {recent.map((r) => (
              <Link key={r.signature} href={`/replay/${r.signature}`} className="trow">
                <span className="strong">
                  <span className="dot" />
                  {r.asset} {r.side === 1 ? "long" : "short"} <span style={{ color: "var(--faint)", fontWeight: 400 }}>· {timeAgo(r.blockTimeMs)}</span>
                </span>
                <span className="num">{r.movePct.toFixed(2)}%</span>
                <span className="num">{formatLife(r.lifeMinutes)}</span>
                <span className="num">${r.collateralUsd.toFixed(2)}</span>
                <span className="go">Replay →</span>
              </Link>
            ))}
          </section>
        )}

        <section className="section" id="how" style={{ paddingTop: 0 }}>
          <div className="cols" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="col">
              <h2 className="serif" style={{ fontSize: 30, letterSpacing: "-0.02em", fontWeight: 400, marginBottom: 14 }}>
                How the math works
              </h2>
              <p>
                Two things move you toward liquidation: price, and fees. A borrow fee comes out of your collateral every hour; opening, closing and liquidation fees come out when they happen. Each dollar of fee moves your liquidation price toward the market by <span className="mono">entry ÷ size</span> dollars — exactly as far as a dollar of added collateral moves it back.
              </p>
              <p style={{ marginTop: 12 }}>At high leverage that distance is tiny, which is why most liquidations here happened on small moves. Borrow fees are the slow part, and the part No Wick tracks hour by hour.</p>
            </div>
            <div className="col">
              <h2 className="serif" style={{ fontSize: 30, letterSpacing: "-0.02em", fontWeight: 400, marginBottom: 14 }}>
                Exact, or labelled
              </h2>
              <p>Every fee, price and liquidation price comes from an on-chain event or account read. Where we don&apos;t have an hourly record, the line is dashed and marked estimated — and anchored so it still sums to the real on-chain total.</p>
              <p style={{ marginTop: 12 }}>To add collateral, No Wick builds the transaction, checks that it only adds collateral to your own position, simulates it, and shows you the new liquidation price. You sign it. It never holds your funds.</p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
