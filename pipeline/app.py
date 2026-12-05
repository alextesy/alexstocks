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
