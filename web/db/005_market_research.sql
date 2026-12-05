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
  SELECT '# Market research playbook

## Objective
Find concrete, ticker-specific developments worth a closer look. Favor stories the reader can verify from the supplied snapshot.

## What earns a highlight
- Prioritize identifiable developments such as a new disclosure, an updated company outlook, a regulatory decision, or a reported change with concrete details.
- Explain what changed and why it matters to this ticker. High link counts can surface a candidate, but they do not establish significance.
- Prefer primary evidence and independently reported details. Syndication, reposts, and commentary pointing to one source are one underlying signal.
- Skip generic market commentary, promotion, ambiguous ticker matches, recycled news, and claims that the title alone cannot support. Return zero highlights when appropriate.

## How to write a decision
- State the narrowest claim the evidence supports. Attribute reported or disputed claims and distinguish an announced plan from a completed event.
- Cite the specific items supporting each highlight. If the snapshot cannot verify an important detail, mark it as uncertain or leave it out.
- Record why each candidate was selected or skipped. Use concrete reasons such as weak ticker relevance, duplicate coverage, or a material disclosure.
- Ask one observable follow-up question, such as whether a filing confirms a reported change. Avoid forecasts and assumptions about why a price moved.

## How to learn from outcomes
- Compare original decisions with later coverage and review candidates that were passed over. Quiet follow-up coverage alone does not make a highlight wrong.
- Propose one testable edit at a time. Tie it to dated examples and explain which useful stories the edit might suppress.'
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
ALTER TABLE intelligence.research_runs ADD COLUMN IF NOT EXISTS decision_log jsonb;
ALTER TABLE intelligence.research_runs ADD COLUMN IF NOT EXISTS harness text NOT NULL DEFAULT 'pydantic-ai';
ALTER TABLE intelligence.research_playbooks ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE intelligence.research_playbooks ADD COLUMN IF NOT EXISTS harness text;
COMMIT;
