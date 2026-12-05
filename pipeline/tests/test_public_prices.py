import os
import unittest
from datetime import date,datetime,timezone
from unittest.mock import patch
from fastapi.testclient import TestClient
from app import app
from alexstocks_pipeline.public_prices import parse_candles,price_history,provider_enabled,valid_symbol

class PublicPriceTests(unittest.TestCase):
    def test_disabled_no_database_or_network(self):
        with patch.dict(os.environ,{"PUBLIC_PRICE_PROVIDER":"finnhub","FINNHUB_PRICE_USAGE_APPROVED":"false"}),patch("alexstocks_pipeline.public_prices.engine_for") as engine:
            self.assertFalse(provider_enabled())
            self.assertEqual(price_history("unused","AAPL"),{"state":"disabled","prices":[]})
            engine.assert_not_called()

    def test_candles_validate_and_preserve_provenance(self):
        day=date(2025,1,2)
        stamp=int(datetime(2025,1,2,tzinfo=timezone.utc).timestamp())
        data={"s":"ok","t":[stamp,stamp+86400],"o":[10,10],"h":[12,1],"l":[9,9],"c":[11,11],"v":[100,100]}
        rows=parse_candles("AAPL",data,day,date(2025,1,4),datetime.now(timezone.utc))
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["currency"],"USD")
        self.assertEqual(rows[0]["provider"],"finnhub")
        self.assertFalse(valid_symbol("AAPL;DROP"))

    def test_malformed_candle_response(self):
        with self.assertRaises(ValueError):
            parse_candles("AAPL",{"s":"ok"},date(2025,1,2),date(2025,1,4),datetime.now(timezone.utc))

    def test_worker_auth_separate_and_disabled(self):
        with patch.dict(os.environ,{"PRICE_REFRESH_SECRET":"fixture-price","CRON_SECRET":"fixture-cron","PUBLIC_PRICE_PROVIDER":"","PYTHON_PIPELINE_ENABLED":"true"}):
            client=TestClient(app)
            self.assertEqual(client.get("/api/prices/AAPL/history").status_code,401)
            self.assertEqual(client.get("/api/prices/AAPL/history",headers={"Authorization":"Bearer fixture-cron"}).status_code,401)
            self.assertEqual(client.get("/api/prices/AAPL/history",headers={"Authorization":"Bearer fixture-price"}).json()["state"],"disabled")
            self.assertEqual(client.get("/api/prices/refresh-active",headers={"Authorization":"Bearer fixture-cron"}).json()["state"],"disabled")
