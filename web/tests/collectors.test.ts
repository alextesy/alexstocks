import assert from "node:assert/strict";
import { test } from "node:test";
import { linkTitle } from "../lib/universe";
import { HackerNewsSource } from "../lib/sources/hacker-news";
import { SecSource } from "../lib/sources/sec";
import { GET as ingestRoute } from "../app/api/ingest/[source]/route";

test("ticker matching is conservative and deduplicated", () => {
  assert.deepEqual(linkTitle("NVIDIA and $NVDA versus Tesla"), ["NVDA", "TSLA"]);
  assert.deepEqual(linkTitle("Apple pie and AMD"), []);
  assert.deepEqual(linkTitle("$AAPL and $AMD"), ["AMD", "AAPL"]);
  assert.deepEqual(linkTitle("$NVDAX"), []);
});

test("HN adapter filters invalid stories and preserves pagination", async (t) => {
  const fixture: Record<string, unknown> = {
    "topstories.json": [1, 2, 3],
    "item/1.json": {id: 1, type: "story", title: "NVIDIA", time: 1700000000},
    "item/2.json": {id: 2, type: "story", deleted: true},
  };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = url.replace("https://hacker-news.firebaseio.com/v0/", "");
    assert.ok(Object.hasOwn(fixture, path));
    return Response.json(fixture[path]);
  });
  const page = await new HackerNewsSource().fetchPage({limit: 2});
  assert.equal(page.nextCursor, 2);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].externalId, "1");
  assert.equal(page.items[0].publishedAt, "2023-11-14T22:13:20.000Z");
  await assert.rejects(new HackerNewsSource().fetchPage({limit: 21}), /Invalid page/);
});

test("SEC adapter maps filing IDs and timestamps", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://data.sec.gov/submissions/CIK0001045810.json");
    assert.equal(new Headers(options.headers).get("User-Agent"), "CI test test@example.invalid");
    return Response.json({name: "NVIDIA", filings: {recent: {
      accessionNumber: ["0001045810-24-000001"], filingDate: ["2024-01-02"],
      acceptanceDateTime: ["2024-01-02T12:00:00Z"], form: ["8-K"], primaryDocument: ["report.htm"]
    }}});
  });
  const page = await new SecSource({cik: "1045810", symbol: "NVDA"}, "CI test test@example.invalid").fetchPage({limit: 1});
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].canonicalUrl, "https://www.sec.gov/Archives/edgar/data/1045810/000104581024000001/report.htm");
  assert.deepEqual(page.items[0].symbols, ["NVDA"]);
  assert.equal(page.items[0].publishedAt, "2024-01-02T12:00:00.000Z");
  assert.equal(page.nextCursor, undefined);
  assert.throws(() => new SecSource({cik: "1045810", symbol: "NVDA"}, "missing-contact"));
});

test("ingestion route rejects unauthenticated and unknown sources", async () => {
  const old = process.env.CRON_SECRET;
  const secret = "ci-fixture-not-a-real-secret-000000";
  try {
    process.env.CRON_SECRET = secret;
    const params = Promise.resolve({source: "unknown"});
    const request = new Request("http://localhost/api/ingest/unknown");
    assert.equal((await ingestRoute(request, {params})).status, 401);
    const authenticated = new Request(request.url, {headers: {authorization: "Bearer " + secret}});
    assert.equal((await ingestRoute(authenticated, {params})).status, 404);
  } finally {
    if (old === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = old;
  }
});
