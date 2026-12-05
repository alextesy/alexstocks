"""Bounded, independent inference job for recent normalized events."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from urllib.error import HTTPError
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool
from .storage import database_url
from .decisions import ARTICLE_QUESTIONS, QUESTION_SET_VERSION, DecisionInput, Question, ticker_questions
from .jev import MODEL, JevProvider

# Source permissions must be granted individually. Future sources are never implicitly approved.
KNOWN_PROVIDERS = {"sec","federal-reserve","hacker-news","reddit","finnhub"}
BATCH = 20
DAILY_CALLS = 100
VERSION = QUESTION_SET_VERSION + "-headline-v1"


def enabled():
    return os.getenv("JEV_ENABLED")=="true" and bool(os.getenv("TYPESAFE_API_KEY"))


def approved_sources():
    return sorted({x.strip() for x in os.getenv("JEV_APPROVED_SOURCES","").split(",")}
                  & KNOWN_PROVIDERS)


def make_input(row):
    symbols = sorted(set(row["symbols"]))[:6]
    title = row["title"][:1500]
    # Version both content and candidates; changing either warrants a new result.
    content = json.dumps({"title":title,"symbols":symbols},ensure_ascii=False,sort_keys=True)
    questions = list(ARTICLE_QUESTIONS)
    for idx, symbol in enumerate(symbols):
        for q in ticker_questions(symbol):
            questions.append(Question(f"ticker_{idx}_{q.id}", q.prompt, q.options))
    return DecisionInput(event_key=row["source"]+":"+row["external_id"],
                         content_hash=sha256(content.encode()).hexdigest(),
                         text=content,questions=tuple(questions),question_set_version=VERSION)


def classify_recent(dsn, adapter=None):
    sources=approved_sources()
    if not enabled() or not sources:
        return {"state":"disabled","classified":0,"failed":0}
    adapter=adapter or JevProvider()
    engine=create_engine(database_url(dsn),poolclass=NullPool,connect_args={"connect_timeout":10})
    claimed=[]
    try:
        with engine.begin() as db:
            # Serialize claims globally. Keep transaction short; no network calls inside.
            db.execute(text("SELECT pg_advisory_xact_lock(71892417)"))
            budget=db.execute(text("SELECT calls FROM intelligence.decision_budget WHERE budget_date=(now() AT TIME ZONE 'UTC')::date")).scalar() or 0
            limit=min(BATCH,DAILY_CALLS-budget)
            if limit<=0:
                return {"state":"budget-exhausted","classified":0,"failed":0}
            rows=db.execute(text("""
                SELECT e.source,e.external_id,e.title,e.symbols
                FROM intelligence.events e
                WHERE e.published_at BETWEEN now()-interval '7 days' AND now()
                  AND (CASE WHEN e.source='news' THEN e.metadata->>'provider' ELSE e.source END)=ANY(:providers)
                  AND NOT EXISTS (
                    SELECT 1 FROM intelligence.event_decisions d WHERE d.source=e.source AND d.external_id=e.external_id
                      AND d.model_version=:model AND d.question_set_version=:version
                  )
                ORDER BY e.published_at DESC,e.source,e.external_id LIMIT :limit
            """),dict(providers=sources,model=MODEL,version=VERSION,limit=limit)).mappings().all()
            for row in rows:
                req=make_input(row)
                keys=dict(source=row["source"],external_id=row["external_id"],hash=req.content_hash,model=MODEL,version=VERSION)
                db.execute(text("""
                    INSERT INTO intelligence.event_decisions(source,external_id,content_hash,model_version,question_set_version,state)
                    VALUES(:source,:external_id,:hash,:model,:version,'running')
                """),keys)
                claimed.append((req,keys))
            if claimed:
                db.execute(text("""
                    INSERT INTO intelligence.decision_budget(budget_date,calls)
                    VALUES((now() AT TIME ZONE 'UTC')::date,:n)
                    ON CONFLICT(budget_date) DO UPDATE SET calls=intelligence.decision_budget.calls+excluded.calls
                """),{"n":len(claimed)})
        def one(item):
            req,keys=item
            try:
                result=adapter.decide(req)
                params={**keys,"state":"complete","probabilities":json.dumps(result.probabilities),
                        "input_tokens":result.input_tokens,"output_tokens":result.output_tokens,"cost":result.cost_usd}
            except Exception:
                # Avoid unbounded billing retries; failed/abandoned claims require explicit review.
                params={**keys,"state":"failed","probabilities":None,"input_tokens":None,"output_tokens":None,"cost":None}
            with engine.begin() as db:
                db.execute(text("""
                    UPDATE intelligence.event_decisions SET state=:state,finished_at=now(),
                    probabilities=CAST(:probabilities AS jsonb),input_tokens=:input_tokens,
                    output_tokens=:output_tokens,estimated_cost_usd=:cost
                    WHERE source=:source AND external_id=:external_id AND content_hash=:hash
                      AND model_version=:model AND question_set_version=:version AND state='running'
                """),params)
            return params["state"]
        with ThreadPoolExecutor(max_workers=4) as pool:
            states=list(pool.map(one,claimed))
        return {"state":"complete","classified":states.count("complete"),"failed":states.count("failed")}
    finally:
        engine.dispose()
