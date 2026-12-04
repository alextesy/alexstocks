# AlexStocks v2 — Vercel market intelligence

Status: proposed architecture; no production cutover or infrastructure deletion in this PR.

## Product goal
A fast, mobile-friendly, evidence-backed market intelligence dashboard that detects what is changing in market discussion, news and official company disclosures. It is not a trading recommendation engine.

## Architecture
- Next.js App Router + TypeScript, Tailwind, shadcn/ui and charts on Vercel.
- Neon PostgreSQL with pooled serverless connections. Preserve existing ticker, article, link and price data where retention/licensing permits; use additive schema migrations.
- Reuse Python ticker linking, sentiment baseline and ingestion logic where it earns its keep. Keep heavy torch/transformers out of the web bundle; evaluate a hosted financial classifier or a lightweight baseline before replacing it.
- Start with a scheduled, bounded job per source and DB-backed job status/checkpoints. Vercel Pro cron or Upstash QStash for 15-minute scheduling; use authenticated invocations, overlap protection, retry/backoff and idempotent writes. No always-on workers by default. Use an external worker only for work that cannot fit the serverless runtime.
- Auth.js or existing OAuth during transition; Resend for opt-in digests; Redis only when necessary. No AWS service required for the target runtime.
- Keep existing master and AWS deployment untouched until data parity, costs, backup and rollback are verified.

## Sources, in priority order
| Source | Data | Access / gating |
|---|---|---|
| Reddit | WSB, stocks, investing, technology-focused communities | Confirm existing app registration, approval, analysis/display permissions and deletion obligations before use. Do not bypass access restrictions. |
| SEC EDGAR | 8-K, 10-Q, 10-K and other filings | Official data API; identify requests, honor fair access and cache. |
| Company investor relations | Earnings, guidance, press releases | Approved official feeds; retain source links and permitted metadata. |
| Financial news | Company headlines, catalysts | Licensed provider (e.g. Finnhub) or permitted RSS; verify display/redistribution rights before enabling. |
| Bluesky / Hacker News | Technology/company discussion | Official APIs; verify use, retention and rate limits. |
| Stocktwits / X | Additional retail discussion | Optional paid/approved API access; disabled until authorized and budgeted. |
| Market data | Quotes, historical OHLCV, volume | Abstract provider; verify Yahoo Finance usage and display terms, select licensed alternative when needed. |

Reddit is changing external API access. Existing app registration needs checking before January 12, 2027: https://developers.reddit.com/app-registration
SEC API: https://www.sec.gov/search-filings/edgar-application-programming-interfaces
Vercel storage: https://vercel.com/docs/marketplace-storage
Vercel scheduling: https://vercel.com/i/event-driven-architecture

## Ingestion and signals
- Every source implements fetch(cursor, limit) -> page(items, next_cursor).
- Normalized records: source, external_id, canonical_url, published_at, ingested_at, title, permitted excerpt, source-specific metadata. Unique(source, external_id); cross-source story grouping separate from identity.
- Store per-source cursors and job attempts; advance a cursor only after successful idempotent persistence. Bound concurrency, retries and per-run work. Backfills independent from incremental jobs.
- Link tickers with cashtags, aliases and contextual disambiguation; store confidence and evidence. Avoid treating common words (AI, IT, ON) as symbols without context.
- Sentiment per ticker, not just per document. Separate source types, distinguish uncertainty from neutrality, version models and retain evidence.
- Compute attention velocity against historical baseline, unique contributor counts where permitted, source diversity, novelty, sentiment shift and price/volume divergence. Do not conflate repeated posts with independent confirmation.
- Rank with a transparent versioned score and display contributing factors. Use LLM only for novel-event summaries or ambiguous linking when justified; cache by content hash and model/prompt version. Treat source content as untrusted; no tools or instructions from content.
- Keep data freshness, missing sources and price timestamps visible.

## UI
- Dashboard: market overview, trending tickers, attention/sentiment chart, unusual activity and live event feed; filters for time, source, sector.
- Ticker page: aligned price and attention timelines, sentiment by source, top evidence, catalyst timeline, watchlist.
- Watchlist: configurable mention spike and new official filing alerts; daily digest.
- Admin: per-source last success, lag, counts, errors, costs, API quotas.
- Responsive, light/dark theme, accessible chart labels and keyboard controls. Do not fabricate metrics; fixture mode visibly labeled.

## Delivery milestones
1. Establish a Vercel preview from an isolated Next.js app; env template, Neon connection, schema compatibility and read-only dashboard. No secrets in git. CI typecheck, lint and build.
2. Add source adapter contract, SEC and IR ingestion; migrate Reddit if authorized. Test dedupe, checkpoints, retries, source outages and deleted content handling.
3. Replace dashboard and ticker UI; source filters and watchlist; compare aggregates against existing implementation.
4. Add sentiment and anomaly evaluation with labeled samples, ticker precision/recall, calibrated scores, time-based splits and no look-ahead in return studies. Track per-source lag, duplicate rate, coverage, p95 latency and daily cost.
5. Export and restore existing database where authorized, reconcile row counts/aggregates, verify OAuth and job scheduling, run parallel preview, then cut over domain with rollback plan. Decommission AWS only after explicit approval.

## Budget and open decisions
Target a low-cost personal deployment. Vercel Hobby native cron cannot support 15-minute cadence; Pro or a separate scheduler is needed (subject to plan terms). Provider fees, inference and database usage are additional. Verify commercial usage rights before any monetization. Start without paid social feeds and with conservative budgets.
Open: Vercel account/project, Neon region, access to historical DB backup, Reddit approval, market data license, preferred public domain, budget and OAuth credentials. Use environment variables/managed secrets, not chat or commits.

## Acceptance
Preview deploys and builds; ingestion can be rerun without duplicates; dashboard remains usable with missing providers; no production changes until approved. Preserve history, original schema compatibility during migration, backups and rollback. 
