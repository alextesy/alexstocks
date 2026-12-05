"""Vercel HTTP entrypoint; the CLI and HTTP worker share the same collectors."""
import hmac
import logging
import os

from fastapi import FastAPI, Header, HTTPException, Response

from alexstocks_pipeline.models import normalize_batch
from alexstocks_pipeline.sources import PROVIDERS, collect
from alexstocks_pipeline.storage import ingest

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
log = logging.getLogger(__name__)


def authenticate(authorization: str | None) -> None:
    secret = os.getenv("CRON_SECRET")
    if not secret:
        raise HTTPException(503, "Worker authentication not configured")
    if not authorization or not hmac.compare_digest(
        authorization.encode("utf-8"), ("Bearer " + secret).encode("utf-8")
    ):
        raise HTTPException(401, "Unauthorized")


@app.get("/health")
def health(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"status": "ok", "runtime": "python", "writes_enabled": os.getenv("PYTHON_PIPELINE_ENABLED") == "true"}


@app.get("/api/collect/{provider}")
def collect_source(
    provider: str, response: Response, dry_run: bool = False,
    authorization: str | None = Header(default=None),
):
    authenticate(authorization)
    response.headers["Cache-Control"] = "no-store"
    if provider not in PROVIDERS:
        raise HTTPException(404, "Unknown source")
    if provider == "finnhub" and os.getenv("FINNHUB_USAGE_APPROVED") != "true":
        return {"source": provider, "state": "disabled", "records": 0}
    if not dry_run and os.getenv("PYTHON_PIPELINE_ENABLED") != "true":
        return {"source": provider, "state": "disabled", "records": 0}
    try:
        if dry_run:
            state, count = "dry-run", len(normalize_batch(collect(provider), provider))
        else:
            dsn = os.getenv("DATABASE_URL")
            if not dsn:
                raise HTTPException(503, "Database not configured")
            state, count = ingest(dsn, provider, collect)
        if state not in {"ok", "dry-run", "busy"}:
            raise HTTPException(503, "Collection did not complete")
        return {"source": provider, "state": state, "records": count}
    except HTTPException:
        raise
    except Exception as exc:
        log.error("Collection failed: provider=%s error_type=%s", provider, type(exc).__name__)
        raise HTTPException(502, "Source collection failed") from None


# Separate server-to-server authentication for ticker-page refreshes.
from alexstocks_pipeline.public_prices import price_history, refresh_active, provider_enabled


@app.get("/api/prices/{symbol}/history")
def stock_history(symbol: str, response: Response, days: int = 180,
                  authorization: str | None = Header(default=None)):
    secret = os.getenv("PRICE_REFRESH_SECRET")
    if not secret or not authorization or not hmac.compare_digest(
        authorization.encode("utf-8"), ("Bearer " + secret).encode("utf-8")
    ):
        raise HTTPException(401, "Unauthorized")
    response.headers["Cache-Control"] = "no-store"
    if not provider_enabled() or os.getenv("PYTHON_PIPELINE_ENABLED") != "true":
        return {"state":"disabled","prices":[]}
    if not 1 <= days <= 365:
        raise HTTPException(400, "days must be 1–365")
    try:
        return price_history(os.environ["DATABASE_URL"], symbol.upper(), days)
    except Exception as exc:
        log.error("Price history failed: error_type=%s", type(exc).__name__)
        raise HTTPException(503,"Price cache unavailable") from None


@app.get("/api/prices/refresh-active")
def active_prices(response: Response, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    response.headers["Cache-Control"] = "no-store"
    if not provider_enabled() or os.getenv("PYTHON_PIPELINE_ENABLED") != "true":
        return {"state":"disabled","requested":0,"refreshed":0}
    try:
        return refresh_active(os.environ["DATABASE_URL"])
    except Exception as exc:
        log.error("Active price refresh failed: error_type=%s", type(exc).__name__)
        raise HTTPException(503,"Price refresh unavailable") from None


from alexstocks_pipeline.classify import classify_recent, enabled as jev_enabled


@app.get("/api/classify/recent")
def classify_events(response: Response, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    response.headers["Cache-Control"] = "no-store"
    if not jev_enabled() or os.getenv("PYTHON_PIPELINE_ENABLED") != "true":
        return {"state":"disabled","classified":0,"failed":0}
    try:
        return classify_recent(os.environ["DATABASE_URL"])
    except Exception as exc:
        log.error("Classification job failed: error_type=%s",type(exc).__name__)
        raise HTTPException(503,"Classification unavailable") from None


@app.get("/api/research/daily")
def market_research(response: Response, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    response.headers["Cache-Control"] = "no-store"
    if os.getenv("MARKET_RESEARCH_ENABLED") != "true":
        return {"state": "disabled"}
    from alexstocks_pipeline.research import run_research
    from alexstocks_pipeline.research_runtime import configured_runtimes

    try:
        count = run_research(os.environ["DATABASE_URL"], *configured_runtimes())
        return {"state": "ok", "new_highlights": count}
    except Exception as exc:
        log.error("Market research failed: error_type=%s", type(exc).__name__)
        raise HTTPException(503, "Market research unavailable") from None
