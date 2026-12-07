-- No Wick recorder schema.
-- One row per (custody, snapshot time). Append-only; never updated in place.

CREATE TABLE IF NOT EXISTS custody_snapshots (
  id                 BIGSERIAL PRIMARY KEY,
  taken_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  slot               BIGINT NOT NULL,
  custody_pubkey     TEXT NOT NULL,
  mint               TEXT,
  -- raw decoded account fields, kept as text/numeric to preserve full precision (u64/u128 as BN)
  assets_owned       NUMERIC,
  assets_locked       NUMERIC,
  cumulative_interest_rate NUMERIC,
  hourly_funding_bps NUMERIC,
  funding_rate_state_raw JSONB,
  jump_rate_params_raw   JSONB,
  oracle_price       NUMERIC,
  oracle_price_raw   JSONB,
  raw_account        JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custody_snapshots_custody_time
  ON custody_snapshots (custody_pubkey, taken_at);

-- Liquidation / increase / decrease events, decoded from self-CPI events by the indexer (phase 1).
-- A single transaction can carry more than one relevant event, so the unique key is the triple,
-- not the signature alone.
CREATE TABLE IF NOT EXISTS position_events (
  id                     BIGSERIAL PRIMARY KEY,
  signature              TEXT NOT NULL,
  slot                   BIGINT NOT NULL,
  block_time             TIMESTAMPTZ,
  event_type             TEXT NOT NULL, -- IncreasePositionEvent | DecreasePositionEvent | LiquidateFullPositionEvent | Instant* variants
  position_pubkey        TEXT,
  owner_pubkey            TEXT,
  custody_pubkey         TEXT,
  side                   SMALLINT,
  -- USD fields (micro-USD integers as recorded on-chain; divide by 1e6 for display). positionPrice
  -- is entry price, price is current/trigger price — see docs/CHAIN.md "LiquidateFullPositionEvent decode".
  entry_price_usd        NUMERIC,
  trigger_price_usd      NUMERIC,
  size_usd               NUMERIC,
  original_collateral_usd NUMERIC,
  position_fee_usd       NUMERIC,
  funding_fee_usd        NUMERIC,
  price_impact_fee_usd   NUMERIC,
  liquidation_fee_usd    NUMERIC,
  pnl_delta_usd          NUMERIC,
  has_profit             BOOLEAN,
  -- derived, liquidation rows only
  price_move_pct         NUMERIC, -- (entry - trigger) / entry * 100, signed
  fee_share_of_collateral NUMERIC, -- (position_fee + funding_fee + liquidation_fee) / original_collateral
  raw_event              JSONB NOT NULL,
  UNIQUE (signature, event_type, position_pubkey)
);

CREATE INDEX IF NOT EXISTS idx_position_events_position
  ON position_events (position_pubkey, block_time);
CREATE INDEX IF NOT EXISTS idx_position_events_liquidations
  ON position_events (event_type, block_time) WHERE event_type = 'LiquidateFullPositionEvent';

-- Resumable cursor for the backward-scanning indexer, so a restart doesn't rescan from the tip.
CREATE TABLE IF NOT EXISTS indexer_state (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phase 4: Telegram watch subscriptions. One row per (chat, wallet) a user has linked.
CREATE TABLE IF NOT EXISTS watch_subscriptions (
  id              BIGSERIAL PRIMARY KEY,
  chat_id         BIGINT NOT NULL,
  wallet_address  TEXT NOT NULL,
  threshold_hours NUMERIC NOT NULL DEFAULT 6,
  max_topup_usd   NUMERIC NOT NULL DEFAULT 50,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chat_id, wallet_address)
);

-- Dedup/cooldown for alerts: one row per (chat, position), updated on each send.
CREATE TABLE IF NOT EXISTS alert_log (
  chat_id          BIGINT NOT NULL,
  position_pubkey  TEXT NOT NULL,
  last_alerted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, position_pubkey)
);

-- Resumable Telegram getUpdates offset, mirrors indexer_state's role.
CREATE TABLE IF NOT EXISTS telegram_state (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Hosting migration (idempotent; safe to re-run) ----
-- raw_* columns are debugging backups nothing reads; hosted deployments don't store them.
ALTER TABLE position_events ALTER COLUMN raw_event DROP NOT NULL;
ALTER TABLE custody_snapshots ALTER COLUMN raw_account DROP NOT NULL;

-- The open time of the *current* trade cycle (a Position account is reused across cycles, so this
-- can't be inferred from event history). Previously only reachable via raw_event, whose encoding
-- differs by indexer version (hex vs decimal) — now a typed column.
ALTER TABLE position_events ADD COLUMN IF NOT EXISTS position_open_time TIMESTAMPTZ;

UPDATE position_events
SET position_open_time = to_timestamp(
  CASE WHEN length(raw_event->>'positionOpenTime') = 10
       THEN (raw_event->>'positionOpenTime')::bigint
       ELSE ('x' || lpad(raw_event->>'positionOpenTime', 8, '0'))::bit(32)::bigint END)
WHERE position_open_time IS NULL
  AND raw_event IS NOT NULL
  AND raw_event->>'positionOpenTime' IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_custody_snapshots_taken_at ON custody_snapshots (taken_at);

-- ---- Price-distance alerts ----
-- Warn when the market is within this percentage of the liquidation price; 0 turns it off.
ALTER TABLE watch_subscriptions ADD COLUMN IF NOT EXISTS distance_pct NUMERIC NOT NULL DEFAULT 0.5;

CREATE TABLE IF NOT EXISTS price_alert_log (
  chat_id          BIGINT NOT NULL,
  position_pubkey  TEXT NOT NULL,
  distance_pct     NUMERIC NOT NULL,
  last_alerted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, position_pubkey)
);

-- Guided Telegram setup: the step each chat is on (paste wallet -> price warning -> top-up limit).
-- Also created on first use by src/jobs/telegram.ts, so a deploy needs no separate migration.
CREATE TABLE IF NOT EXISTS telegram_chat_state (
  chat_id      BIGINT PRIMARY KEY,
  step         TEXT,
  wallet       TEXT,
  distance_pct NUMERIC,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
