"""Daily research workflow. Model outputs propose changes and the worker owns persistence."""
import json
from datetime import datetime, timezone

from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from .research_model import Brief, revise_playbook, write_brief
from .research_runtime import ResearchRuntime
from .storage import database_url

CANDIDATES = text("""
WITH recent AS (
    SELECT * FROM intelligence.events
    WHERE published_at > :cutoff - interval '24 hours'
      AND published_at <= :cutoff AND ingested_at <= :cutoff
), ranked AS (
    SELECT s.symbol FROM recent r CROSS JOIN LATERAL unnest(r.symbols) s(symbol)
    GROUP BY s.symbol ORDER BY count(DISTINCT r.canonical_url) DESC, s.symbol LIMIT 20
)
SELECT ranked.symbol, e.source, e.canonical_url, e.published_at, left(e.title, 350) AS title
FROM ranked
CROSS JOIN LATERAL (
    SELECT source, canonical_url, published_at, title FROM (
        SELECT DISTINCT ON (canonical_url) source, canonical_url, published_at, title
        FROM recent WHERE symbols @> ARRAY[ranked.symbol]
        ORDER BY canonical_url, published_at DESC, source, external_id
    ) deduplicated
    ORDER BY published_at DESC, canonical_url LIMIT 4
) e
ORDER BY ranked.symbol, e.published_at DESC, e.canonical_url
""")

FOLLOWUPS = text("""
WITH due AS (
    SELECT h.run_date, h.symbol, horizon.days, r.cutoff, r.cutoff + make_interval(days => horizon.days) AS end_at
    FROM intelligence.research_highlights h
    JOIN intelligence.research_runs r USING (run_date)
    CROSS JOIN (VALUES (1), (5), (20)) AS horizon(days)
    WHERE r.cutoff + make_interval(days => horizon.days) <= :cutoff
      AND NOT EXISTS (
          SELECT 1 FROM intelligence.research_followups f
          WHERE (f.run_date, f.symbol, f.horizon_days) = (h.run_date, h.symbol, horizon.days)
      )
    ORDER BY end_at, h.symbol LIMIT 100
)
INSERT INTO intelligence.research_followups
SELECT due.run_date, due.symbol, due.days, :cutoff,
       jsonb_build_object('distinct_sources_by_type', coalesce((
           SELECT jsonb_object_agg(source, items) FROM (
               SELECT e.source, count(DISTINCT e.canonical_url) AS items
               FROM intelligence.events e
               WHERE e.symbols @> ARRAY[due.symbol] AND e.published_at > due.cutoff
                 AND e.published_at <= due.end_at AND e.ingested_at <= :cutoff
               GROUP BY e.source
           ) counts
       ), '{}'::jsonb))
FROM due ON CONFLICT DO NOTHING
""")


def select_evidence(rows):
    candidates = {}
    for row in rows:
        evidence = candidates.setdefault(row["symbol"], [])
        if len(evidence) < 4:
            evidence.append({"id": len(evidence) + 1, **dict(row)})
    return candidates


def validate_brief(brief, candidates):
    seen = set()
    for finding in brief.highlights:
        ids = {item["id"] for item in candidates.get(finding.symbol, [])}
        if finding.symbol in seen or not set(finding.evidence_ids) <= ids:
            raise ValueError("Invalid highlight citations or duplicate ticker")
        seen.add(finding.symbol)
    for skipped in brief.skipped:
        if skipped.symbol in seen or skipped.symbol not in candidates:
            raise ValueError("Invalid skipped candidate or duplicate ticker")
        seen.add(skipped.symbol)
    if seen != candidates.keys():
        raise ValueError("Brief must account for every candidate")
    return brief.highlights


def run_research(dsn, brief_runtime: ResearchRuntime, review_runtime: ResearchRuntime, *, now=None):
    cutoff = now or datetime.now(timezone.utc)
    day = cutoff.date()
    engine = create_engine(database_url(dsn), poolclass=NullPool)
    try:
        with engine.begin() as db:
            db.execute(FOLLOWUPS, {"cutoff": cutoff})
            existing = db.execute(text("""
                SELECT 1 FROM intelligence.research_runs WHERE run_date=:day
            """), {"day": day}).scalar()
            playbook = db.execute(text("""
                SELECT p.id, p.markdown FROM intelligence.research_playbooks p
                JOIN intelligence.research_playbook_pointer a ON a.playbook_id=p.id
            """)).one()
            candidates = {} if existing else select_evidence(
                db.execute(CANDIDATES, {"cutoff": cutoff}).mappings()
            )
        count = 0
        if not existing:
            brief = (write_brief(brief_runtime, playbook.markdown, candidates)
                     if candidates else Brief(highlights=[], skipped=[]))
            findings = validate_brief(brief, candidates)
            with engine.begin() as db:
                stored = db.execute(text("""
                    INSERT INTO intelligence.research_runs (run_date, cutoff, playbook_id, model, candidates, harness, decision_log)
                    VALUES (:day, :cutoff, :version, :model, CAST(:candidates AS jsonb), :harness, CAST(:decision_log AS jsonb))
                    ON CONFLICT DO NOTHING RETURNING run_date
                """), {"day": day, "cutoff": cutoff, "version": playbook.id, "model": brief_runtime.model,
                      "harness": brief_runtime.harness, "candidates": json.dumps(candidates, default=str),
                      "decision_log": brief.model_dump_json()}).scalar()
                if stored:
                    for finding in findings:
                        db.execute(text("""
                            INSERT INTO intelligence.research_highlights VALUES (:day, :symbol, CAST(:finding AS jsonb))
                        """), {"day": day, "symbol": finding.symbol, "finding": finding.model_dump_json()})
                    count = len(findings)
        if day.weekday() == 0:
            review(engine, day, review_runtime, playbook)
            replay(engine, brief_runtime)
        return count
    finally:
        engine.dispose()


def review(engine, day, review_runtime, playbook):
    with engine.connect() as db:
        prior = db.execute(text("""
            SELECT 1 FROM intelligence.research_playbooks WHERE review_date=:day
        """), {"day": day}).scalar()
        if prior:
            return
        history = db.execute(text("""
            SELECT r.run_date, r.playbook_id AS version, r.model, r.harness,
                   r.candidates, r.decision_log,
                   coalesce(f.observations, '[]'::jsonb) AS followups
            FROM intelligence.research_runs r
            LEFT JOIN LATERAL (
                SELECT jsonb_agg(jsonb_build_object('symbol', symbol, 'days', horizon_days,
                           'evidence', evidence) ORDER BY symbol, horizon_days) AS observations
                FROM intelligence.research_followups WHERE run_date=r.run_date
            ) f ON true
            WHERE r.run_date >= :day - 28 AND r.run_date < :day
              AND r.decision_log IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM intelligence.research_replay_cases c WHERE c.run_date=r.run_date)
            ORDER BY r.run_date DESC LIMIT 7
        """), {"day": day}).mappings().all()
    if not history:
        return
    proposal = revise_playbook(review_runtime, playbook.markdown, [dict(row) for row in history])
    if proposal.markdown and proposal.markdown.strip() != playbook.markdown:
        with engine.begin() as db:
            db.execute(text("""
                INSERT INTO intelligence.research_playbooks (parent_id, markdown, rationale, review_date, model, harness)
                VALUES (:parent, :markdown, :rationale, :day, :model, :harness) ON CONFLICT (review_date) DO NOTHING
            """), {"parent": playbook.id, "markdown": proposal.markdown,
                  "rationale": proposal.rationale, "day": day,
                  "model": review_runtime.model, "harness": review_runtime.harness})


def selection_errors(findings, expected):
    selected = {finding.symbol for finding in findings}
    return len(expected - selected), len(selected - expected)


def replay(engine, brief_runtime):
    with engine.connect() as db:
        revision = db.execute(text("""
            SELECT p.id, p.parent_id, p.markdown, base.markdown AS baseline
            FROM intelligence.research_playbooks p
            JOIN intelligence.research_playbooks base ON base.id=p.parent_id
            JOIN intelligence.research_playbook_pointer a ON a.playbook_id=base.id
            WHERE NOT EXISTS (
                SELECT 1 FROM intelligence.research_playbook_evaluations e WHERE e.playbook_id=p.id
            )
            ORDER BY p.id DESC LIMIT 1
        """)).first()
        if not revision:
            return
        cases = db.execute(text("""
            SELECT c.run_date, c.expected_symbols, r.candidates
            FROM intelligence.research_replay_cases c JOIN intelligence.research_runs r USING (run_date)
            ORDER BY c.run_date DESC LIMIT 3
        """)).all()
    if len(cases) < 3:
        return
    results = []
    for case in cases:
        expected = set(case.expected_symbols)
        if not expected <= case.candidates.keys():
            raise ValueError("Replay labels must refer to frozen candidates")
        baseline, candidate = [
            selection_errors(
                validate_brief(write_brief(brief_runtime, markdown, case.candidates), case.candidates),
                expected,
            )
            for markdown in (revision.baseline, revision.markdown)
        ]
        results.append({"date": case.run_date.isoformat(), "baseline": baseline, "candidate": candidate})
    no_regression = all(
        all(new <= old for new, old in zip(case["candidate"], case["baseline"]))
        for case in results
    )
    improved = any(case["candidate"] != case["baseline"] for case in results)
    with engine.begin() as db:
        locked = db.execute(text("""
            SELECT playbook_id FROM intelligence.research_playbook_pointer FOR UPDATE
        """)).scalar()
        promote = locked == revision.parent_id and no_regression and improved
        recorded = db.execute(text("""
            INSERT INTO intelligence.research_playbook_evaluations
                (playbook_id, results, promoted)
            VALUES (:id, CAST(:results AS jsonb), :promote)
            ON CONFLICT DO NOTHING RETURNING playbook_id
        """), {"id": revision.id, "results": json.dumps({"model": brief_runtime.model,
                                                                    "harness": brief_runtime.harness, "cases": results}),
              "promote": promote}).scalar()
        if recorded and promote:
            db.execute(text("""
                UPDATE intelligence.research_playbook_pointer SET playbook_id=:id
            """), {"id": revision.id})
