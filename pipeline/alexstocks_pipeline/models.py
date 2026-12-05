from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from hashlib import sha256
import math
import re
from typing import Mapping
from urllib.parse import urlsplit, urlunsplit

FAMILIES = {"sec": "sec", "hacker-news": "hacker-news", "federal-reserve": "news",
            "finnhub": "news", "reddit": "reddit"}
KINDS = {"sec": "filing", "hacker-news": "discussion", "federal-reserve": "official_announcement",
         "finnhub": "news", "reddit": "discussion"}
SYMBOL = re.compile(r"^[A-Z0-9.^=-]{1,24}$")
META_KEYS = {"score", "comments", "form", "timestampPrecision", "publisher", "feed", "category"}
Scalar = str | int | float | bool | None

@dataclass(frozen=True)
class SourceEvent:
    provider: str
    external_id: str
    canonical_url: str
    published_at: datetime
    title: str
    symbols: tuple[str, ...] = ()
    metadata: Mapping[str, Scalar] = field(default_factory=dict)

@dataclass(frozen=True)
class NormalizedEvent:
    source: str
    external_id: str
    canonical_url: str
    published_at: datetime
    title: str
    symbols: tuple[str, ...]
    metadata: Mapping[str, Scalar]

def safe_url(value: str) -> str:
    parts = urlsplit(value)
    if parts.scheme not in {"https", "http"} or not parts.hostname or parts.username or parts.password or len(value) > 4096:
        raise ValueError("invalid event URL")
    return urlunsplit((parts.scheme, parts.netloc, parts.path, parts.query, ""))

def stable_id(value: str) -> str:
    return sha256(value.encode()).hexdigest()

def utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("timestamp requires timezone")
    return value.astimezone(timezone.utc)

def normalize(event: SourceEvent) -> NormalizedEvent:
    provider = event.provider
    if provider not in FAMILIES:
        raise ValueError("unsupported provider")
    source = FAMILIES[provider]
    identity, title = event.external_id.strip(), event.title.strip()
    if not identity or len(identity) > 256 or not title or len(title) > 4096:
        raise ValueError("invalid event identity or title")
    symbols = tuple(sorted({s.strip().upper() for s in event.symbols if SYMBOL.fullmatch(s.strip().upper())}))
    metadata = {k: v for k, v in event.metadata.items() if k in META_KEYS and
                (v is None or isinstance(v, bool) or isinstance(v, str) and len(v) <= 4096
                 or isinstance(v, (int, float)) and math.isfinite(v))}
    metadata.update({"provider": provider, "kind": KINDS[provider], "normalizationVersion": 1,
                     "tickerLinkStatus": "candidate",
                     "timestampPrecision": "date" if metadata.get("timestampPrecision") == "date" else "datetime"})
    return NormalizedEvent(source, identity if provider == source else f"{provider}:{identity}",
                           safe_url(event.canonical_url), utc(event.published_at), title, symbols, metadata)

def normalize_batch(events: list[SourceEvent], provider: str) -> list[NormalizedEvent]:
    unique: dict[tuple[str, str], NormalizedEvent] = {}
    for raw in events:
        if raw.provider != provider:
            raise ValueError("provider mismatch")
        event = normalize(raw)
        key = (event.source, event.external_id)
        prior = unique.get(key)
        if prior:
            event = replace(event, symbols=tuple(sorted(set(event.symbols) | set(prior.symbols))))
        unique[key] = event
    return list(unique.values())

@dataclass(frozen=True)
class PredictionObservation:
    provider: str
    market_id: str
    outcome_id: str
    question: str
    observed_at: datetime
    probability: float
    price_kind: str
    volume: float | None = None
    volume_unit: str | None = None

    def __post_init__(self) -> None:
        if self.provider not in {"kalshi", "polymarket"} or not all((self.market_id, self.outcome_id, self.question.strip())):
            raise ValueError("invalid prediction identity")
        if self.price_kind not in {"last_trade", "midpoint", "bid", "ask"} or not math.isfinite(self.probability) or not 0 <= self.probability <= 1:
            raise ValueError("invalid probability")
        if self.volume is not None and (not math.isfinite(self.volume) or self.volume < 0 or self.volume_unit not in {"usd", "contracts"}):
            raise ValueError("volume needs a unit")
        object.__setattr__(self, "observed_at", utc(self.observed_at))
