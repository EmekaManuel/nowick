#!/usr/bin/env bash
# Copy the local database to a hosted Postgres (Supabase etc.), slimmed down to fit a free tier:
# no raw_event / raw_account backups, only the liquidation events (the only rows any page reads;
# set ALL_EVENTS=1 to copy everything), and only the last 14 days of custody snapshots.
#
#   HOSTED_URL='postgresql://...' ./scripts/migrate-to-hosted.sh
#
# Use the provider's SESSION-mode connection string here (a plain COPY works there). Safe to
# re-run: events are upserted by their unique key; snapshots/subscriptions are only copied into
# empty tables.
set -euo pipefail

LOCAL_URL="${LOCAL_URL:-postgresql://$(whoami)@localhost:5432/nowick}"
EVENT_FILTER="WHERE event_type = 'LiquidateFullPositionEvent'"
[ "${ALL_EVENTS:-0}" = "1" ] && EVENT_FILTER=""
: "${HOSTED_URL:?set HOSTED_URL to the hosted Postgres connection string}"

cd "$(dirname "$0")/.."

echo "==> applying schema to hosted database"
psql "$HOSTED_URL" -v ON_ERROR_STOP=1 -q -f db/schema.sql

EVENT_COLS="signature, slot, block_time, event_type, position_pubkey, owner_pubkey, custody_pubkey, side, entry_price_usd, trigger_price_usd, size_usd, original_collateral_usd, position_fee_usd, funding_fee_usd, price_impact_fee_usd, liquidation_fee_usd, pnl_delta_usd, has_profit, price_move_pct, fee_share_of_collateral, position_open_time"

echo "==> position_events (this is the big one)"
# Stage then upsert, so re-running never duplicates rows.
{
  echo "CREATE TEMP TABLE _stage (LIKE position_events INCLUDING DEFAULTS);"
  echo "COPY _stage ($EVENT_COLS) FROM STDIN WITH (FORMAT csv);"
  psql "$LOCAL_URL" -v ON_ERROR_STOP=1 -q -c "\\copy (SELECT $EVENT_COLS FROM position_events $EVENT_FILTER) TO STDOUT WITH (FORMAT csv)"
  echo '\.'
  echo "INSERT INTO position_events ($EVENT_COLS, raw_event) SELECT $EVENT_COLS, NULL FROM _stage ON CONFLICT (signature, event_type, position_pubkey) DO NOTHING;"
} | psql "$HOSTED_URL" -v ON_ERROR_STOP=1 -q

echo "==> custody_snapshots (last 14 days)"
if [ "$(psql "$HOSTED_URL" -tA -c 'SELECT count(*) FROM custody_snapshots')" = "0" ]; then
  SNAP_COLS="taken_at, slot, custody_pubkey, mint, assets_owned, assets_locked, cumulative_interest_rate, funding_rate_state_raw, jump_rate_params_raw, oracle_price"
  psql "$LOCAL_URL" -v ON_ERROR_STOP=1 -q -c "\\copy (SELECT $SNAP_COLS FROM custody_snapshots WHERE taken_at > now() - interval '14 days') TO STDOUT WITH (FORMAT csv)" \
    | psql "$HOSTED_URL" -v ON_ERROR_STOP=1 -q -c "\\copy custody_snapshots ($SNAP_COLS) FROM STDIN WITH (FORMAT csv)"
else
  echo "    (hosted custody_snapshots already has rows — skipping)"
fi

echo "==> indexer cursors + Telegram subscriptions"
for t in "indexer_state:key, value" "watch_subscriptions:chat_id, wallet_address, threshold_hours, max_topup_usd, distance_pct" "alert_log:chat_id, position_pubkey, last_alerted_at"; do
  table="${t%%:*}"; cols="${t#*:}"
  if [ "$(psql "$HOSTED_URL" -tA -c "SELECT count(*) FROM $table")" = "0" ]; then
    psql "$LOCAL_URL" -v ON_ERROR_STOP=1 -q -c "\\copy (SELECT $cols FROM $table) TO STDOUT WITH (FORMAT csv)" \
      | psql "$HOSTED_URL" -v ON_ERROR_STOP=1 -q -c "\\copy $table ($cols) FROM STDIN WITH (FORMAT csv)"
  fi
done

echo "==> done"
psql "$HOSTED_URL" -c "SELECT (SELECT count(*) FROM position_events) AS events, (SELECT count(*) FROM position_events WHERE event_type='LiquidateFullPositionEvent') AS liquidations, (SELECT count(*) FROM custody_snapshots) AS snapshots, pg_size_pretty(pg_database_size(current_database())) AS size;"
