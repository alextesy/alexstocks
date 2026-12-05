import {randomUUID} from "node:crypto";
import {database} from "./db";
import {linkTitle} from "./universe";
import {getJSON} from "./sources/types";

type Hit={objectID:string;title?:string;created_at_i:number;points?:number;num_comments?:number};
type SearchPage={hits:Hit[];page:number;nbPages:number;nbHits:number;hitsPerPage:number};

export async function runHnBackfill(){
  if(process.env.PIPELINE_OWNER==="python"||process.env.ENABLE_HISTORICAL_BACKFILL!=="true")return {state:"disabled"};
  if(process.env.ENABLE_HACKER_NEWS!=="true"||process.env.ENABLE_HN_BACKFILL!=="true")return {state:"disabled"};
  const sql=database();
  // Seed once, on the first run. Use complete UTC days only.
  await sql`INSERT INTO intelligence.hn_backfill(day)
    SELECT (now() AT TIME ZONE 'UTC')::date-n FROM generate_series(1,30) AS x(n)
    WHERE NOT EXISTS (SELECT 1 FROM intelligence.hn_backfill)
    ON CONFLICT(day) DO NOTHING`;
  const token=randomUUID();
  const claimed=await sql`WITH candidate AS (
    SELECT day FROM intelligence.hn_backfill
    WHERE attempts<5 AND next_attempt_at<=now()
    AND (state='pending' OR (state='running' AND lease_until<now()))
    ORDER BY day DESC LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE intelligence.hn_backfill b SET state='running',attempts=attempts+1,
    lease_token=${token}::uuid,lease_until=now()+interval '3 minutes'
    FROM candidate c WHERE b.day=c.day RETURNING b.day::text,b.page`;
  await sql`UPDATE intelligence.hn_backfill SET state='failed',lease_token=NULL,lease_until=NULL,last_error='retry budget exhausted'
    WHERE state='running' AND attempts>=5 AND lease_until<now()`;
  if(!claimed.length)return {state:"idle"};
  const day=String(claimed[0].day),page=Number(claimed[0].page);
  try{
    const start=Math.floor(Date.parse(day+"T00:00:00Z")/1000),end=start+86400;
    const query=new URLSearchParams({tags:"story",numericFilters:"created_at_i>="+start+",created_at_i<"+end,hitsPerPage:"100",page:String(page)});
    const result=await getJSON<SearchPage>("https://hn.algolia.com/api/v1/search_by_date?"+query);
    if(result.page!==page||!Array.isArray(result.hits)||!Number.isInteger(result.nbPages)||!Number.isInteger(result.nbHits)||result.hitsPerPage!==100)throw Error("Invalid archive page");
    // Do not claim full coverage if the provider truncates pagination.
    if(result.nbHits>result.nbPages*result.hitsPerPage)throw Error("Archive result window truncated");
    const seen=new Set<string>();
    const batch=result.hits.flatMap(h=>{
      if(!/^\d+$/.test(h.objectID)||!h.title||!Number.isFinite(h.created_at_i)||h.created_at_i<start||h.created_at_i>=end||seen.has(h.objectID))return [];
      seen.add(h.objectID);
      return [{external_id:h.objectID,canonical_url:"https://news.ycombinator.com/item?id="+h.objectID,
        published_at:new Date(h.created_at_i*1000).toISOString(),title:h.title,symbols:linkTitle(h.title),metadata:{score:h.points??0,comments:h.num_comments??0,archive:true}}];
    });
    const done=page+1>=result.nbPages;
    const written=await sql`WITH owned AS (
      SELECT day FROM intelligence.hn_backfill WHERE day=${day}::date AND lease_token=${token}::uuid AND lease_until>now() FOR UPDATE
    ), saved AS (
      INSERT INTO intelligence.events(source,external_id,canonical_url,published_at,title,symbols,metadata)
      SELECT 'hacker-news',e.external_id,e.canonical_url,e.published_at,e.title,e.symbols,e.metadata
      FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS e(external_id text,canonical_url text,published_at timestamptz,title text,symbols text[],metadata jsonb)
      CROSS JOIN owned
      ON CONFLICT(source,external_id) DO UPDATE SET symbols=ARRAY(SELECT DISTINCT unnest(intelligence.events.symbols||excluded.symbols))
      RETURNING 1
    ) UPDATE intelligence.hn_backfill SET state=CASE WHEN ${done} THEN 'done' ELSE 'pending' END,
      page=page+1,attempts=0,lease_token=NULL,lease_until=NULL,last_error=NULL,
      processed=processed+(SELECT count(*) FROM saved),finished_at=CASE WHEN ${done} THEN now() ELSE NULL END
      WHERE day IN(SELECT day FROM owned) RETURNING processed`;
    return written.length?{state:"ok",day,page,processed:batch.length,done}:{state:"lease-expired"};
  }catch(error){
    // Persist only allowlisted error categories; never raw response bodies or credentials.
    const message=error instanceof Error?error.message:"";
    const reason=/^Source HTTP [1-5][0-9]{2}$/.test(message)?message:
      message==="Invalid archive page"||message==="Archive result window truncated"?message:
      error instanceof Error&&error.name==="TimeoutError"?"Archive request timed out":"Archive page failed";
    console.error("HN archive collection failed",reason);
    await sql`UPDATE intelligence.hn_backfill SET state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
      next_attempt_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error=${reason}
      WHERE day=${day}::date AND lease_token=${token}::uuid`;
    return {state:"failed"};
  }
}
