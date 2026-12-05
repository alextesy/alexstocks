"""Versioned classification interface, with no external inference calls."""
from dataclasses import dataclass
import math
from typing import Mapping, Protocol
from .models import SYMBOL

QUESTION_SET_VERSION = "finance-v1"

@dataclass(frozen=True)
class Question:
    id: str
    prompt: str
    options: tuple[str, ...]

ARTICLE_QUESTIONS = (
    Question("relevance", "Is this text financially relevant?", ("yes", "no", "unclear")),
    Question("type", "What is the main content type?", ("news", "analysis", "opinion", "question", "meme", "promotion", "official_disclosure", "other", "unclear")),
    Question("topic", "What is the primary financial topic?", ("earnings", "guidance", "valuation", "macro", "product", "competition", "regulation", "merger", "financing", "other", "unclear")),
    Question("substance", "How much useful financial reasoning or factual content is present?", ("low", "medium", "high", "unclear")),
    Question("claim_type", "How is the central claim presented, not whether it is true?", ("reported_fact", "rumor", "opinion", "prediction", "unclear")),
    Question("promotion", "Is this primarily promotional or spam-like?", ("yes", "no", "unclear")),
)

def ticker_questions(symbol: str) -> tuple[Question, ...]:
    if not SYMBOL.fullmatch(symbol):
        raise ValueError("invalid ticker")
    return (
        Question("ticker_relevance", f"Does the text materially refer to {symbol}?", ("yes", "no", "unclear")),
        Question("stance", f"What is the expressed investment stance toward {symbol}?", ("bullish", "bearish", "neutral", "unclear")),
        Question("direction", f"What future price direction is explicitly predicted for {symbol}?", ("up", "down", "flat", "no_prediction", "unclear")),
        Question("horizon", f"What explicit investment horizon is expressed for {symbol}?", ("intraday", "short_term", "long_term", "unspecified", "unclear")),
    )

@dataclass(frozen=True)
class DecisionInput:
    event_key: str
    content_hash: str
    text: str
    questions: tuple[Question, ...]
    ticker: str | None = None
    question_set_version: str = QUESTION_SET_VERSION

@dataclass(frozen=True)
class DecisionResult:
    provider: str
    model_version: str
    question_set_version: str
    probabilities: Mapping[str, Mapping[str, float]]
    input_tokens: int | None = None
    output_tokens: int | None = None
    cost_usd: float | None = None

class DecisionProvider(Protocol):
    name: str
    def decide(self, request: DecisionInput) -> DecisionResult: ...

def validate_result(request: DecisionInput, result: DecisionResult) -> DecisionResult:
    if not result.provider or not result.model_version or result.question_set_version != request.question_set_version:
        raise ValueError("invalid model provenance")
    if set(result.probabilities) != {q.id for q in request.questions}:
        raise ValueError("unexpected question IDs")
    for q in request.questions:
        values = result.probabilities[q.id]
        if set(values) != set(q.options) or any(not math.isfinite(v) or not 0 <= v <= 1 for v in values.values()) or abs(sum(values.values()) - 1) > 0.0001:
            raise ValueError("invalid distribution")
    return result
