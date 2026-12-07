import Link from "next/link";
import { getHeadlineStat, getRecentLiquidations } from "../src/data/headline-data";
import { getReplayData } from "../src/data/replay-data";
import { PriceChart } from "./components/PriceChart";
import { toChartPoints } from "./components/chart-points";
import { HeroActions } from "./components/ActionModals";

// A real SOL long, open for 15 minutes. If it can't be read, the hero shows the alert card alone.
const EXAMPLE_SIGNATURE = "yLJv5DnQowh3yBhnzt1QE9JNyPP8K3KVracvihqoNfme3pWNBato35EvAhyGKPHN6namErscECxgaHZSDKZbdJN";

// Re-rendered at most every 10 minutes; each render reads the example from Helius.
export const revalidate = 600;

function formatLife(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  const h = minutes / 60;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} d`;
}

function timeAgo(ms: number): string {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export default async function HomePage() {
  const [stat, example, recent] = await Promise.all([
    getHeadlineStat().catch(() => null),
    getReplayData(EXAMPLE_SIGNATURE).catch(() => null),
    getRecentLiquidations(8).catch(() => []),
  ]);

  return (
    <main className="home">
      {/* ---------- Hero ---------- */}
      <section className="h-hero">
        <div className="h-grid-bg" aria-hidden />
        <div className="h-container h-hero-inner">
          <div className="h-hero-copy">
            <span className="h-pill">
              <span className="h-live-dot" /> Live on Solana mainnet · for Jupiter Perps traders
            </span>
            <h1 className="h-display">
              Jupiter Perps doesn&apos;t send margin calls.
              <span className="h-accent"> We do.</span>
            </h1>
            <p className="h-lede">
              See exactly why a position was liquidated. Get a Telegram warning before the next one. Add collateral from the message, signed in your own wallet.
            </p>
            <HeroActions />
            <ul className="h-trust">
              <li>Never holds your funds</li>
              <li>Every number from the chain</li>
              <li>Open source</li>
            </ul>
          </div>

          <div className="h-hero-visual">
            {example && (
              <div className="h-window">
                <div className="h-window-bar">
                  <span className="h-dots">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="h-window-title mono">
                    replay / {example.asset} {example.side === 1 ? "long" : "short"}
                  </span>
                  <span className="h-tag">Real position</span>
                </div>
                <div className="h-window-body">
                  <PriceChart points={toChartPoints(example)} width={520} height={220} />
                </div>
                <div className="h-window-stats">
                  <div>
                    <span className="k">Price moved</span>
                    <span className="v mono">{Math.abs(example.priceMovePct).toFixed(2)}%</span>
                  </div>
                  <div>
                    <span className="k">Open for</span>
                    <span className="v mono">{formatLife(Math.round((example.liquidatedAtMs - example.openedAtMs) / 60000))}</span>
                  </div>
                  <div>
                    <span className="k">Collateral</span>
                    <span className="v mono">${example.originalCollateralUsd.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            )}

            <div className={`h-alert ${example ? "" : "h-alert-solo"}`} aria-label="Example Telegram alert">
              <div className="h-alert-head">
                <span className="h-alert-avatar">N</span>
                <div>
                  <div className="h-alert-name">No Wick</div>
                  <div className="h-alert-sub">Example alert</div>
                </div>
              </div>
              <div className="h-alert-body">
                <b>Price alert</b> · SOL long
                <br />
                <b className="h-alarm">0.43% from liquidation</b>
                <br />
                <span className="h-alert-faint">Suggested top-up within your cap</span>
                <br />
                <b>$50 top-up</b>
              </div>
              <div className="h-alert-button">Review $50 top-up</div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Live numbers ---------- */}
      {stat && (
        <section className="h-container h-stats" aria-label="Last 7 days of Jupiter liquidations">
          <div className="h-stats-head">
            <span className="h-eyebrow">
              <span className="h-live-dot" /> Last 7 days, read from the chain
            </span>
          </div>
          <div className="h-stats-grid">
            <div className="h-stat">
              <div className="h-stat-num">{stat.pctWithinTwo}%</div>
              <p>
                of Jupiter liquidations happened within 2% of entry price ({stat.withinTwoPct.toLocaleString()} of {stat.totalLiquidations.toLocaleString()}). No wick, no crash.
              </p>
            </div>
            <div className="h-stat">
              <div className="h-stat-num">{stat.medianLifeHours != null ? formatLife(Math.round(stat.medianLifeHours * 60)) : "—"}</div>
              <p>
                median time a liquidated position had been open. {stat.pctUnderOneHour}% lasted under an hour; {stat.pctOverOneDay}% lasted over a day.
              </p>
            </div>
            <div className="h-stat">
              <div className="h-stat-num">{stat.medianBorrowFeePctOfCollateral != null ? `${stat.medianBorrowFeePctOfCollateral.toFixed(2)}%` : "—"}</div>
              <p>
                median borrow fee charged at liquidation, as a share of the collateral left. It covers the time since the position was last changed. Borrow fees matter most on positions held for days, which is what Watch tracks.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ---------- Three steps ---------- */}
      <section className="h-container h-section">
        <span className="h-eyebrow">How it works</span>
        <h2 className="h-h2">Understand it. See it coming. Fix it in one tap.</h2>
        <div className="h-steps">
          <div className="h-step">
            <span className="h-step-num">01</span>
            <h3>Replay</h3>
            <p>Paste a liquidated position or transaction. See the price against your liquidation price, and where every dollar of collateral went.</p>
            <div className="h-step-visual mono">
              <div><span>Position fees</span><span className="h-alarm">−$4.03</span></div>
              <div><span>Liquidation fee</span><span className="h-alarm">−$6.70</span></div>
              <div><span>Price move</span><span className="h-alarm">−$6.85</span></div>
              <div className="h-step-strong"><span>Smallest top-up that survives</span><span>$5</span></div>
            </div>
          </div>
          <div className="h-step">
            <span className="h-step-num">02</span>
            <h3>Watch</h3>
            <p>Paste a wallet, or send it to the Telegram bot. We check every minute and warn when the price closes in or borrow fees are about to.</p>
            <div className="h-step-visual">
              <div className="h-meter">
                <div className="h-meter-fill" />
              </div>
              <div className="h-meter-labels mono">
                <span>liquidation</span>
                <span className="h-alarm">0.43% away</span>
                <span>mark</span>
              </div>
            </div>
          </div>
          <div className="h-step">
            <span className="h-step-num">03</span>
            <h3>Save</h3>
            <p>The alert links to one transaction: add collateral to your own position. We check every instruction and simulate it before you sign.</p>
            <div className="h-step-visual">
              <div className="h-sign">
                <div className="mono h-sign-row"><span>Liquidation price</span><span>$5.83 → $4.13</span></div>
                <div className="h-sign-btn">Sign in your wallet</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Recent liquidations ---------- */}
      {recent.length > 0 && (
        <section className="h-container h-section" id="recent">
          <div className="h-section-head">
            <div>
              <span className="h-eyebrow">
                <span className="h-live-dot" /> Updated every 10 minutes
              </span>
              <h2 className="h-h2">Recent liquidations</h2>
              <p className="h-sub">Every one moved under 2% from entry. Click any to replay it.</p>
            </div>
          </div>
          <div className="h-table">
            <div className="h-tr h-th mono">
              <span>Position</span>
              <span>Price moved</span>
              <span>Open for</span>
              <span>Collateral</span>
              <span />
            </div>
            {recent.map((r) => (
              <Link key={r.signature} href={`/replay/${r.signature}`} className="h-tr">
                <span className="h-pos">
                  <span className={`h-asset h-asset-${r.asset.toLowerCase()}`}>{r.asset}</span>
                  <span>
                    {r.side === 1 ? "Long" : "Short"}
                    <span className="h-faint"> · {timeAgo(r.blockTimeMs)}</span>
                  </span>
                </span>
                <span className="mono h-alarm">{r.movePct.toFixed(2)}%</span>
                <span className="mono">{formatLife(r.lifeMinutes)}</span>
                <span className="mono">${r.collateralUsd.toFixed(2)}</span>
                <span className="h-go">Replay →</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ---------- The math ---------- */}
      <section className="h-container h-section" id="how">
        <div className="h-math">
          <div>
            <span className="h-eyebrow">The math</span>
            <h2 className="h-h2">Two things move you toward liquidation: price, and fees.</h2>
            <p className="h-sub">
              A borrow fee comes out of your collateral every hour; opening, closing and liquidation fees come out when they happen. Each dollar of fee moves your liquidation price toward the market by entry ÷ size dollars, exactly as far as a dollar of added collateral moves it back. At high leverage that distance is tiny, which is why most liquidations here happened on small moves.
            </p>
            <p className="h-sub">
              Every fee, price and liquidation price comes from an on-chain event or account read. Where we don&apos;t have an hourly record, the line is dashed and marked estimated, and anchored so it still sums to the real on-chain total.
            </p>
          </div>
          <div className="h-code mono">
            <div className="h-code-bar">liquidation-math.ts</div>
            <pre>
              <span className="c">{"// reproduces 5,663 real liquidations,\n// median error 0.0092%\n"}</span>
              {"maxLoss  = size / maxLeverage\n         + positionFee + borrowFee\n\n"}
              {"liqPrice = entry ∓ |collateral − maxLoss|\n           × entry / size"}
            </pre>
          </div>
        </div>
      </section>

      {/* ---------- Closing CTA ---------- */}
      <section className="h-container">
        <div className="h-cta">
          <h2>Don&apos;t find out from the liquidation.</h2>
          <p>Send your wallet to the bot. It checks every minute, for free.</p>
          <div className="h-cta-row">
            <a className="btn btn-lg h-btn-invert" href="https://t.me/NowickSolanaBot" target="_blank" rel="noreferrer">
              Get Telegram alerts
            </a>
            <a className="btn btn-lg h-btn-ghost" href="https://github.com/EmekaManuel/nowick" target="_blank" rel="noreferrer">
              View the source
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
