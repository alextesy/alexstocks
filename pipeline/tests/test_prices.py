from datetime import date, datetime, timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock

from alexstocks_pipeline.prices import collect_prices, normalize_symbols, validate_range, write_private_csv


START, END = date(2025, 1, 2), date(2025, 1, 6)
VALID = {"Open": 10, "High": 12, "Low": 9, "Close": 11, "Volume": 100}


class Frame:
    def __init__(self, rows):
        self.rows = rows

    def iterrows(self):
        return iter(self.rows)


class YFRateLimitError(Exception):
    pass


class PriceTests(unittest.TestCase):
    def test_symbols_and_bounds(self):
        self.assertEqual(normalize_symbols(["aapl", "AAPL", "BRK-B"]), ["AAPL", "BRK-B"])
        with self.assertRaises(ValueError):
            normalize_symbols(["AAPL;bad"])
        with self.assertRaises(ValueError):
            validate_range(date(2024, 1, 1), date(2025, 1, 1))

    def test_normalizes_only_valid_source_rows(self):
        stamp = datetime(2025, 1, 2, tzinfo=timezone.utc)
        frame = Frame([
            (stamp, VALID),
            (datetime(2025, 1, 3), dict(VALID, Close=float("nan"))),
            (datetime(2025, 1, 4), dict(VALID, High=1)),
            (datetime(2025, 1, 6), VALID),
        ])
        bars, failures = collect_prices(["AAPL"], START, END, history=lambda *_: frame)
        self.assertEqual(failures, {})
        self.assertEqual(len(bars), 1)
        self.assertEqual(bars[0].trading_date, START)
        self.assertEqual(bars[0].close_price, 11)
        self.assertEqual(bars[0].source, "yahoo-finance")

    def test_rate_limit_stops_remaining_requests(self):
        history = Mock(side_effect=YFRateLimitError)
        bars, failures = collect_prices(["AAPL", "MSFT"], START, END, history=history, sleep=Mock())
        self.assertEqual(bars, [])
        self.assertEqual(failures["MSFT"], "skipped_rate_limit")
        history.assert_called_once()

    def test_local_csv_never_overwrites(self):
        frame = Frame([(datetime(2025, 1, 2), VALID)])
        bars, _ = collect_prices(["AAPL"], START, END, history=lambda *_: frame)
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "prices.csv"
            write_private_csv(p, bars)
            self.assertIn("yahoo-finance", p.read_text())
            with self.assertRaises(FileExistsError):
                write_private_csv(p, bars)


if __name__ == "__main__":
    unittest.main()
