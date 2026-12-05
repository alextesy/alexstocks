import { database } from "./db";

export const SOURCES = [
  {id:"hacker-news",name:"Hacker News",kind:"Discussion"},
  {id:"sec",name:"SEC EDGAR",kind:"Filings"},
  {id:"federal-reserve",name:"Federal Reserve",kind:"Official announcements"},
  {id:"finnhub",name:"Finnhub",kind:"Company news"},
  {id:"reddit",name:"Reddit",kind:"Discussion"},
  {id:"news",name:"Other news",kind:"News"},
] as const;
export type SourceSummary = {provider:string;name:string;kind:string;events:number;last24:number;linked:number;newest:string|null;lastSuccess:string|null;health:string};
export type CurrentTicker = {symbol:string;name:string|null;exchange:string|null;events:number;providers:number};
export type CurrentEvent = {source:string;external_id:string;provider:string;title:string;canonical_url:string;published_at:string;symbols:string[]};
export type CurrentMarket = {from:string;to:string;total:number;last24:number;linked:number;activeSources:number;sources:SourceSummary[];rows:CurrentTicker[];events:CurrentEvent[]};

export function normalizeSource(value:string) {
  return SOURCES.some(s=>s.id===value)?value:"";
}
export function sourceName(value:string) {
  return SOURCES.find(s=>s.id===value)?.name??"Other news";
}
export function safeEventLink(value:string):string|null {
  try {
    const url=new URL(value);
    return ["https:","http:"].includes(url.protocol)&&!url.username&&!url.password?url.href:null;
  } catch { return null; }
}

export async function getCurrentMarket(query:string,source:string,now=new Date()):Promise<CurrentMarket> {
  const sql=database();
  const to=now.toISOString(),from=new Date(now.getTime()-7*86400000).toISOString();
  const lastDay=new Date(now.getTime()-86400000).toISOString();
  const term=query.trim().slice(0,60),selected=normalizeSource(source);
  // All activity is publication-time bounded. No archive fallback and no inferred sentiment.
  // Provider metadata is normalized by Python; older direct HN/SEC records use source.
  const [counts,status,rows,events]=await Promise.all([
    sql`WITH recent AS (
      SELECT CASE WHEN source='news' AND metadata->>'provider' IN ('federal-reserve','finnhub')
                  THEN metadata->>'provider' ELSE source END AS provider,published_at,symbols
      FROM intelligence.events WHERE published_at >= ${from}::timestamptz AND published_at <= ${to}::timestamptz
    ) SELECT provider,count(*)::int AS events,
      count(*) FILTER(WHERE published_at>=${lastDay}::timestamptz)::int AS last24,
      count(*) FILTER(WHERE cardinality(symbols)>0)::int AS linked,max(published_at)::text AS newest
      FROM recent GROUP BY provider`,
    sql`SELECT source,last_success_at::text AS last_success,
      CASE WHEN last_error IS NOT NULL THEN 'error'
           WHEN last_success_at IS NULL THEN 'pending'
           WHEN last_success_at < ${to}::timestamptz-interval '36 hours' THEN 'stale'
           ELSE 'recent-run' END AS health
      FROM intelligence.source_status`,
    sql`WITH recent AS (
      SELECT source,external_id,symbols,
        CASE WHEN source='news' AND metadata->>'provider' IN ('federal-reserve','finnhub')
             THEN metadata->>'provider' ELSE source END AS provider
      FROM intelligence.events WHERE published_at>=${from}::timestamptz AND published_at<=${to}::timestamptz
    ), totals AS (
      SELECT s.symbol,count(DISTINCT (r.source,r.external_id))::int AS events,
        count(DISTINCT r.provider)::int AS providers
      FROM recent r CROSS JOIN LATERAL unnest(r.symbols) AS s(symbol)
      WHERE (${selected}='' OR r.provider=${selected}) GROUP BY s.symbol
    )
    SELECT t.symbol,t.name,t.exchange,coalesce(a.events,0)::int AS events,coalesce(a.providers,0)::int AS providers
    FROM legacy_analytics.tickers t LEFT JOIN totals a ON a.symbol=t.symbol
    WHERE (${term}='' AND a.events>0)
       OR (${term}<>'' AND (strpos(lower(t.symbol),lower(${term}))>0
                            OR strpos(lower(coalesce(t.name,'')),lower(${term}))>0))
    ORDER BY CASE WHEN lower(t.symbol)=lower(${term}) THEN 0 ELSE 1 END,events DESC,t.symbol LIMIT 40`,
    sql`WITH recent AS (
      SELECT source,external_id,title,canonical_url,published_at,symbols,
        CASE WHEN source='news' AND metadata->>'provider' IN ('federal-reserve','finnhub')
             THEN metadata->>'provider' ELSE source END AS provider
      FROM intelligence.events WHERE published_at>=${from}::timestamptz AND published_at<=${to}::timestamptz
    )
    SELECT source,external_id,provider,title,canonical_url,published_at::text AS published_at,symbols
    FROM recent r WHERE (${selected}='' OR provider=${selected})
      AND (${term}='' OR EXISTS(SELECT 1 FROM legacy_analytics.tickers t
        WHERE t.symbol=ANY(r.symbols) AND (strpos(lower(t.symbol),lower(${term}))>0
                         OR strpos(lower(coalesce(t.name,'')),lower(${term}))>0)))
    ORDER BY published_at DESC,source,external_id LIMIT 20`
  ]);
  const sources=SOURCES.map(s=>{
    const c=counts.find(r=>r.provider===s.id),run=status.find(r=>r.source===s.id);
    return {provider:s.id,name:s.name,kind:s.kind,events:Number(c?.events??0),last24:Number(c?.last24??0),
      linked:Number(c?.linked??0),newest:c?.newest??null,lastSuccess:run?.last_success??null,
      health:run?.health??(c?.events?"observed":"no-run")} as SourceSummary;
  });
  return {from,to,total:sources.reduce((n,s)=>n+s.events,0),last24:sources.reduce((n,s)=>n+s.last24,0),
    linked:sources.reduce((n,s)=>n+s.linked,0),activeSources:sources.filter(s=>s.events>0).length,
    sources,rows:rows as CurrentTicker[],events:events as CurrentEvent[]};
}
