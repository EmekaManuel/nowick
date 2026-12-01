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

-- Liquidation / increase / decrease events, decoded from CPI logs by the indexer (phase 1).
CREATE TABLE IF NOT EXISTS position_events (
  id               BIGSERIAL PRIMARY KEY,
  signature        TEXT NOT NULL UNIQUE,
  slot             BIGINT NOT NULL,
  block_time       TIMESTAMPTZ,
  event_type       TEXT NOT NULL, -- IncreasePosition | DecreasePosition | LiquidateFullPosition | ...
  position_pubkey  TEXT,
  owner_pubkey     TEXT,
  custody_pubkey   TEXT,
  raw_event        JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_position_events_position
  ON position_events (position_pubkey, block_time);
