"""Database-first licensed daily-price cache. No Yahoo Finance redistribution."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from math import isfinite
import os
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import json

from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool
from .storage import database_url

PROVIDER = "finnhub"
KIND = "daily_split_adjusted"
US_EXCHANGES = ("NASDAQ", "NYSE", "NYSE ARCA", "AMEX", "NYSE AMERICAN", "NASDAQGS", "NASDAQGM", "NASDAQCM")
LOOKBACK_DAYS = 365
DAILY_BUDGET = 100
COOLDOWN_HOURS = 6


def provider_enabled():
    return (os.getenv("PUBLIC_PRICE_PROVIDER") == PROVIDER
            and os.getenv("FINNHUB_PRICE_USAGE_APPROVED") == "true"
            and bool(os.getenv("FINNHUB_API_KEY")))


def valid_symbol(symbol):
    return bool(re.fullmatch(r"[A-Z][A-Z0-9-]{0,14}", symbol))


def parse_candles(symbol, payload, start, end, retrieved_at):
    if not isinstance(payload, dict):
        raise ValueError("invalid candle response")
    if payload.get("s") == "no_data":
        return []
    if payload.get("s") != "ok":
        raise ValueError("candle request failed")
    arrays = [payload.get(k) for k in ("t", "o", "h", "l", "c", "v")]
    if any(not isinstance(a, list) for a in arrays) or len({len(a) for a in arrays}) != 1 or len(arrays[0]) > 400:
        raise ValueError("invalid candle arrays")
    result = {}
    for ts, o, h, l, c, v in zip(*arrays):
        try:
            day = datetime.fromtimestamp(ts, timezone.utc).date()
            o, h, l, c, v = map(float, (o, h, l, c, v))
            if not start <= day < end or not all(isfinite(x) for x in (o, h, l, c, v)):
                continue
            if min(o,h,l,c) <= 0 or l > min(o,c) or h < max(o,c) or v < 0 or not v.is_integer():
                continue
        except (ValueError, TypeError, OverflowError, OSError):
            continue
        result[day] = dict(provider=PROVIDER,symbol=symbol,trading_date=day,currency="USD",
                           price_kind=KIND,open_price=o,high_price=h,low_price=l,close_price=c,
                           volume=int(v),retrieved_at=retrieved_at)
    return [result[day] for day in sorted(result)]


def fetch_candles(symbol, start, end):
    if not provider_enabled():
        raise RuntimeError("licensed price provider disabled")
    start_ts = int(datetime.combine(start, datetime.min.time(), timezone.utc).timestamp())
    end_ts = int(datetime.combine(end, datetime.min.time(), timezone.utc).timestamp()) - 1
    url = "https://finnhub.io/api/v1/stock/candle?" + urlencode(
        {"symbol": symbol, "resolution": "D", "from": start_ts, "to": end_ts})
    with urlopen(Request(url, headers={"X-Finnhub-Token": os.environ["FINNHUB_API_KEY"]}), timeout=8) as res:
        raw = res.read(500001)
    if len(raw) > 500000:
        raise ValueError("candle response too large")
    return parse_candles(symbol, json.loads(raw), start, end, datetime.now(timezone.utc))


def engine_for(dsn):
    return create_engine(database_url(dsn), poolclass=NullPool, connect_args={"connect_timeout": 10})


def read_prices(db, symbol, days, today):
    return [dict(r) for r in db.execute(text("""
        SELECT trading_date AS day, close_price AS price, open_price AS open,
               high_price AS high, low_price AS low, volume, currency,
               price_kind AS kind, provider AS source
        FROM intelligence.daily_prices WHERE provider=:provider AND symbol=:symbol
          AND trading_date>=:start AND trading_date<:today
        ORDER BY trading_date
    """), dict(provider=PROVIDER,symbol=symbol,start=today-timedelta(days=days),today=today)).mappings()]


def claim_refresh(db, symbol, today):
    # Serialize both symbol cooldown and total request budget in a transaction.
    claimed = db.execute(text("""
        INSERT INTO intelligence.price_refresh_state(provider,symbol,attempted_at)
        VALUES (:provider,:symbol,now())
        ON CONFLICT(provider,symbol) DO UPDATE SET attempted_at=excluded.attempted_at
        WHERE intelligence.price_refresh_state.attempted_at <= now() - interval '6 hours'
        RETURNING symbol
    """), dict(provider=PROVIDER,symbol=symbol)).first()
    if not claimed:
        return "cooldown"
    allowed = db.execute(text("""
        INSERT INTO intelligence.price_refresh_budget(provider,budget_date,requests)
        VALUES (:provider,:today,1)
        ON CONFLICT(provider,budget_date) DO UPDATE SET requests=intelligence.price_refresh_budget.requests+1
        WHERE intelligence.price_refresh_budget.requests < :budget
        RETURNING requests
    """), dict(provider=PROVIDER,today=today,budget=DAILY_BUDGET)).first()
    return "claimed" if allowed else "budget-exhausted"


def price_history(dsn, symbol, days=180, fetch=fetch_candles):
    if not provider_enabled():
        return {"state":"disabled","prices":[]}
    if not valid_symbol(symbol) or not 1 <= days <= LOOKBACK_DAYS:
        return {"state":"unsupported","prices":[]}
    today = datetime.now(timezone.utc).date()
    engine = engine_for(dsn)
    try:
        with engine.begin() as db:
            exchange = db.execute(text("SELECT exchange FROM legacy_analytics.tickers WHERE symbol=:symbol"),
                                  {"symbol":symbol}).scalar()
            # First release only validated US-listed USD equities; no currency guessing for international tickers.
            if not exchange or exchange.upper() not in US_EXCHANGES:
                return {"state":"unsupported","prices":[]}
            rows = read_prices(db,symbol,days,today)
            latest = db.execute(text("""
                SELECT min(trading_date),max(trading_date) FROM intelligence.daily_prices
                WHERE provider=:provider AND symbol=:symbol
            """),dict(provider=PROVIDER,symbol=symbol)).one()
            oldest, newest = latest
            fresh = newest is not None and newest >= today-timedelta(days=1)
            covered = oldest is not None and oldest <= today-timedelta(days=days-1)
            if fresh and covered:
                return {"state":"cached","prices":rows}
            claim = claim_refresh(db,symbol,today)
        if claim != "claimed":
            return {"state":claim,"prices":rows}
        # Initial cache fills a bounded year; subsequent calls fetch missing tail plus overlap.
        start = today-timedelta(days=LOOKBACK_DAYS)
        if covered and newest is not None:
            start = max(start,newest-timedelta(days=7))
        try:
            batch = fetch(symbol,start,today)
            if batch:
                with engine.begin() as db:
                    db.execute(text("""
                        INSERT INTO intelligence.daily_prices
                        (provider,symbol,trading_date,currency,price_kind,open_price,high_price,low_price,close_price,volume,retrieved_at)
                        VALUES (:provider,:symbol,:trading_date,:currency,:price_kind,:open_price,:high_price,:low_price,:close_price,:volume,:retrieved_at)
                        ON CONFLICT(provider,symbol,trading_date) DO UPDATE SET
                          open_price=excluded.open_price,high_price=excluded.high_price,
                          low_price=excluded.low_price,close_price=excluded.close_price,
                          volume=excluded.volume,retrieved_at=excluded.retrieved_at
                    """),batch)
                    rows = read_prices(db,symbol,days,today)
            return {"state":"refreshed" if batch else "no-data","prices":rows}
        except Exception:
            # Preserve existing observations; never substitute mock prices.
            return {"state":"provider-unavailable","prices":rows}
    finally:
        engine.dispose()


def refresh_active(dsn):
    if not provider_enabled():
        return {"state":"disabled","requested":0,"refreshed":0}
    engine = engine_for(dsn)
    try:
        with engine.begin() as db:
            # Use recent live event-linked activity, falling back to last available archived mention window.
            symbols = db.execute(text("""
                WITH active AS (
                    SELECT unnest(symbols) AS symbol,count(*) AS mentions
                    FROM intelligence.events WHERE published_at >= now()-interval '7 days'
                    GROUP BY 1
                ), archive AS (
                    SELECT ticker AS symbol,sum(mention_count) AS mentions
                    FROM legacy_analytics.daily_sentiment
                    WHERE summary_date >= (SELECT max(summary_date)-6 FROM legacy_analytics.daily_sentiment)
                    GROUP BY ticker
                )
                SELECT t.symbol FROM legacy_analytics.tickers t
                LEFT JOIN active a ON a.symbol=t.symbol LEFT JOIN archive b ON b.symbol=t.symbol
                WHERE (a.mentions IS NOT NULL OR b.mentions IS NOT NULL)
                  AND upper(t.exchange) IN ('NASDAQ','NYSE','NYSE ARCA','AMEX','NYSE AMERICAN','NASDAQGS','NASDAQGM','NASDAQCM')
                  AND t.symbol ~ '^[A-Z][A-Z0-9-]{0,14}$'
                ORDER BY a.mentions DESC NULLS LAST,b.mentions DESC NULLS LAST,t.symbol LIMIT 50
            """)).scalars().all()
    finally:
        engine.dispose()
    def one(symbol):
        try:
            return price_history(dsn,symbol,180)["state"]
        except Exception:
            return "failed"
    with ThreadPoolExecutor(max_workers=4) as pool:
        states = list(pool.map(one,symbols))
    return {"state":"complete","requested":len(symbols),"refreshed":states.count("refreshed"),
            "outcomes":{state:states.count(state) for state in set(states)}}
