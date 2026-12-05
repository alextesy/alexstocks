import unittest
from datetime import datetime, timezone
from dataclasses import replace
from unittest.mock import patch
from alexstocks_pipeline.models import SourceEvent, normalize, normalize_batch, PredictionObservation
from alexstocks_pipeline.sources import parse_fed, parse_news, parse_sec, collect_hn, link_title
from alexstocks_pipeline.decisions import ARTICLE_QUESTIONS, DecisionInput, DecisionResult, validate_result

NOW = datetime(2026, 11, 2, tzinfo=timezone.utc)
BASE = SourceEvent("finnhub", "42", "https://example.org/story#fragment", NOW, " Earnings ", ("nvda", "NVDA"), {"publisher": "Example", "author": "not retained"})

class PipelineTest(unittest.TestCase):
    def test_normalization(self):
        (event,) = normalize_batch([BASE, replace(BASE, symbols=("AMD",))], "finnhub")
        self.assertEqual(event.external_id, "finnhub:42")
        self.assertEqual(event.source, "news")
        self.assertEqual(event.symbols, ("AMD", "NVDA"))
        self.assertEqual(event.canonical_url, "https://example.org/story")
        self.assertNotIn("author", event.metadata)
        self.assertEqual(normalize(replace(BASE, provider="sec")).external_id, "42")
        self.assertNotEqual(normalize(replace(BASE, provider="federal-reserve")).external_id, event.external_id)
        with self.assertRaises(ValueError):
            normalize(replace(BASE, canonical_url="javascript:alert(1)"))
        with self.assertRaises(ValueError):
            normalize(replace(BASE, published_at=NOW.replace(tzinfo=None)))

    def test_hn(self):
        fixture = {"topstories.json": [1, 2], "newstories.json": [1],
                   "item/1.json": {"id": 1, "type": "story", "title": "NVIDIA and $AMD", "time": 1700000000},
                   "item/2.json": {"id": 2, "deleted": True}}
        with patch("alexstocks_pipeline.sources.fetch_json", side_effect=lambda url: fixture[url.split("/v0/")[1]]):
            (event,) = collect_hn()
        self.assertEqual(event.symbols, ("NVDA", "AMD"))
        self.assertEqual(link_title("Apple pie and AMD"), ())

    def test_sec(self):
        data = {"name": "NVIDIA", "filings": {"recent": {"accessionNumber": ["0001045810-24-000001"],
                "filingDate": ["2024-01-02"], "acceptanceDateTime": ["2024-01-02T12:00:00Z"], "primaryDocument": ["report.htm"], "form": ["8-K"]}}}
        (event,) = parse_sec(data, "NVDA", "1045810")
        self.assertEqual(event.metadata["timestampPrecision"], "datetime")
        self.assertTrue(event.canonical_url.endswith("/000104581024000001/report.htm"))
        del data["filings"]["recent"]["acceptanceDateTime"]
        self.assertEqual(parse_sec(data, "NVDA", "1045810")[0].metadata["timestampPrecision"], "date")

    def test_fed(self):
        data = b"<rss><channel><item><title>Policy statement</title><link>https://www.federalreserve.gov/news.htm</link><pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate></item></channel></rss>"
        (event,) = parse_fed(data, "monetary-policy")
        self.assertEqual(normalize(event).metadata["kind"], "official_announcement")
        with self.assertRaises(ValueError):
            parse_fed(b"<!DOCTYPE rss><rss><channel/></rss>", "test")

    def test_news(self):
        (event,) = parse_news([{"id": 42, "headline": "Earnings", "url": "https://example.org/news", "datetime": 1793527200, "summary": "not retained"}], "NVDA")
        self.assertEqual(event.symbols, ("NVDA",))
        self.assertNotIn("summary", event.metadata)

    def test_prediction(self):
        observation = PredictionObservation("kalshi", "market", "yes", "Example?", NOW, 0.42, "midpoint")
        self.assertEqual(observation.probability, 0.42)
        with self.assertRaises(ValueError):
            replace(observation, probability=42)
        with self.assertRaises(ValueError):
            replace(observation, volume=100)

    def test_decisions(self):
        request = DecisionInput("event", "hash", "Synthetic text", ARTICLE_QUESTIONS)
        result = DecisionResult("fixture", "test-1", request.question_set_version,
                  {q.id: {o: 1/len(q.options) for o in q.options} for q in request.questions})
        self.assertEqual(validate_result(request, result), result)
        with self.assertRaises(ValueError):
            validate_result(request, replace(result, probabilities={}))
