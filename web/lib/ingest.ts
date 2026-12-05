import {randomUUID} from "node:crypto";
import {database} from "./db";
import {companies,linkTitle} from "./universe";
import {SecSource} from "./sources/sec";
import {HackerNewsSource} from "./sources/hacker-news";
import type {SourceEvent} from "./sources/types";
import {normalizeBatch} from "./sources/normalize";
import {collectFed} from "./sources/federal-reserve";
import {collectCompanyNews} from "./sources/finnhub";

export const runnableSources=["sec","hacker-news","federal-reserve","finnhub"] as const;
export type RunnableSource=typeof runnableSources[number];
export function isRunnableSource(value:string):value is RunnableSource{return runnableSources.some(source=>source===value);}
export async function ingest(source:RunnableSource) {
  if(source==="sec" && (process.env.ENABLE_SEC!=="true"||!process.env.SEC_USER_AGENT)) return {state:"disabled" as const};
  if(source==="hacker-news" && process.env.ENABLE_HACKER_NEWS!=="true") return {state:"disabled" as const};
  if(source==="federal-reserve" && process.env.ENABLE_FED!=="true")return {state:"disabled" as const};
  if(source==="finnhub" && (process.env.ENABLE_FINNHUB!=="true"||process.env.FINNHUB_USAGE_APPROVED!=="true"||!process.env.FINNHUB_API_KEY))return {state:"disabled" as const};
  const sql=database();
  const token=randomUUID();
  const lease=await sql`INSERT INTO intelligence.source_status (source,lease_token,lease_until,last_attempt_at)
    VALUES (${source},${token}::uuid,now()+interval '3 minutes',now())
    ON CONFLICT (source) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until,last_attempt_at=now()
    WHERE intelligence.source_status.lease_until IS NULL OR intelligence.source_status.lease_until < now()
    RETURNING source`;
  if(!lease.length) return {state:"busy" as const};
  try {
    const items:SourceEvent[]=[];
    if(source==="sec"){
      // Sequential requests stay below SEC's fair access ceiling.
      for(const c of companies){
        const page=await new SecSource(c,process.env.SEC_USER_AGENT!).fetchPage({limit:10});
        items.push(...page.items);
      }
    }else if(source==="federal-reserve"){
      items.push(...await collectFed());
    }else if(source==="finnhub"){
      for(const company of companies)items.push(...await collectCompanyNews(company.symbol,process.env.FINNHUB_API_KEY!));
    }else{
      const pages=await Promise.all([new HackerNewsSource("topstories").fetchPage({limit:20}),new HackerNewsSource("newstories").fetchPage({limit:20})]);
      items.push(...pages.flatMap(page=>page.items.map(item=>({...item,symbols:linkTitle(item.title)}))));
    }
    const batch=normalizeBatch(items,source);
    // Write and mark completion in one statement, only while the lease is valid.
    const result=await sql`WITH owned AS (
      SELECT source FROM intelligence.source_status WHERE source=${source} AND lease_token=${token}::uuid AND lease_until>now() FOR UPDATE
    ), written AS (
      INSERT INTO intelligence.events(source,external_id,canonical_url,published_at,title,symbols,metadata)
      SELECT e.source,e.external_id,e.canonical_url,e.published_at,e.title,e.symbols,e.metadata
      FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS e(source text,external_id text,canonical_url text,published_at timestamptz,title text,symbols text[],metadata jsonb)
      CROSS JOIN owned
      ON CONFLICT(source,external_id) DO UPDATE SET title=excluded.title,canonical_url=excluded.canonical_url,published_at=excluded.published_at,
        symbols=ARRAY(SELECT DISTINCT unnest(intelligence.events.symbols||excluded.symbols)),metadata=excluded.metadata
      RETURNING 1
    )
    UPDATE intelligence.source_status SET lease_token=NULL,lease_until=NULL,last_success_at=now(),last_count=(SELECT count(*) FROM written),last_error=NULL
    WHERE source IN (SELECT source FROM owned) RETURNING last_count`;
    if(!result.length) return {state:"lease-expired" as const};
    return {state:"ok" as const,processed:Number(result[0].last_count)};
  }catch(error){
    console.error("ingestion failed",source,error instanceof Error?error.name:"UnknownError");
    await sql`UPDATE intelligence.source_status SET lease_token=NULL,lease_until=NULL,last_error='source ingestion failed'
      WHERE source=${source} AND lease_token=${token}::uuid`;
    return {state:"failed" as const};
  }
}
