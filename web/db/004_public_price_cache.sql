-- Apply with the schema owner before enabling PUBLIC_PRICE_PROVIDER.
-- No edits to imported legacy prices. Separate licensed daily series.
CREATE TABLE IF NOT EXISTS intelligence.daily_prices (
  provider text NOT NULL,
  symbol text NOT NULL,
  trading_date date NOT NULL,
  currency text NOT NULL,
  price_kind text NOT NULL,
  open_price double precision NOT NULL CHECK (open_price > 0),
  high_price double precision NOT NULL CHECK (high_price > 0),
  low_price double precision NOT NULL CHECK (low_price > 0),
  close_price double precision NOT NULL CHECK (close_price > 0),
  volume bigint NOT NULL CHECK (volume >= 0),
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider,symbol,trading_date)
);
CREATE TABLE IF NOT EXISTS intelligence.price_refresh_state (
  provider text NOT NULL,
  symbol text NOT NULL,
  attempted_at timestamptz NOT NULL,
  PRIMARY KEY (provider,symbol)
);
CREATE TABLE IF NOT EXISTS intelligence.price_refresh_budget (
  provider text NOT NULL,
  budget_date date NOT NULL,
  requests integer NOT NULL CHECK (requests BETWEEN 0 AND 100),
  PRIMARY KEY (provider,budget_date)
);
-- Deployment prerequisite (run explicitly as owner after reviewing permissions):
-- GRANT SELECT, INSERT, UPDATE ON intelligence.daily_prices, intelligence.price_refresh_state,
--   intelligence.price_refresh_budget TO alexstocks_pipeline;
-- GRANT USAGE ON SCHEMA legacy_analytics TO alexstocks_pipeline;
-- GRANT SELECT ON legacy_analytics.tickers, legacy_analytics.daily_sentiment TO alexstocks_pipeline;
