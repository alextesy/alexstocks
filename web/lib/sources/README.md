# Collection and normalization

Each incremental collector writes into the existing intelligence.events table via normalizeBatch. The source field is a family (sec, hacker-news, news, reddit); provider in versioned metadata is the actual origin. New news IDs are namespaced by provider; existing SEC/HN keys do not change. Source status is leased per provider, so a Finnhub outage cannot block Federal Reserve collection. Source timestamps are normalized to UTC; date-only SEC records retain precision. Ticker links are candidates, not confirmed classifications. No raw article bodies or user identities are added by this change.

## Current sources
- SEC: existing official submissions adapter, requires an approved real contact user agent.
- Hacker News: existing official top/new story polls, conservative six-company linking.
- Federal Reserve: monetary policy and speeches RSS. Official catalog https://www.federalreserve.gov/feeds/feeds.htm. Enable ENABLE_FED only after production smoke test.
- Finnhub: bounded company news headline metadata. API https://finnhub.io/docs/api and redistribution licensing https://api.finnhub.io/pricing-startups-and-enterprise. Requires ENABLE_FINNHUB, FINNHUB_USAGE_APPROVED and a secret FINNHUB_API_KEY. No subscription or license is purchased here.
- Reddit: pending authorized API access; no collector enabled.
- Kalshi/Polymarket: common observation contract only, separate from textual events. Live collection/storage depends on permissions, current endpoint shapes and smoke tests.

Incremental jobs remain daily under the current Hobby scheduler. Existing backfill records are retained, but scheduled historical jobs and initial build backfills are removed. Manual historical routes require ENABLE_HISTORICAL_BACKFILL and source-specific flags; do not set them until collection is reliable. Legacy historical data remains unchanged and legacy manual backfill writers still need convergence onto the same normalization helper before reactivation.

## Decision layer
The contract under lib/decisions is independent of source ingestion and vendor APIs. It defines categorical questions and validates probability distributions and model provenance. Future adapters: Jev, Gemini Decisions, local baselines. Do not process external source content without permission and retention review. Benchmark authorized/synthetic cases, with labeled financial relevance and ticker stance, macro F1, Brier score, calibration, latency, token usage and cost. No paid calls or prediction persistence implemented. Later: versioned inference jobs, input hash caching, token/cost budgets, provider-specific usage checks and per-source eligibility. Prediction market odds remain separate features.
