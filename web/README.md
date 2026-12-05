# AlexStocks web

See the [root README](../README.md) for local development and tests.

## Deployment

1. Set the Vercel root directory to `web` and use Node.js 22. Confirm the Vercel production branch in project settings. This repository's default branch is `master`.
2. Set `DATABASE_URL` in Vercel. Use a separate database for preview or development when those environments need data.
3. Apply [001_market_intelligence.sql](db/001_market_intelligence.sql), [002_backfill.sql](db/002_backfill.sql), and [003_hn_backfill.sql](db/003_hn_backfill.sql) in order to enable ingestion. The market pages separately need imported `legacy_analytics.tickers`, `legacy_analytics.daily_sentiment`, and `legacy_analytics.daily_price_observations`.
4. Set `CRON_SECRET` and enable the intended collectors through [the environment settings](.env.example). SEC requests require `SEC_USER_AGENT` with an app name and real contact email. Keep secrets in Vercel environment settings.
5. Verify coverage with the authenticated `GET /api/ops/status` endpoint. Check last-success timestamps, row counts, and date ranges. A successful HTTP response can also report a disabled or idle job.

[vercel.json](vercel.json) defines daily SEC and Hacker News ingestion and backfill schedules. Scheduled and manual job calls use `Authorization: Bearer $CRON_SECRET`. Leave `BOOTSTRAP_DATA` disabled for ordinary builds. Setting it to `true` in Vercel production runs SQL migrations and can trigger initial Hacker News work during the build.

The archived Reddit analytics are read through `legacy_analytics`. The previous PRAW collector lives under [jobs/ingest/](../jobs/ingest/) and is outside the Vercel pipeline.
