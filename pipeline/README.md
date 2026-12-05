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

## Ticker-page price API and licensed cache

The web app restores /api/stock/{symbol}, /api/stock/{symbol}/chart and /api/stock/{symbol}/history (daily observations only, supported period aliases; not legacy hourly format). Ticker pages use the same database-first history service. By default only the existing archive is read and labeled as such; daily change is not inferred from archived intraday records. With explicit licensed-provider activation, the internal Python endpoint checks a separate daily price cache and fetches missing or stale data. It returns one consistent series, never mixes adjustment bases. The active-ticker cron at 02:00 UTC prioritizes recent linked events then latest archived mentions, up to 50 supported US-listed symbols. Six-hour per-symbol cooldown and 100 provider calls per UTC day are enforced transactionally in Postgres. Initial fetch is at most 365 days. Provider errors keep cached data. No live/intraday quotes.

Activation requires the reviewed web/db/004_public_price_cache.sql migration and explicit least-privilege grants documented there; do not run production migrations automatically. Obtain written rights and confirm that the Finnhub account includes daily candle access before configuring PUBLIC_PRICE_PROVIDER=finnhub, FINNHUB_PRICE_USAGE_APPROVED=true and FINNHUB_API_KEY on the worker. Configure a separate strong PRICE_REFRESH_SECRET in worker and web production, PRICE_WORKER_URL (the stable Vercel worker URL) and PUBLIC_PRICE_REFRESH_ENABLED=true in web only. Keep those flags unset until permissions and branch database integration tests pass. Finnhub news approval is separate. The Yahoo adapter remains private local research only. No subscription or migration is applied by this PR.

## Jev classification

An independent authenticated Vercel cron runs at 14:00 UTC. It selects unclassified normalized events published within seven days, not legacy rows. Jev 1.14 is pinned to the official TypeSafe System One endpoint (https://docs.typesafe.ai/api/system-one). One call per event includes article questions and up to six candidate tickers; headline-only evidence, with unclear options. Store full distributions, version, content hash, usage, and estimated USD cost. Claims are serialized and capped at 20 events per invocation, 100 calls/day; no automatic retries after failure or interrupted runs. Existing decisions are not silently rescored, even if a headline changes; explicit reprocessing/version migration is a future operation. No ticker discovery beyond candidates in this revision. For new providers, explicitly verify rights to third-party processing before adding them to JEV_APPROVED_SOURCES. No transfer by default.

Before activation: test web/db/005_event_classification.sql on a Neon branch, apply as owner and grant worker access to the two new tables. Set TYPESAFE_API_KEY as a production-only secret in the Python Vercel project. Set JEV_APPROVED_SOURCES to approved provider IDs, e.g. sec,federal-reserve after rights review, and JEV_ENABLED=true only after verifying budget and successful canary. Do not enable Reddit, Hacker News or licensed commercial content without confirming third-party processing rights. No historical inference or live call was made by this PR. Classification results are not yet displayed as aggregate sentiment until calibrated thresholds and data coverage are verified.


## Market research agent

The FastAPI worker runs the daily research job. PydanticAI handles typed model
outputs. The worker owns evidence selection, persistence, monitoring and replay.

The **Apply market research migration** GitHub Actions workflow runs on
relevant pushes to `master` and can be rerun manually from Actions. Before
merging, set these repository Actions settings:

- Secret `NEON_MIGRATION_DATABASE_URL`: production Neon connection string for the schema owner or a migration role able to create the objects and grant access.
- Variable `NEON_RESEARCH_WORKER_ROLE`: role used by the Python worker's production `DATABASE_URL`.
- Variable `NEON_RESEARCH_WEB_ROLE`: role used by the web project's production `DATABASE_URL`.

The workflow applies `web/db/005_market_research.sql` and
`web/db/research_grants.sql`. Both can be rerun safely. Keep the worker and web
feature flags off until the migration job succeeds. Vercel deploys separately
from this workflow. Keep replay case writes with the operator.

Set `MARKET_RESEARCH_MODEL` to an enabled PydanticAI OpenAI model, configure
`OPENAI_API_KEY`, and set `MARKET_RESEARCH_ENABLED=true` on the worker. The daily
Vercel cron uses the existing `CRON_SECRET`. Enable `MARKET_RESEARCH_VISIBLE=true`
on the website to show the results. Use a branch database to validate before
enabling production.

The first monitor records distinct source links at 1, 5 and 20 calendar days.
Each original brief preserves its exact candidate evidence and playbook revision.
Monday reviews can write Markdown revisions. To enable automatic promotion,
independently label at least three stored dates in `research_replay_cases`.
Reserve held-out dates before they reach the weekly reviewer. The replay uses
only the frozen candidates and promotes only when the edit reduces missed or
irrelevant picks without a regression on any replay date. Citations are
structurally validated. Assessing whether each source supports the story still
requires human review. To roll back, update the singleton pointer to an earlier
revision.


### Swapping the harness or model

Research workflow, evidence validation, storage, and replay use the same
`ResearchRuntime.generate` contract. The worker defaults to `pydantic-ai`.
Use `openai-compatible` for a direct structured-output endpoint. For example,
to try Gemini Flash-Lite, configure these worker environment variables and
set `MARKET_RESEARCH_API_KEY` to a Gemini API key:

```env
MARKET_RESEARCH_HARNESS=openai-compatible
MARKET_RESEARCH_MODEL=gemini-3.1-flash-lite
MARKET_RESEARCH_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
```

Optional `MARKET_REVIEW_HARNESS`, `MARKET_REVIEW_MODEL`,
`MARKET_REVIEW_BASE_URL`, and `MARKET_REVIEW_API_KEY` configure the weekly
editor independently. Replay compares both playbooks using the daily brief
runtime. Runs, revision proposals, and replay scores retain harness/model
provenance. A new adapter such as Pi implements the same contract and gets
registered in `configured_runtimes`.

Each completed daily run stores the evidence snapshot and the structured
decision log, including a brief reason for every selected or skipped ticker.
The weekly editor reads up to seven recent complete logs plus available
follow-ups, including runs that published zero highlights. Older runs without
decision logs are retained and excluded from this review sample. The log records
decision summaries supplied in the model output. Failed calls still appear in
worker logs and can be retried because they do not create completed run records.
