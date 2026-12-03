BEGIN;
CREATE TABLE IF NOT EXISTS intelligence.backfill_jobs (
  job_key text PRIMARY KEY,
  source text NOT NULL CHECK(source='sec'),
  symbol text NOT NULL,
  archive_file text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  processed integer,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK(start_date<=end_date)
);
CREATE INDEX IF NOT EXISTS backfill_ready ON intelligence.backfill_jobs(state,next_attempt_at,lease_until);
COMMIT;
