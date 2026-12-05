"""Daily research workflow. Model outputs propose changes and the worker owns persistence."""
import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine, func, select, text, true, update
from sqlalchemy.dialects.postgresql import array, insert
from sqlalchemy.pool import NullPool

from .research_model import Brief, revise_playbook, write_brief
from .research_runtime import ResearchRuntime
from .research_tables import evaluations, highlights, playbooks, pointer, replay_cases, runs
from .storage import database_url, events

def candidate_statement(cutoff):
    recent = select(events).where(
        events.c.published_at > cutoff - timedelta(hours=24),
        events.c.published_at <= cutoff,
        events.c.ingested_at <= cutoff,
    ).cte("recent")
    symbols = func.unnest(recent.c.symbols).table_valued("symbol").render_derived(name="s")
    ranked = (
        select(symbols.c.symbol)
        .select_from(recent.join(symbols, true()))
        .group_by(symbols.c.symbol)
        .order_by(func.count(recent.c.canonical_url.distinct()).desc(), symbols.c.symbol)
        .limit(20).cte("ranked")
    )
    deduplicated = (
        select(recent.c.source, recent.c.canonical_url, recent.c.published_at, recent.c.title)
        .where(recent.c.symbols.contains(array([ranked.c.symbol])))
        .correlate(ranked)
        .distinct(recent.c.canonical_url)
        .order_by(recent.c.canonical_url, recent.c.published_at.desc(),
                  recent.c.source, recent.c.external_id)
        .subquery("deduplicated")
    )
    evidence = (
        select(deduplicated)
        .order_by(deduplicated.c.published_at.desc(), deduplicated.c.canonical_url)
        .limit(4).lateral("e")
    )
    return (
        select(ranked.c.symbol, evidence.c.source, evidence.c.canonical_url,
               evidence.c.published_at, func.left(evidence.c.title, 350).label("title"))
        .select_from(ranked.join(evidence, true()))
        .order_by(ranked.c.symbol, evidence.c.published_at.desc(), evidence.c.canonical_url)
    )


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
            existing = db.scalar(select(runs.c.run_date).where(runs.c.run_date == day))
            playbook = db.execute(
                select(playbooks.c.id, playbooks.c.markdown)
                .join(pointer, pointer.c.playbook_id == playbooks.c.id)
            ).one()
            candidates = {} if existing else select_evidence(
                db.execute(candidate_statement(cutoff)).mappings()
            )
        count = 0
        if not existing:
            brief = (write_brief(brief_runtime, playbook.markdown, candidates)
                     if candidates else Brief(highlights=[], skipped=[]))
            findings = validate_brief(brief, candidates)
            with engine.begin() as db:
                stored = db.scalar(
                    insert(runs).values(
                        run_date=day, cutoff=cutoff, playbook_id=playbook.id,
                        model=brief_runtime.model, harness=brief_runtime.harness,
                        candidates=json.loads(json.dumps(candidates, default=str)),
                        decision_log=brief.model_dump(mode="json"),
                    ).on_conflict_do_nothing(index_elements=[runs.c.run_date])
                    .returning(runs.c.run_date)
                )
                if stored and findings:
                    db.execute(insert(highlights), [
                        {"run_date": day, "symbol": finding.symbol,
                         "finding": finding.model_dump(mode="json")}
                        for finding in findings
                    ])
                    count = len(findings)
        if day.weekday() == 0:
            review(engine, day, review_runtime, playbook)
            replay(engine, brief_runtime)
        return count
    finally:
        engine.dispose()


def review(engine, day, review_runtime, playbook):
    with engine.connect() as db:
        prior = db.scalar(select(playbooks.c.id).where(playbooks.c.review_date == day))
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
            db.execute(
                insert(playbooks).values(
                    parent_id=playbook.id, markdown=proposal.markdown,
                    rationale=proposal.rationale, review_date=day,
                    model=review_runtime.model, harness=review_runtime.harness,
                ).on_conflict_do_nothing(index_elements=[playbooks.c.review_date])
            )


def selection_errors(findings, expected):
    selected = {finding.symbol for finding in findings}
    return len(expected - selected), len(selected - expected)


def replay(engine, brief_runtime):
    with engine.connect() as db:
        base = playbooks.alias("base")
        revision = db.execute(
            select(playbooks.c.id, playbooks.c.parent_id, playbooks.c.markdown,
                   base.c.markdown.label("baseline"))
            .join(base, base.c.id == playbooks.c.parent_id)
            .join(pointer, pointer.c.playbook_id == base.c.id)
            .where(~select(evaluations.c.playbook_id)
                   .where(evaluations.c.playbook_id == playbooks.c.id).exists())
            .order_by(playbooks.c.id.desc()).limit(1)
        ).first()
        if not revision:
            return
        cases = db.execute(
            select(replay_cases.c.run_date, replay_cases.c.expected_symbols, runs.c.candidates)
            .join(runs, runs.c.run_date == replay_cases.c.run_date)
            .order_by(replay_cases.c.run_date.desc()).limit(3)
        ).all()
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
        locked = db.scalar(select(pointer.c.playbook_id).with_for_update())
        promote = locked == revision.parent_id and no_regression and improved
        recorded = db.scalar(
            insert(evaluations).values(
                playbook_id=revision.id, promoted=promote,
                results={"model": brief_runtime.model, "harness": brief_runtime.harness,
                         "cases": results},
            ).on_conflict_do_nothing(index_elements=[evaluations.c.playbook_id])
            .returning(evaluations.c.playbook_id)
        )
        if recorded and promote:
            db.execute(update(pointer).where(pointer.c.singleton.is_(True))
                       .values(playbook_id=revision.id))
