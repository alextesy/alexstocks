"""Swap structured inference without changing research, storage, or replay."""
import json
import os
from dataclasses import dataclass, field
from typing import Any, Protocol, TypeVar

import httpx
from pydantic import BaseModel

Output = TypeVar("Output", bound=BaseModel)


class ResearchRuntime(Protocol):
    harness: str
    model: str

    def generate(
        self, output: type[Output], instructions: str, payload: dict[str, Any],
    ) -> Output: ...


@dataclass(frozen=True)
class PydanticRuntime:
    model: str
    harness = "pydantic-ai"

    def generate(self, output, instructions, payload):
        from pydantic_ai import Agent
        from pydantic_ai.usage import UsageLimits

        agent = Agent(self.model, output_type=output, instructions=instructions)
        return agent.run_sync(
            json.dumps(payload, default=str),
            usage_limits=UsageLimits(request_limit=3),
        ).output


@dataclass(frozen=True)
class DirectRuntime:
    model: str
    base_url: str
    api_key: str = field(repr=False)
    harness = "openai-compatible"

    def generate(self, output, instructions, payload):
        response = httpx.post(
            self.base_url.rstrip("/") + "/chat/completions",
            headers={"Authorization": f"Bearer {self.api_key}"},
            json={
                "model": self.model,
                "messages": [
                    {"role": "system", "content": instructions},
                    {"role": "user", "content": json.dumps(payload, default=str)},
                ],
                "response_format": {
                    "type": "json_schema",
                    "json_schema": {
                        "name": output.__name__,
                        "schema": output.model_json_schema(),
                    },
                },
            },
            timeout=30,
        )
        response.raise_for_status()
        return output.model_validate_json(response.json()["choices"][0]["message"]["content"])


def configured_runtimes() -> tuple[ResearchRuntime, ResearchRuntime]:
    def build(prefix: str, fallback: ResearchRuntime | None = None) -> ResearchRuntime:
        harness = os.getenv(prefix + "_HARNESS", fallback.harness if fallback else "pydantic-ai")
        model = os.getenv(prefix + "_MODEL", fallback.model if fallback else "")
        if not model:
            raise ValueError(f"Missing {prefix}_MODEL")
        if harness == "pydantic-ai":
            return PydanticRuntime(model)
        if harness == "openai-compatible":
            base_url = os.getenv(prefix + "_BASE_URL")
            api_key = os.getenv(prefix + "_API_KEY")
            if isinstance(fallback, DirectRuntime):
                base_url = base_url or fallback.base_url
                api_key = api_key or (fallback.api_key if base_url == fallback.base_url else None)
            if not base_url or not api_key:
                raise ValueError(f"Missing {prefix} endpoint or API key")
            return DirectRuntime(model, base_url, api_key)
        raise ValueError(f"Unknown research harness: {harness}")

    brief = build("MARKET_RESEARCH")
    return brief, build("MARKET_REVIEW", brief)
