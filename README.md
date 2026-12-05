# AlexStocks

AlexStocks is a market discussion and research dashboard. Browse tickers, explore archived discussion sentiment and mention counts, and view historical price observations.

## Current stack

| Path | Role |
| --- | --- |
| [web/](web/) | Next.js app and ingestion API deployed through Vercel |
| [web/db/](web/db/) | Neon SQL migrations for SEC and Hacker News ingestion and backfill |
| [.github/workflows/ci.yml](.github/workflows/ci.yml) | Offline collector tests, TypeScript checks, dependency audit, and build |
| [app/](app/), [jobs/](jobs/), [infrastructure/](infrastructure/) | Previous FastAPI app, Python jobs, and AWS infrastructure retained for migration and recovery |

The dashboard reads the imported `legacy_analytics` schema in Neon. Its ranking window ends on the most recent archived sentiment date, and prices are archived observations. SEC filings and Hacker News are collected separately into the `intelligence` schema when enabled. Reddit collection, account sign-in, watchlists, and email digests are pending migration to the Next.js app.

## Local development

Use Node.js 22.

```sh
cd web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). For populated market pages, copy `.env.example` to `.env.local` and set `DATABASE_URL` to a development Neon database with imported historical data. Without it, data-backed pages show an unavailable state.

Run the web checks from `web/`.

```sh
npx --no-install tsx --test tests/*.test.ts
npm run typecheck
npm run build
```

See the [web runbook](web/README.md) for Vercel, Neon, and collector setup. See the [repository cleanup plan](docs/REPOSITORY_CLEANUP.md) for removal candidates and retirement checks.
