# AlexStocks v2 web preview

An isolated Next.js App Router dashboard. Synthetic data is clearly labeled. The old AWS application remains unchanged.

## Run locally
Use Node 22 or newer.
```sh
cd web
npm install
npm run typecheck
npm run build
npm run dev
```
Commit the generated package-lock.json once dependencies have been installed and verified.

## Vercel preview
Import the existing GitHub repository into Vercel, choose the v2 branch, set Root Directory to `web`, select Next.js, and deploy. No secrets are required for the demo. Do not change the production domain yet.

## Scope
Interactive source/time filters, ticker search, ranked attention table, ticker evidence panel, session-only watchlist, responsive dark UI. 7-day data is a synthetic scaling of 24-hour values. No live providers, persistence, authentication or scheduled jobs are wired in this first slice.

Next: source ingestion, Neon persistence, historical data migration, real market analytics, model evaluation and deployment verification.
