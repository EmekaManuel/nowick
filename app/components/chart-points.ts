import type { ReplayData } from "../../src/data/replay-data";
import type { ChartPoint } from "./PriceChart";

/** Same mapping the Replay page uses, so the landing-page demo and /replay always agree. */
export function toChartPoints(data: ReplayData): ChartPoint[] {
  return data.liqPricePath.map((p, i) => ({
    atMs: p.atMs,
    liqPriceUsd: p.liqPriceUsd,
    priceUsd: i === 0 ? data.chartStartPriceUsd : i === data.liqPricePath.length - 1 ? data.triggerPriceUsd : null,
    exact: p.exact && data.feePath[i].exact,
  }));
}
