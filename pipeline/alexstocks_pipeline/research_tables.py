"""SQLAlchemy Core mappings for the research workflow."""
from sqlalchemy import BigInteger, Boolean, Column, Date, DateTime, Integer, Table, Text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

from .storage import metadata

playbooks = Table(
    "research_playbooks", metadata,
    Column("id", BigInteger, primary_key=True),
    Column("parent_id", BigInteger),
    Column("markdown", Text),
    Column("rationale", Text),
    Column("review_date", Date),
    Column("model", Text),
    Column("harness", Text),
)
pointer = Table(
    "research_playbook_pointer", metadata,
    Column("singleton", Boolean, primary_key=True),
    Column("playbook_id", BigInteger),
)
runs = Table(
    "research_runs", metadata,
    Column("run_date", Date, primary_key=True),
    Column("cutoff", DateTime(timezone=True)),
    Column("playbook_id", BigInteger),
    Column("model", Text),
    Column("harness", Text),
    Column("candidates", JSONB),
    Column("decision_log", JSONB),
)
highlights = Table(
    "research_highlights", metadata,
    Column("run_date", Date, primary_key=True),
    Column("symbol", Text, primary_key=True),
    Column("finding", JSONB),
)
replay_cases = Table(
    "research_replay_cases", metadata,
    Column("run_date", Date, primary_key=True),
    Column("expected_symbols", ARRAY(Text)),
)
evaluations = Table(
    "research_playbook_evaluations", metadata,
    Column("playbook_id", BigInteger, primary_key=True),
    Column("results", JSONB),
    Column("promoted", Boolean),
)

followups = Table(
    "research_followups", metadata,
    Column("run_date", Date, primary_key=True),
    Column("symbol", Text, primary_key=True),
    Column("horizon_days", Integer, primary_key=True),
    Column("observed_at", DateTime(timezone=True)),
    Column("evidence", JSONB),
)
