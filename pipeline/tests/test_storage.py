import unittest
from uuid import UUID

from sqlalchemy.dialects import postgresql

from alexstocks_pipeline.storage import database_url, claim_statement, event_upsert_statement


class StorageTest(unittest.TestCase):
    def test_database_driver_and_options(self):
        url = database_url("postgresql://fixture:fixture@db.example.invalid/neondb?sslmode=require")
        self.assertEqual(url.drivername, "postgresql+psycopg")
        self.assertEqual(url.query["sslmode"], "require")
        with self.assertRaises(ValueError):
            database_url("sqlite:///fixture.db")

    def test_lease_statement_is_fenced(self):
        statement = claim_statement("hacker-news", UUID(int=1))
        query = str(statement.compile(dialect=postgresql.dialect()))
        self.assertIn("ON CONFLICT", query)
        self.assertIn("lease_until IS NULL", query)
        self.assertIn("lease_until <", query)
        self.assertIn("RETURNING", query)
        self.assertNotIn("hacker-news", query)

    def test_event_upsert_keeps_candidate_union(self):
        query = str(event_upsert_statement().compile(dialect=postgresql.dialect()))
        self.assertIn("ON CONFLICT (source, external_id) DO UPDATE", query)
        self.assertIn("intelligence.events.symbols || excluded.symbols", query)
