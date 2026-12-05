# AlexStocks Python pipeline

Next.js on Vercel serves the website and web read API. Python/FastAPI on Vercel handles ingestion, and eventually classification, feature engineering and research. Both use the existing Neon database. GitHub Actions is CI only, without production credentials or schedules.

## Layout
- alexstocks_pipeline/models.py: typed events, UTC timestamps, provenance, candidate symbols, prediction observation contract.
- alexstocks_pipeline/sources.py: bounded Hacker News, SEC, Federal Reserve RSS, permission-gated Finnhub.
- alexstocks_pipeline/storage.py: SQLAlchemy 2 Core, psycopg 3, NullPool, PostgreSQL upserts and lease-fenced writes.
- alexstocks_pipeline/decisions.py: versioned article/ticker questions and probability validation; no external model calls yet.
- app.py: authenticated HTTP entrypoint, dry-run and production write gate.
- vercel.json: one daily cron per source (Hobby-compatible UTC schedule).
- tests/: offline fixtures, including authorization and disabled-write tests.

## Local
From pipeline/, use Python 3.12 and install with pip install . in a virtualenv.
Run python -m unittest discover -s tests -v.
Run python -m alexstocks_pipeline --sources hacker-news,federal-reserve for a dry run. Add --write only with approved database credentials.

## Deployment and cutover
1. Deploy as a separate Vercel FastAPI project rooted at pipeline/, keeping the existing web project rooted at web/. Set PYTHON_PIPELINE_ENABLED=false initially. Never put production secrets in GitHub or previews.
2. Configure worker production-only DATABASE_URL (prefer restricted Neon writer with SELECT/INSERT/UPDATE on intelligence.events and intelligence.source_status), CRON_SECRET, SEC_USER_AGENT. Set Finnhub key only with appropriate usage approval and FINNHUB_USAGE_APPROVED=true; default is disabled.
3. Verify /health and authenticated GET /api/collect/{provider}?dry_run=true for approved providers. Inspect counts only. Confirm data access policies and source limits.
4. Merge after CI. The web project stops historical scheduled and build-triggered backfills on redeployment; legacy incremental jobs remain enabled until cutover. Set web PIPELINE_OWNER=python and redeploy to disable them, then enable worker PYTHON_PIPELINE_ENABLED=true and redeploy. Verify authenticated writes and source_status. Rollback by disabling worker and restoring web PIPELINE_OWNER=typescript. Remove old collectors in a separate PR after verification.
5. Add authorized prediction-market adapters/storage separately. Reddit remains pending API access. Expand candidate universe, then implement coverage-aware cursors and approved backfill.
6. Benchmark Jev, Gemini Decisions and local models on authorized labeled samples before paid inference. Implement versioned classifications, cost controls, deterministic aggregation and backtests in Python.

Daily scheduled runs are bounded snapshots, not complete capture. No paid inference, historical transfer, subscription or DB migration in this PR.

## Private price research (Yahoo Finance)

The legacy jobs collected current and historical prices and sometimes forward-filled missing days. The new optional research adapter retrieves bounded daily OHLCV only, explicitly disables automatic dividend adjustment, validates real observations and never invents missing sessions. Yahoo may still apply split adjustments; do not equate these bars with exchange-certified raw prices. No API key is required for the library. Its documentation and Yahoo terms limit data use; do not use this adapter for redistribution or public website analytics without authorization.

From pipeline/ in a private local virtualenv:

```bash
pip install '.[research]'
alexstocks-prices AAPL MSFT NVDA --start 2026-11-23 --end 2026-12-05 --output /path/to/private/prices.csv
```

End is exclusive; up to 20 distinct Yahoo symbols and 31 past calendar days per invocation. No concurrent requests or rate-limit retries. Without --output, only counts are printed. Output is user-selected, local, and never overwritten. Do not commit fetched data. The optional dependency is not installed by the production build or offline CI. There is no HTTP endpoint, public Neon write, or Vercel cron for Yahoo Finance. Public daily price collection needs a separately authorized provider and explicit provenance/currency/market-session handling before modifying the existing public table. This PR does not refresh the website's archived prices.
