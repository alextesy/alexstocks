import os
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app import app


class WorkerTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.headers = {"Authorization": "Bearer fixture-secret"}
        self.env = patch.dict(os.environ, {
            "CRON_SECRET": "fixture-secret",
            "PYTHON_PIPELINE_ENABLED": "false",
            "FINNHUB_USAGE_APPROVED": "false",
            "DATABASE_URL": "postgresql://fixture.invalid/fixture",
        })
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_auth_required(self):
        self.assertEqual(self.client.get("/api/collect/hacker-news").status_code, 401)

    def test_health_and_disabled_writes(self):
        self.assertFalse(self.client.get("/health").json()["writes_enabled"])
        with patch("app.ingest") as ingest:
            self.assertEqual(self.client.get("/api/collect/hacker-news", headers=self.headers).json()["state"], "disabled")
            ingest.assert_not_called()

    def test_dry_run_no_database(self):
        with patch("app.collect", return_value=[]), patch("app.ingest") as ingest:
            self.assertEqual(self.client.get("/api/collect/hacker-news?dry_run=true", headers=self.headers).json()["state"], "dry-run")
            ingest.assert_not_called()

    def test_finnhub_requires_approval_even_for_dry_run(self):
        with patch("app.collect") as collect:
            self.assertEqual(self.client.get("/api/collect/finnhub?dry_run=true", headers=self.headers).json()["state"], "disabled")
            collect.assert_not_called()

    def test_enabled_writes(self):
        with patch.dict(os.environ, {"PYTHON_PIPELINE_ENABLED": "true"}), patch("app.ingest", return_value=("ok", 2)) as ingest:
            self.assertEqual(self.client.get("/api/collect/sec", headers=self.headers).json()["records"], 2)
            ingest.assert_called_once()

    def test_unknown_source(self):
        self.assertEqual(self.client.get("/api/collect/unknown", headers=self.headers).status_code, 404)
