// The mark: a flat price line with a single candle body crossing it — no wick extending
// beyond the body. That absence is the whole product thesis: price went flat, there was no
// spike, and you still got liquidated. Used standalone (nav) and composed with the wordmark.
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <line x1="4" y1="16" x2="28" y2="16" stroke="var(--border-strong)" strokeWidth="1.75" />
      <rect x="14" y="8.5" width="4" height="15" rx="2" fill="var(--alarm)" />
    </svg>
  );
}

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <span className="brand">
      <Mark size={size} />
      No Wick
    </span>
  );
}
