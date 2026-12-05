"""Private research daily prices. No public API, cron or Neon writes."""
import argparse
import csv
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta, timezone
from math import isfinite
from pathlib import Path
import re
import sys
import time
from typing import Callable


@dataclass(frozen=True)
class DailyPrice:
    symbol: str
    trading_date: date
    open_price: float
    high_price: float
    low_price: float
    close_price: float
    volume: int
    retrieved_at: datetime
    source: str = "yahoo-finance"
    price_kind: str = "daily_ohlcv_auto_adjust_false"


def normalize_symbols(symbols: list[str]) -> list[str]:
    result = list(dict.fromkeys(s.strip().upper() for s in symbols))
    if not 1 <= len(result) <= 20:
        raise ValueError("provide 1–20 distinct Yahoo Finance symbols")
    if any(not re.fullmatch(r"[A-Z0-9^][A-Z0-9.^=\-]{0,19}", s) for s in result):
        raise ValueError("invalid symbol; use Yahoo Finance ticker syntax")
    return result


def validate_range(start: date, end: date) -> None:
    # End is exclusive. Exclude the current UTC date conservatively.
    if not 1 <= (end - start).days <= 31 or end > datetime.now(timezone.utc).date():
        raise ValueError("request 1–31 past calendar days; end is exclusive")


def normalize_frame(symbol, frame, start, end, retrieved_at):
    rows = {}
    for timestamp, record in frame.iterrows():
        session = timestamp.date()
        if not start <= session < end:
            continue
        try:
            o, h, l, c, v = (float(record[k]) for k in ("Open", "High", "Low", "Close", "Volume"))
            if not all(isfinite(x) for x in (o, h, l, c, v)):
                continue
            if min(o, h, l, c) <= 0 or v < 0 or not v.is_integer():
                continue
            if l > min(o, c) or h < max(o, c) or h < l:
                continue
        except (KeyError, ValueError, TypeError, OverflowError):
            continue
        rows[session] = DailyPrice(symbol, session, o, h, l, c, int(v), retrieved_at)
    return [rows[session] for session in sorted(rows)]


def yahoo_history(symbol, start, end):
    import yfinance as yf
    # Explicitly disable dividend adjustment and pre/post market bars.
    return yf.Ticker(symbol).history(
        start=start.isoformat(), end=end.isoformat(), interval="1d",
        auto_adjust=False, actions=False, prepost=False, timeout=10,
        raise_errors=True,
    )


def collect_prices(symbols, start, end, history: Callable = yahoo_history, sleep: Callable = time.sleep):
    symbols = normalize_symbols(symbols)
    validate_range(start, end)
    bars, failures = [], {}
    for i, symbol in enumerate(symbols):
        if i:
            sleep(2)
        try:
            frame = history(symbol, start, end)
            rows = normalize_frame(symbol, frame, start, end, datetime.now(timezone.utc))
            if not rows:
                failures[symbol] = "no_valid_rows"
            else:
                bars.extend(rows)
        except Exception as exc:
            failures[symbol] = type(exc).__name__
            # Stop the batch on rate limits rather than retrying or rotating identities.
            if "ratelimit" in type(exc).__name__.lower():
                for remaining in symbols[i + 1:]:
                    failures[remaining] = "skipped_rate_limit"
                break
    return bars, failures


def write_private_csv(path: Path, bars: list[DailyPrice]) -> None:
    # Refuse overwrites. Explicit user-chosen local output only.
    fields = list(DailyPrice.__dataclass_fields__)
    with path.open("x", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(asdict(bar) for bar in bars)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("symbols", nargs="+")
    parser.add_argument("--start", type=date.fromisoformat, required=True)
    parser.add_argument("--end", type=date.fromisoformat, required=True, help="exclusive")
    parser.add_argument("--output", type=Path, help="optional private local CSV; never commit it")
    args = parser.parse_args()
    try:
        symbols = normalize_symbols(args.symbols)
        validate_range(args.start, args.end)
    except ValueError as exc:
        parser.error(str(exc))
    try:
        import yfinance  # noqa: F401
    except ImportError:
        parser.error("install the optional research extra: pip install '.[research]'")
    bars, failures = collect_prices(symbols, args.start, args.end)
    if args.output and bars:
        try:
            write_private_csv(args.output, bars)
        except OSError as exc:
            print(f"Output failed: {type(exc).__name__}", file=sys.stderr)
            return 1
    print(f"symbols={len(symbols)} rows={len(bars)} failed={len(failures)}")
    for symbol, reason in failures.items():
        print(f"{symbol}: {reason}", file=sys.stderr)
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
