"""TypeSafe System One adapter; no automatic retries or configurable destination."""
import json
import os
from urllib.request import Request, urlopen
from .decisions import DecisionInput, DecisionResult, validate_result

MODEL = "jev-1.14.0"
ENDPOINT = "https://api.typesafe.ai/v1/systemone"
INPUT_USD_PER_TOKEN = 0.042 / 1_000_000


class JevProvider:
    name = "jev"

    def __init__(self, api_key=None, transport=urlopen):
        self.api_key = api_key or os.getenv("TYPESAFE_API_KEY")
        if not self.api_key:
            raise ValueError("TypeSafe API key required")
        self.transport = transport

    def decide(self, request: DecisionInput) -> DecisionResult:
        payload = {
            "model": MODEL,
            "state": {"content": request.text, "scope": "headline only; do not infer missing facts"},
            "questions": {
                q.id: {"type": "choice", "instructions": q.prompt,
                       "criteria": {opt: opt.replace("_", " ") for opt in q.options}}
                for q in request.questions
            },
        }
        raw = json.dumps(payload).encode()
        if len(raw)>24000:
            raise ValueError("decision request exceeds size limit")
        req = Request(ENDPOINT, data=raw, headers={
            "Authorization": "Bearer "+self.api_key, "Content-Type": "application/json"
        }, method="POST")
        with self.transport(req, timeout=10) as response:
            body = response.read(200001)
        if len(body)>200000:
            raise ValueError("decision response too large")
        result = json.loads(body)
        if result.get("model") != MODEL:
            raise ValueError("unexpected model version")
        answers = result["answers"]
        if any(a.get("type")!="choice" for a in answers.values()):
            raise ValueError("unexpected answer type")
        usage = result.get("usage", {})
        tokens = usage.get("input_tokens")
        output = usage.get("output_tokens")
        if type(tokens) is not int or tokens<0 or type(output) is not int or output<0:
            raise ValueError("missing token usage")
        return validate_result(request, DecisionResult(
            provider=self.name, model_version=MODEL,
            question_set_version=request.question_set_version,
            probabilities={k:v["probabilities"] for k,v in answers.items()},
            input_tokens=tokens, output_tokens=output, cost_usd=tokens*INPUT_USD_PER_TOKEN,
        ))
