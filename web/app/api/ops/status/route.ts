import {timingSafeEqual} from "node:crypto";
import {database} from "../../../../lib/db";
export const dynamic="force-dynamic";
export async function GET(request:Request){
  const secret=process.env.CRON_SECRET;
  const received=Buffer.from(request.headers.get("authorization")??"");
  const expected=Buffer.from("Bearer "+(secret??""));
  if(!secret||secret.length<32||received.length!==expected.length||!timingSafeEqual(received,expected))
    return Response.json({error:"Unauthorized"},{status:401});
  try{
    const sql=database();
    const [sources,backfills,coverage,hnBackfill]=await Promise.all([
      sql`SELECT source,last_attempt_at,last_success_at,last_count,last_error FROM intelligence.source_status ORDER BY source`,
      sql`SELECT source,state,count(*)::int AS jobs,coalesce(sum(processed),0)::bigint::text AS processed FROM intelligence.backfill_jobs GROUP BY source,state ORDER BY source,state`,
      sql`SELECT source,count(*)::bigint::text AS events,min(published_at) AS oldest,max(published_at) AS newest FROM intelligence.events GROUP BY source ORDER BY source`,
      sql`SELECT state,count(*)::int AS days,coalesce(sum(processed),0)::bigint::text AS processed FROM intelligence.hn_backfill GROUP BY state ORDER BY state`
    ]);
    return Response.json({sources,backfills,coverage,hnBackfill},{headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({error:"Database unavailable"},{status:503});}
}
