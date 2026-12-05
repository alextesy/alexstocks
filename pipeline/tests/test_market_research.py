import unittest
from unittest.mock import patch

import httpx

from alexstocks_pipeline.research import selection_errors, select_evidence, validate_brief
from alexstocks_pipeline.research_model import Brief, Finding, write_brief
from alexstocks_pipeline.research_runtime import DirectRuntime, PydanticRuntime, configured_runtimes


class ResearchTests(unittest.TestCase):
    def finding(self, symbol="ABC", ids=None):
        return Finding(symbol=symbol, headline="Filing", observation="A new filing appeared.",
                       selection_reason="Primary evidence", followup_question="Any new filings?",
                       evidence_ids=ids or [1])

    def test_citations_are_local_to_candidate(self):
        candidates = select_evidence([{"symbol": "ABC"}, {"symbol": "XYZ"}, {"symbol": "XYZ"}])
        self.assertEqual(len(validate_brief(Brief(highlights=[self.finding()], skipped=[{"symbol": "XYZ", "reason": "Thin coverage"}]), candidates)), 1)
        with self.assertRaises(ValueError):
            validate_brief(Brief(highlights=[self.finding(ids=[2])], skipped=[]), candidates)

    def test_duplicate_highlights_are_rejected(self):
        with self.assertRaises(ValueError):
            validate_brief(Brief(highlights=[self.finding(), self.finding()], skipped=[]), {"ABC": [{"id": 1}]})

    def test_replay_counts_false_positives_and_misses_separately(self):
        self.assertEqual(selection_errors([self.finding()], {"XYZ"}), (1, 1))
        self.assertEqual(selection_errors([self.finding()], {"ABC"}), (0, 0))


    def test_direct_runtime_uses_the_shared_schema(self):
        runtime = DirectRuntime("test-model", "https://example.com/v1/", "test-key")
        response = httpx.Response(
            200, json={"choices": [{"message": {"content": '{"highlights":[],"skipped":[]}'}}]},
            request=httpx.Request("POST", "https://example.com/v1/chat/completions"),
        )
        with patch("httpx.post", return_value=response) as post:
            self.assertEqual(write_brief(runtime, "Test playbook", {}).highlights, [])
        self.assertEqual(post.call_args.args[0], "https://example.com/v1/chat/completions")
        self.assertEqual(post.call_args.kwargs["json"]["response_format"]["json_schema"]["schema"],
                         Brief.model_json_schema())

    def test_runtime_and_model_can_be_selected_per_task(self):
        with patch.dict("os.environ", {
            "MARKET_RESEARCH_HARNESS": "openai-compatible",
            "MARKET_RESEARCH_MODEL": "small-model",
            "MARKET_RESEARCH_BASE_URL": "https://example.com/v1",
            "MARKET_RESEARCH_API_KEY": "test-key",
            "MARKET_REVIEW_HARNESS": "pydantic-ai",
            "MARKET_REVIEW_MODEL": "openai:review-model",
        }, clear=True):
            brief, review = configured_runtimes()
        self.assertIsInstance(brief, DirectRuntime)
        self.assertEqual(brief.model, "small-model")
        self.assertEqual(review, PydanticRuntime("openai:review-model"))
