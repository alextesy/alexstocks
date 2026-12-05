import assert from "node:assert/strict";
import {test} from "node:test";
import {normalizeBatch,normalizeEvent} from "../lib/sources/normalize";
import {parseFedFeed} from "../lib/sources/federal-reserve";
import {collectCompanyNews} from "../lib/sources/finnhub";
import {normalizePrediction} from "../lib/sources/prediction-market";
import {QUESTION_SET_VERSION,ARTICLE_QUESTIONS,validateResult} from "../lib/decisions/contract";
import {ingest} from "../lib/ingest";

const base={source:"news" as const,externalId:"42",canonicalUrl:"https://example.org/story#fragment",publishedAt:"2026-11-01T10:00:00+02:00",title:"  Earnings update  ",symbols:["nvda","NVDA"],metadata:{publisher:"Example",unknown:"discard"}};
test("normalization preserves legacy keys, separates provider namespaces and deduplicates candidate links",()=>{
  const [result]=normalizeBatch([base,{...base,symbols:["AMD"]}],"finnhub");
  assert.equal(result.external_id,"finnhub:42");
  assert.equal(result.published_at,"2026-11-01T08:00:00.000Z");
  assert.equal(result.canonical_url,"https://example.org/story");
  assert.deepEqual(result.symbols,["AMD","NVDA"]);
  assert.equal(result.metadata.provider,"finnhub");
  assert.ok(!Object.hasOwn(result.metadata,"unknown"));
  assert.notEqual(normalizeEvent(base,"federal-reserve").external_id,result.external_id);
  assert.equal(normalizeEvent({...base,source:"sec"},"sec").external_id,"42");
  assert.throws(()=>normalizeEvent({...base,canonicalUrl:"javascript:alert(1)"},"finnhub"));
  assert.throws(()=>normalizeEvent({...base,publishedAt:"2026-11-01"},"finnhub"));
  assert.throws(()=>normalizeEvent(base,"sec"));
});
test("Fed feed maps official announcements and rejects entity declarations",()=>{
  const raw='<rss><channel><item><title>Policy statement</title><link>https://www.federalreserve.gov/newsevents/pressreleases/example.htm</link><pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate></item></channel></rss>';
  const events=parseFedFeed(raw,"monetary-policy");
  assert.equal(events.length,1);
  assert.equal(normalizeEvent(events[0],"federal-reserve").metadata.kind,"official_announcement");
  assert.throws(()=>parseFedFeed('<!DOCTYPE rss><rss><channel/></rss>',"test"));
});
test("Finnhub uses header authentication and keeps only bounded headline metadata",async t=>{
  t.mock.method(globalThis,"fetch",async(url:string,options:RequestInit)=>{
    assert.ok(url.startsWith("https://finnhub.io/api/v1/company-news?"));
    assert.ok(!url.includes("fixture-key"));
    assert.equal(new Headers(options.headers).get("X-Finnhub-Token"),"fixture-key");
    return Response.json([{id:42,headline:"Example",datetime:1793527200,url:"https://example.org/story",source:"Publisher",summary:"Not retained"}]);
  });
  const events=await collectCompanyNews("NVDA","fixture-key",new Date("2026-11-02T12:00:00Z"));
  assert.equal(events.length,1);
  assert.deepEqual(events[0].symbols,["NVDA"]);
  assert.ok(!Object.hasOwn(events[0].metadata??{},"summary"));
});
test("prediction observations preserve provider and distinguish price kinds",()=>{
  const observation={provider:"kalshi" as const,marketId:"example",outcomeId:"yes",question:"Example?",observedAt:"2026-11-01T00:00:00Z",probability:.42,priceKind:"midpoint" as const};
  assert.equal(normalizePrediction(observation).probability,.42);
  assert.throws(()=>normalizePrediction({...observation,probability:42}));
  assert.throws(()=>normalizePrediction({...observation,volume:100}));
});
test("decision contract validates every answer and provenance without making API calls",()=>{
  const input={eventKey:"fixture",contentHash:"fixture",text:"Synthetic news",questionSetVersion:QUESTION_SET_VERSION,questions:ARTICLE_QUESTIONS};
  const result={provider:"fixture",modelVersion:"test-1",questionSetVersion:QUESTION_SET_VERSION,probabilities:Object.fromEntries(input.questions.map(q=>[q.id,Object.fromEntries(q.options.map(o=>[o,1/q.options.length]))]))};
  assert.equal(validateResult(input,result),result);
  assert.throws(()=>validateResult(input,{...result,probabilities:{}}));
});
test("new sources stay disabled without explicit opt in",async()=>{
  const keys=["ENABLE_FED","ENABLE_FINNHUB","FINNHUB_USAGE_APPROVED"];
  const previous=keys.map(k=>process.env[k]);
  try{process.env.ENABLE_FED="false";process.env.ENABLE_FINNHUB="true";process.env.FINNHUB_USAGE_APPROVED="false";
    assert.equal((await ingest("federal-reserve")).state,"disabled");
    assert.equal((await ingest("finnhub")).state,"disabled");
  }finally{keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];});}
});
