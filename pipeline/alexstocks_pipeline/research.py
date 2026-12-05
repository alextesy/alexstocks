"""Daily research workflow. Model outputs propose changes and the worker owns persistence."""
import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import DateTime, Integer, cast, column, create_engine, func, literal, select, true, update, values
from sqlalchemy.dialects.postgresql import JSONB, aggregate_order_by, array, insert
from sqlalchemy.pool import NullPool

from .research_model import Brief, revise_playbook, write_brief
from .research_runtime import ResearchRuntime
from .research_tables import evaluations, followups, highlights, playbooks, pointer, replay_cases, runs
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


def followup_statement(cutoff):
    horizons = values(column("days", Integer), name="horizon").data([(1,), (5,), (20,)])
    end_at = runs.c.cutoff + func.make_interval(0, 0, 0, horizons.c.days)
    recorded = select(followups.c.run_date).where(
        followups.c.run_date == highlights.c.run_date,
        followups.c.symbol == highlights.c.symbol,
        followups.c.horizon_days == horizons.c.days,
    ).exists()
    due = (
        select(highlights.c.run_date, highlights.c.symbol, horizons.c.days,
               runs.c.cutoff, end_at.label("end_at"))
        .select_from(highlights.join(runs, runs.c.run_date == highlights.c.run_date)
                     .join(horizons, true()))
        .where(end_at <= cutoff, ~recorded)
        .order_by(end_at, highlights.c.symbol).limit(100)
        .cte("due")
    )
    counts = (
        select(events.c.source, func.count(events.c.canonical_url.distinct()).label("items"))
        .where(events.c.symbols.contains(array([due.c.symbol])),
               events.c.published_at > due.c.cutoff,
               events.c.published_at <= due.c.end_at, events.c.ingested_at <= cutoff)
        .group_by(events.c.source).correlate(due).subquery("counts")
    )
    totals = select(func.jsonb_object_agg(counts.c.source, counts.c["items"])).scalar_subquery()
    evidence = func.jsonb_build_object(
        "distinct_sources_by_type", func.coalesce(totals, cast(literal("{}"), JSONB)),
    )
    return insert(followups).from_select(
        ["run_date", "symbol", "horizon_days", "observed_at", "evidence"],
        select(due.c.run_date, due.c.symbol, due.c.days,
               literal(cutoff, type_=DateTime(timezone=True)), evidence),
    ).on_conflict_do_nothing()


def review_history_statement(day):
    evidence = func.jsonb_build_object(
        "symbol", followups.c.symbol, "days", followups.c.horizon_days,
        "evidence", followups.c.evidence,
    )
    observations = (
        select(func.jsonb_agg(aggregate_order_by(evidence, followups.c.symbol, followups.c.horizon_days)))
        .where(followups.c.run_date == runs.c.run_date).scalar_subquery()
    )
    held_out = select(replay_cases.c.run_date).where(replay_cases.c.run_date == runs.c.run_date).exists()
    return (
        select(runs.c.run_date, runs.c.playbook_id.label("version"), runs.c.model,
               runs.c.harness, runs.c.candidates, runs.c.decision_log,
               func.coalesce(observations, cast(literal("[]"), JSONB)).label("followups"))
        .where(runs.c.run_date >= day - timedelta(days=28), runs.c.run_date < day,
               runs.c.decision_log.is_not(None), ~held_out)
        .order_by(runs.c.run_date.desc()).limit(7)
    )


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
            db.execute(followup_statement(cutoff))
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
        history = db.execute(review_history_statement(day)).mappings().all()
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
