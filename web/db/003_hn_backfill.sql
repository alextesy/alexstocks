BEGIN;
CREATE TABLE IF NOT EXISTS intelligence.hn_backfill (
  day date PRIMARY KEY,
  page integer NOT NULL DEFAULT 0 CHECK(page>=0),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  processed integer NOT NULL DEFAULT 0,
  last_error text,
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS hn_backfill_ready ON intelligence.hn_backfill(state,next_attempt_at,lease_until);
COMMIT;
