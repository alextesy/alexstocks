# AlexStocks v2

Next.js preview plus first persistent ingestion and backfill implementation. Dashboard is still synthetic; this phase prioritizes collecting data immediately. The existing AWS app and database are not modified.

## Provision and start collecting

1. Import alextesy/alexstocks into a **new** Vercel project. Select `v2/vercel-market-intelligence` as its production branch, set Root Directory to `web`, Next.js preset and Node 22. Do not attach the old production domain.
2. Add Neon from the Vercel Marketplace, use a fresh database, and connect it to this project. Verify DATABASE_URL is present in the production environment.
3. Run `db/001_market_intelligence.sql` and `db/002_backfill.sql` in order in the Neon SQL editor. Both are additive, rerunnable, and create only the intelligence schema.
4. Configure CRON_SECRET (at least 32 random characters), SEC_USER_AGENT (real contact email and app name), ENABLE_SEC=true, ENABLE_HACKER_NEWS=true, ENABLE_BACKFILL=true after reviewing source terms. Keep secrets in Vercel, never in git or chat.
5. Deploy to the new project's production environment (native cron runs on production, not preview).
6. Trigger first collection and first backfill immediately instead of waiting for cron. From a trusted terminal with the correct URL and secret in environment variables:
```sh
for endpoint in ingest/sec ingest/hacker-news backfill/sec ops/status; do
  curl --fail-with-body -sS -H "Authorization: Bearer ${CRON_SECRET}" "${APP_URL}/api/${endpoint}"
  echo
done
```
7. Verify successful responses AND nonempty database coverage. The ops endpoint reports source last success, row counts and date ranges, and backfill state counts. A 200 with state=disabled/idle/busy is not proof of data collection.
8. The checked-in cron config is **daily** for Hobby compatibility; timing is approximate. For Vercel Pro, change schedules to `*/15 * * * *` (SEC), `5,20,35,50 * * * *` (HN), `10,25,40,55 * * * *` (backfill); set spending limits and review rate limits before deploying. Do not assume this cadence covers every story.
9. Run the SEC backfill endpoint repeatedly (sequentially) to accelerate completion, respecting rate limits and backoff. Each call processes at most one company/SEC archive partition. Initial window is trailing 365 days at first seed, across six sample companies. Re-running does not reset completed work. Archive discovery schedules relevant additional files. Monitor failed jobs; requeue only after diagnosing the cause. No HN or Reddit historical backfill from external providers yet.

## Reddit / old history

Recover the existing AWS PostgreSQL backup, if available, before attempting to recreate historical Reddit data. Review Reddit retention/deletion requirements and permission to use stored content. Do not import deleted or unauthorized content. Current Reddit Data API access is being changed; verify existing app registration and approved scope (https://developers.reddit.com/app-registration). The original Reddit PRAW collector remains in the repository and is not wired to Vercel. Historical data is not guaranteed recoverable from Reddit APIs.

## Local verification

```sh
cd web
npm install
npm run typecheck
npm run build
npm run dev
```
Commit the generated lockfile after successful dependency installation. No real data is fetched by the demo frontend. Cloud deployment and integration tests must be completed before claiming successful collection.
