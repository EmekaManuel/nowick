-- The pitch-copy headline (PLAN.md): "Last week, [N] of [M] Jupiter liquidations happened
-- with the price within 2% of entry." price_move_pct is signed (entry vs trigger); we care
-- about its magnitude, not direction.
SELECT
  count(*) FILTER (WHERE abs(price_move_pct) <= 2) AS no_wick_liquidations,
  count(*) AS total_liquidations,
  round(
    100.0 * count(*) FILTER (WHERE abs(price_move_pct) <= 2) / greatest(count(*), 1),
    1
  ) AS pct_no_wick
FROM position_events
WHERE event_type = 'LiquidateFullPositionEvent'
  AND block_time >= now() - interval '7 days';
