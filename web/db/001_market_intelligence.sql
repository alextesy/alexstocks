BEGIN;
CREATE SCHEMA IF NOT EXISTS intelligence;
CREATE TABLE IF NOT EXISTS intelligence.events (
  source text NOT NULL CHECK (source IN ('sec','hacker-news','reddit','news')),
  external_id text NOT NULL,
  canonical_url text NOT NULL,
  published_at timestamptz NOT NULL,
  title text NOT NULL,
  symbols text[] NOT NULL DEFAULT '{}',
  metadata jsonb NOT NULL DEFAULT '{}',
  ingested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, external_id)
);
CREATE INDEX IF NOT EXISTS events_published_idx ON intelligence.events (published_at DESC);
CREATE INDEX IF NOT EXISTS events_symbols_idx ON intelligence.events USING gin(symbols);
CREATE TABLE IF NOT EXISTS intelligence.source_status (
  source text PRIMARY KEY,
  lease_token uuid,
  lease_until timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_count integer,
  last_error text
);
COMMIT;
