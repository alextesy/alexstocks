# AlexStocks v2 product parity

This PR restores public, read-only product pages around the existing Neon connection. It preserves the original AS icon and green brand; public prices are archived observations, not exchange closes or live quotes. Sentiment is nullable; never substitute zero for unknown. The dashboard ranks by a seven-day window ending at the latest archived sentiment date, not by today's activity. Search is bounded and ticker queries return up to 180 observations per series.

## Legacy routes
- / and /browse: historical discovery and search.
- /t/{ticker}: detail, observation and discussion timelines.
- /about, /privacy, /settings: initial pages reflecting currently enabled functionality.
- /auth/login, /auth/callback, /auth/logout, /auth/me: restore Google OAuth with secure session handling in a separate PR. Existing user accounts are NOT migrated to Neon. Inspect original profile, consent, blocked-account and subscription schema privately; preserve stable verified Google identity and preferences where authorized. Do not publish account data or reuse old session secrets. Verify provider callback and scopes before enabling registration.
- Watchlist, email digests, timezone and privacy/consent settings: follow authenticated migration. No analytics or email until properly configured and consent respected.
- Live sources and fresh market data: dependent on provider permissions, approved API access and budget.

The preview environment intentionally has no production database credentials. The UI should show an unavailable state in previews lacking a separate test DB. CI must not bootstrap production. No schema or domain changes in this PR.
