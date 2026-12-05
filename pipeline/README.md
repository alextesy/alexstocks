# AlexStocks Python data pipeline

Next.js on Vercel remains the web application and server-side read API. Python owns ingestion and eventually classification, feature engineering, and research. Both use existing Neon. Initial worker: GitHub Actions, with no new always-on server. Scheduled runs may be delayed and are not complete capture.

## Layout
- models.py: normalized typed events, provider namespaces, candidate symbols, UTC timestamps, separate prediction observations.
- sources.py: bounded incremental Hacker News, SEC, Federal Reserve RSS, and permission-gated Finnhub.
- storage.py: SQLAlchemy 2 Core table mappings, PostgreSQL-native upserts and lease-fenced atomic idempotent writes; psycopg 3 driver and NullPool for short-lived workers. No schema creation at runtime.
- decisions.py: provider-independent article/ticker questions and probability validation. Live model adapters and inference persistence are not implemented.
- tests/: offline fixtures; no credentials or paid inference.

## Local
From pipeline/: create a virtualenv, install the project with pip install . and run python3 -m unittest discover -s tests -v
Dry run: python3 -m alexstocks_pipeline --sources hacker-news,federal-reserve
Dry run contacts selected sources but does not use a database or log titles.
For permitted writes, install package in virtualenv and provide DATABASE_URL privately; add --write.
Never commit secrets or use production user data in CI.

## Staged cutover
1. Merge after CI. Existing web incremental jobs remain active by default. Historical scheduled and build-triggered backfills are removed; manual backfills require ENABLE_HISTORICAL_BACKFILL=true.
2. Run Python workflow manually on master with publish=false. Check counts. SEC requires a contact; Finnhub requires permission appropriate to intended use and a secret. See https://www.federalreserve.gov/feeds/feeds.htm and https://finnhub.io/docs/api.
3. Set repository secret PIPELINE_DATABASE_URL using restricted Neon writer role (USAGE on intelligence schema, SELECT/INSERT/UPDATE on intelligence.events and intelligence.source_status). Set PIPELINE_SOURCES and approved credentials. Set Vercel production PIPELINE_OWNER=python and redeploy to stop legacy TS collectors. Only then set repository variable PYTHON_PIPELINE_ENABLED=true. Manually run publish=true and verify counts/status. To roll back disable Python schedule and revert PIPELINE_OWNER. No production secrets in PR tests.
4. After cutover remove obsolete TypeScript collectors, cron routes and bootstrap collection in a separate cleanup PR; retain schema migrations and web reads. HN/SEC identifiers and leases are compatible, but only one runner should be active.
5. Add authorized Kalshi/Polymarket adapters and separate price observation storage; currently contract only. Reddit remains blocked pending API approval. Expand six-company candidate universe and add coverage-aware cursors before broader ingestion.
6. Review permissions before historical backfill. Benchmark Jev, Gemini Decisions and local models on authorized labeled samples. Add durable inference jobs, provider-specific budgets, model/version provenance, hourly/daily aggregation and backtests. Preserve historical scores.

No database migration, paid model calls, new subscription, production deployment or historical transfer in this PR.

## Vercel compute (preferred next deployment target)

The collector is independent of the runner. Vercel supports Python/FastAPI on Fluid Compute. A separately deployed Python project rooted at pipeline/ can expose a small authenticated job endpoint, execute one bounded source batch per invocation, and use the same Neon lease/transaction logic. Keep the web project's Next.js root unchanged. Use Vercel Cron for schedules within plan limits; on Hobby, cron is daily per job. For more frequent runs, an external scheduler can invoke the Vercel worker without moving the compute off Vercel. GitHub Actions is a transitional runner; do not enable both schedules simultaneously. Before activation, review duration limits, project protection, secrets, and provider permissions. No Vercel worker or new paid service is deployed by this PR.
