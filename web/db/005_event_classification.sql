-- Explicitly apply and grant after branch integration testing. No historical backfill.
CREATE TABLE IF NOT EXISTS intelligence.event_decisions (
  source text NOT NULL, external_id text NOT NULL,
  content_hash text NOT NULL, model_version text NOT NULL, question_set_version text NOT NULL,
  state text NOT NULL CHECK (state IN ('running','complete','failed')),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  probabilities jsonb,
  input_tokens integer, output_tokens integer, estimated_cost_usd double precision,
  PRIMARY KEY(source,external_id,content_hash,model_version,question_set_version),
  FOREIGN KEY(source,external_id) REFERENCES intelligence.events(source,external_id)
);
CREATE INDEX IF NOT EXISTS event_decisions_complete_idx ON intelligence.event_decisions(source,external_id,finished_at DESC) WHERE state='complete';
CREATE TABLE IF NOT EXISTS intelligence.decision_budget (
  budget_date date PRIMARY KEY, calls integer NOT NULL CHECK(calls BETWEEN 0 AND 100)
);
-- GRANT SELECT, INSERT, UPDATE ON intelligence.event_decisions, intelligence.decision_budget TO alexstocks_pipeline;
