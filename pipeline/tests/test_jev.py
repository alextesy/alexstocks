import io
import json
import os
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app import app
from alexstocks_pipeline.jev import JevProvider,MODEL
from alexstocks_pipeline.classify import make_input,approved_sources,classify_recent

class JevTests(unittest.TestCase):
    def test_adapter_contract(self):
        request=make_input({"source":"sec","external_id":"x","title":"Apple files report","symbols":["AAPL"]})
        def transport(req,timeout):
            self.assertEqual(req.full_url,"https://api.typesafe.ai/v1/systemone")
            payload=json.loads(req.data)
            self.assertEqual(payload["model"],MODEL)
            self.assertEqual(set(payload["questions"]),{q.id for q in request.questions})
            answers={q.id:{"type":"choice","probabilities":{v:float(i==0) for i,v in enumerate(q.options)}} for q in request.questions}
            return io.BytesIO(json.dumps({"model":MODEL,"answers":answers,"usage":{"input_tokens":500,"output_tokens":100}}).encode())
        result=JevProvider("fixture",transport).decide(request)
        self.assertAlmostEqual(result.cost_usd,0.000021)
        self.assertEqual(result.probabilities["ticker_0_stance"]["bullish"],1)
    def test_permissions_and_gate(self):
        with patch.dict(os.environ,{"JEV_ENABLED":"false","JEV_APPROVED_SOURCES":"sec,federal-reserve,unknown"}):
            self.assertEqual(approved_sources(),["federal-reserve","sec"])
            self.assertEqual(classify_recent("unused")["state"],"disabled")
        with patch.dict(os.environ,{"CRON_SECRET":"fixture","JEV_ENABLED":"false"}):
            client=TestClient(app)
            self.assertEqual(client.get("/api/classify/recent").status_code,401)
            self.assertEqual(client.get("/api/classify/recent",headers={"Authorization":"Bearer fixture"}).json()["state"],"disabled")
    def test_versioned_content_identity(self):
        row={"source":"sec","external_id":"x","title":"title","symbols":["MSFT","AAPL"]}
        self.assertEqual(make_input(row).content_hash,make_input(dict(row,symbols=["AAPL","MSFT"])).content_hash)
        self.assertNotEqual(make_input(row).content_hash,make_input(dict(row,title="new")).content_hash)
