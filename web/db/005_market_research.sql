BEGIN;
CREATE TABLE IF NOT EXISTS intelligence.research_playbooks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id bigint REFERENCES intelligence.research_playbooks,
  markdown text NOT NULL CHECK (length(markdown) BETWEEN 1 AND 5000),
  rationale text NOT NULL,
  review_date date UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS intelligence.research_playbook_pointer (
  singleton boolean PRIMARY KEY CHECK (singleton),
  playbook_id bigint NOT NULL REFERENCES intelligence.research_playbooks
);
WITH seed AS (
  INSERT INTO intelligence.research_playbooks (markdown, rationale)
  SELECT '# Research playbook
- Highlight an unusual, concrete development with direct ticker relevance.
- Prefer primary sources. Treat multiple repeats of one claim as one source.
- Explain why the development matters and name an observable follow-up.'
  , 'Initial research playbook'
  WHERE NOT EXISTS (SELECT 1 FROM intelligence.research_playbooks)
  RETURNING id
)
INSERT INTO intelligence.research_playbook_pointer
SELECT true, id FROM seed ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS intelligence.research_runs (
  run_date date PRIMARY KEY,
  cutoff timestamptz NOT NULL,
  playbook_id bigint NOT NULL REFERENCES intelligence.research_playbooks,
  model text NOT NULL,
  candidates jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS intelligence.research_highlights (
  run_date date NOT NULL REFERENCES intelligence.research_runs,
  symbol text NOT NULL,
  finding jsonb NOT NULL,
  PRIMARY KEY (run_date, symbol)
);
CREATE TABLE IF NOT EXISTS intelligence.research_followups (
  run_date date NOT NULL,
  symbol text NOT NULL,
  horizon_days integer NOT NULL CHECK (horizon_days IN (1,5,20)),
  observed_at timestamptz NOT NULL,
  evidence jsonb NOT NULL,
  PRIMARY KEY (run_date, symbol, horizon_days),
  FOREIGN KEY (run_date, symbol) REFERENCES intelligence.research_highlights
);

-- Populate with independently labeled dates excluded from weekly review inputs.
CREATE TABLE IF NOT EXISTS intelligence.research_replay_cases (
  run_date date PRIMARY KEY REFERENCES intelligence.research_runs,
  expected_symbols text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS intelligence.research_playbook_evaluations (
  playbook_id bigint PRIMARY KEY REFERENCES intelligence.research_playbooks,
  results jsonb NOT NULL,
  promoted boolean NOT NULL,
  evaluated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE intelligence.research_runs ADD COLUMN IF NOT EXISTS harness text NOT NULL DEFAULT 'pydantic-ai';
ALTER TABLE intelligence.research_playbooks ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE intelligence.research_playbooks ADD COLUMN IF NOT EXISTS harness text;
COMMIT;
