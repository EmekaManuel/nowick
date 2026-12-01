"use client";

import { useMemo, useState } from "react";

// Design per PLAN.md: a statement and a notice, not a trading terminal. Neutral greys, one
// alarm colour for the liquidation line, monospaced figures, no gradients, no hero section.
// Price is a neutral backdrop series (not a categorical hue); liquidation price is the one
// reserved status/alarm color. Validated with the dataviz skill's contrast check, not eyeballed
// (the skill's chroma-floor check is scoped to categorical palettes and doesn't apply to a
// neutral/status pair like this one).
const PRICE_COLOR = "#6b6b6b";
const LIQ_COLOR = "#c0272d";
const GRID_COLOR = "#e7e5e2";
const TEXT_COLOR = "#6b6b6b";

export interface ChartPoint {
  atMs: number;
  priceUsd: number | null;
  liqPriceUsd: number;
  exact: boolean;
}

export function PriceChart({ points, width = 760, height = 280 }: { points: ChartPoint[]; width?: number; height?: number }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pad = { top: 20, right: 16, bottom: 28, left: 64 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const clampLabelY = (py: number) => Math.min(Math.max(py - 6, pad.top + 10), pad.top + innerH - 4);

  const { minMs, maxMs, minPrice, maxPrice } = useMemo(() => {
    const allPrices = points.flatMap((p) => [p.liqPriceUsd, p.priceUsd ?? p.liqPriceUsd]);
    const min = Math.min(...allPrices);
    const max = Math.max(...allPrices);
    const margin = (max - min) * 0.1 || max * 0.01 || 1;
    return {
      minMs: points[0]?.atMs ?? 0,
      maxMs: points[points.length - 1]?.atMs ?? 1,
      minPrice: min - margin,
      maxPrice: max + margin,
    };
  }, [points]);

  const x = (ms: number) => pad.left + ((ms - minMs) / Math.max(maxMs - minMs, 1)) * innerW;
  const y = (price: number) => pad.top + innerH - ((price - minPrice) / Math.max(maxPrice - minPrice, 1e-9)) * innerH;

  function pathFor(getValue: (p: ChartPoint) => number | null): { d: string; dashed: boolean }[] {
    const segments: { d: string; dashed: boolean }[] = [];
    let current: string[] = [];
    let currentDashed = points[0] ? !points[0].exact : false;

    for (const p of points) {
      const v = getValue(p);
      if (v == null) continue;
      const dashed = !p.exact;
      if (dashed !== currentDashed && current.length > 0) {
        segments.push({ d: current.join(" "), dashed: currentDashed });
        current = [`M ${x(p.atMs)} ${y(v)}`];
      } else {
        current.push(`${current.length === 0 ? "M" : "L"} ${x(p.atMs)} ${y(v)}`);
      }
      currentDashed = dashed;
    }
    if (current.length > 0) segments.push({ d: current.join(" "), dashed: currentDashed });
    return segments;
  }

  const liqSegments = pathFor((p) => p.liqPriceUsd);
  const priceSegments = pathFor((p) => p.priceUsd);
  const lastPoint = points[points.length - 1];
  const hovered = hoverIdx != null ? points[hoverIdx] : null;

  function handleMove(evt: React.PointerEvent<SVGRectElement>) {
    // currentTarget is the transparent plot-area <rect>, so its bounding box already starts at
    // the plot's left edge — the fraction across it maps straight onto the time axis, at any
    // rendered size (the svg scales via viewBox).
    const rect = evt.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (evt.clientX - rect.left) / rect.width));
    const ms = minMs + frac * (maxMs - minMs);
    let closest = 0;
    let closestDist = Infinity;
    points.forEach((p, i) => {
      const d = Math.abs(p.atMs - ms);
      if (d < closestDist) {
        closestDist = d;
        closest = i;
      }
    });
    setHoverIdx(closest);
  }

  const yTicks = [minPrice, minPrice + (maxPrice - minPrice) / 2, maxPrice];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      style={{ display: "block", height: "auto", maxWidth: width, userSelect: "none", fontFamily: "var(--font-mono, monospace)", fontSize: 12 }}
      role="img"
      aria-label="Price and liquidation price over time"
    >
      {yTicks.map((t, i) => (
        <g key={i}>
          <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={GRID_COLOR} strokeWidth={1} />
          <text x={pad.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fill={TEXT_COLOR}>
            {t.toLocaleString(undefined, { maximumFractionDigits: t < 10 ? 4 : 2 })}
          </text>
        </g>
      ))}

      {priceSegments.map((seg, i) => (
        <path key={`price-${i}`} d={seg.d} fill="none" stroke={PRICE_COLOR} strokeWidth={2} strokeDasharray={seg.dashed ? "4 4" : undefined} strokeLinecap="round" />
      ))}
      {liqSegments.map((seg, i) => (
        <path key={`liq-${i}`} d={seg.d} fill="none" stroke={LIQ_COLOR} strokeWidth={2} strokeDasharray={seg.dashed ? "4 4" : undefined} strokeLinecap="round" />
      ))}

      {/* meeting point — where liquidation fired */}
      <circle cx={x(lastPoint.atMs)} cy={y(lastPoint.liqPriceUsd)} r={4} fill={LIQ_COLOR} />

      {/* direct labels instead of a boxed legend, per PLAN.md's minimal design — placed at
          each line's own first point, not a fixed corner, so a label never sits far from the
          line it names (caught by actually rendering this and looking at it: a 2-point chart
          with lines starting far apart put "liquidation price" nowhere near its line). */}
      {points[0]?.priceUsd != null && (
        <text x={pad.left + 6} y={clampLabelY(y(points[0].priceUsd))} fill={PRICE_COLOR}>
          price
        </text>
      )}
      <text x={pad.left + 6} y={clampLabelY(y(points[0].liqPriceUsd)) + (points[0]?.priceUsd != null && Math.abs(y(points[0].priceUsd) - y(points[0].liqPriceUsd)) < 14 ? 14 : 0)} fill={LIQ_COLOR}>
        liquidation price
      </text>

      {hovered && (
        <g>
          <line x1={x(hovered.atMs)} x2={x(hovered.atMs)} y1={pad.top} y2={pad.top + innerH} stroke={GRID_COLOR} strokeWidth={1} />
          <circle cx={x(hovered.atMs)} cy={y(hovered.liqPriceUsd)} r={3} fill={LIQ_COLOR} />
          {hovered.priceUsd != null && <circle cx={x(hovered.atMs)} cy={y(hovered.priceUsd)} r={3} fill={PRICE_COLOR} />}
        </g>
      )}

      <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" onPointerMove={handleMove} onPointerLeave={() => setHoverIdx(null)} />

      {hovered && (
        <foreignObject x={Math.min(x(hovered.atMs) + 8, width - 160)} y={pad.top} width={150} height={60}>
          <div
            style={{
              borderRadius: 6,
              border: "1px solid var(--border-strong, #d4d1cc)",
              background: "var(--surface, #fff)",
              padding: "6px 8px",
              fontSize: 11,
              fontFamily: "var(--font-mono, monospace)",
              color: "var(--ink-soft, #3f3f3f)",
              boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
            }}
          >
            <div>{new Date(hovered.atMs).toLocaleString()}</div>
            {hovered.priceUsd != null && <div style={{ color: PRICE_COLOR }}>price: {hovered.priceUsd.toFixed(4)}</div>}
            <div style={{ color: LIQ_COLOR }}>
              liq: {hovered.liqPriceUsd.toFixed(4)} {!hovered.exact && "(estimated)"}
            </div>
          </div>
        </foreignObject>
      )}
    </svg>
  );
}
