"""Bounded incremental collectors; no model calls or historical scans."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import json
import os
import re
import time
from urllib.parse import quote, urlencode, urljoin, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET
from .models import SourceEvent, safe_url, stable_id, utc

COMPANIES = (
    ("NVDA", "1045810", ("NVIDIA",)), ("TSLA", "1318605", ("Tesla",)),
    ("MSFT", "789019", ("Microsoft",)), ("PLTR", "1321655", ("Palantir",)),
    ("AMD", "2488", ("Advanced Micro Devices",)), ("AAPL", "320193", ()),
)
HN = "https://hacker-news.firebaseio.com/v0/"
FED_FEEDS = {
    "monetary-policy": "https://www.federalreserve.gov/feeds/press_monetary.xml",
    "speeches-and-testimony": "https://www.federalreserve.gov/feeds/speeches_and_testimony.xml",
}
PROVIDERS = ("hacker-news", "sec", "federal-reserve", "finnhub")

def fetch_bytes(url: str, headers: dict[str, str] | None = None) -> bytes:
    with urlopen(Request(url, headers=headers or {}), timeout=12) as response:
        data = response.read(4_000_001)
    if len(data) > 4_000_000:
        raise ValueError("source response exceeds limit")
    return data

def fetch_json(url: str, headers: dict[str, str] | None = None):
    return json.loads(fetch_bytes(url, headers))

def link_title(title: str) -> tuple[str, ...]:
    return tuple(symbol for symbol, _, aliases in COMPANIES if
                 re.search(r"(?<![A-Za-z0-9_])\$" + re.escape(symbol) + r"(?![A-Za-z0-9_])", title, re.I)
                 or any(re.search(r"\b" + re.escape(alias) + r"\b", title, re.I) for alias in aliases))

def collect_hn() -> list[SourceEvent]:
    ids = list(dict.fromkeys(fetch_json(HN + "topstories.json")[:20] +
                            fetch_json(HN + "newstories.json")[:20]))
    if any(not isinstance(i, int) or i < 1 for i in ids):
        raise ValueError("invalid HN identity")
    with ThreadPoolExecutor(max_workers=5) as pool:
        stories = list(pool.map(lambda i: fetch_json(HN + f"item/{i}.json"), ids))
    events = []
    for item in stories:
        if not item or item.get("deleted") or item.get("dead") or item.get("type") != "story" or not item.get("title"):
            continue
        events.append(SourceEvent("hacker-news", str(item["id"]), f"https://news.ycombinator.com/item?id={item['id']}",
                                  datetime.fromtimestamp(item["time"], timezone.utc), item["title"],
                                  link_title(item["title"]), {"score": item.get("score"), "comments": item.get("descendants")}))
    return events

def parse_sec(data: dict, symbol: str, cik: str) -> list[SourceEvent]:
    rows = data["filings"]["recent"]
    events = []
    for index, accession in enumerate(rows["accessionNumber"][:10]):
        doc = rows["primaryDocument"][index]
        if not re.fullmatch(r"\d{10}-\d{2}-\d{6}", accession) or not doc:
            continue
        precision = "datetime"
        try:
            published = utc(datetime.fromisoformat(rows["acceptanceDateTime"][index].replace("Z", "+00:00")))
        except (KeyError, IndexError, TypeError, ValueError, AttributeError):
            published = datetime.fromisoformat(rows["filingDate"][index]).replace(tzinfo=timezone.utc)
            precision = "date"
        form = rows["form"][index]
        url = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{accession.replace('-', '')}/{quote(doc, safe='/')}"
        events.append(SourceEvent("sec", accession, url, published, f"{data['name']} — {form}",
                                  (symbol,), {"form": form, "timestampPrecision": precision}))
    return events

def collect_sec() -> list[SourceEvent]:
    agent = os.environ.get("SEC_USER_AGENT", "")
    if "@" not in agent:
        raise ValueError("SEC contact user agent required")
    events = []
    for symbol, cik, _ in COMPANIES:
        data = fetch_json(f"https://data.sec.gov/submissions/CIK{cik.zfill(10)}.json", {"User-Agent": agent, "Accept": "application/json"})
        events.extend(parse_sec(data, symbol, cik))
        time.sleep(0.2)
    return events

def parse_fed(data: bytes, feed: str) -> list[SourceEvent]:
    if re.search(br"<!\s*(DOCTYPE|ENTITY)", data, re.I):
        raise ValueError("DTD prohibited")
    root = ET.fromstring(data)
    channel = root.find("channel")
    if root.tag != "rss" or channel is None:
        raise ValueError("invalid Fed RSS")
    events = []
    for item in channel.findall("item")[:50]:
        title, link, date = (item.findtext(key, "").strip() for key in ("title", "link", "pubDate"))
        if not all((title, link, date)):
            continue
        try:
            url = safe_url(urljoin("https://www.federalreserve.gov", link))
            published = utc(parsedate_to_datetime(date))
        except (ValueError, TypeError, OverflowError):
            continue
        if urlsplit(url).hostname != "www.federalreserve.gov" or not url.startswith("https:"):
            continue
        events.append(SourceEvent("federal-reserve", stable_id(url), url, published, title, (),
                                  {"publisher": "Federal Reserve", "feed": feed}))
    return events

def collect_fed() -> list[SourceEvent]:
    return [event for feed, url in FED_FEEDS.items() for event in parse_fed(fetch_bytes(url), feed)]

def parse_news(data: list, symbol: str) -> list[SourceEvent]:
    if not isinstance(data, list):
        raise ValueError("invalid news response")
    events = []
    for item in data[:100]:
        try:
            if not isinstance(item["id"], int) or not isinstance(item["headline"], str) or not item["headline"].strip():
                continue
            url = safe_url(item["url"])
            published = datetime.fromtimestamp(item["datetime"], timezone.utc)
        except (ValueError, KeyError, TypeError, OverflowError, OSError):
            continue
        events.append(SourceEvent("finnhub", str(item["id"]), url, published, item["headline"], (symbol,),
                                  {"publisher": item.get("source"), "category": item.get("category")}))
    return events

def collect_news() -> list[SourceEvent]:
    if os.environ.get("FINNHUB_USAGE_APPROVED") != "true" or not os.environ.get("FINNHUB_API_KEY"):
        raise ValueError("Finnhub usage approval and API key required")
    now = datetime.now(timezone.utc).date()
    events = []
    for symbol, _, _ in COMPANIES:
        query = urlencode({"symbol": symbol, "from": now - timedelta(days=2), "to": now})
        events.extend(parse_news(fetch_json("https://finnhub.io/api/v1/company-news?" + query,
                                            {"X-Finnhub-Token": os.environ["FINNHUB_API_KEY"]}), symbol))
    return events

def collect(provider: str) -> list[SourceEvent]:
    return {"hacker-news": collect_hn, "sec": collect_sec, "federal-reserve": collect_fed,
            "finnhub": collect_news}[provider]()
