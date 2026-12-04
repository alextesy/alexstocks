import {database} from "../../../lib/db";
export const dynamic="force-dynamic";
// Public aggregate coverage only. Never expose credentials, raw discussions or error internals.
export async function GET(){
  try{
    const sql=database();
    const [sources,collection,archive,availability]=await Promise.all([
      sql`SELECT source,count(*)::bigint::text AS events,min(published_at) AS oldest,max(published_at) AS newest
        FROM intelligence.events GROUP BY source ORDER BY source`,
      sql`SELECT source,last_success_at,last_count,CASE WHEN last_error IS NOT NULL THEN 'error'
        WHEN last_success_at IS NULL THEN 'pending' WHEN last_success_at<now()-interval '36 hours' THEN 'stale'
        ELSE 'healthy' END AS health FROM intelligence.source_status ORDER BY source`,
      sql`SELECT state,count(*)::int AS days,coalesce(sum(processed),0)::bigint::text AS processed
        FROM intelligence.hn_backfill GROUP BY state ORDER BY state`,
      sql`SELECT to_regclass('legacy_analytics.daily_price_observations') IS NOT NULL AS prices,
        to_regclass('legacy_analytics.daily_sentiment') IS NOT NULL AS sentiment`
    ]);
    const historical=await Promise.all([
      availability[0]?.prices ? sql`SELECT 'daily_prices' AS dataset,count(*)::text AS records,
        count(DISTINCT symbol)::int AS symbols,min(observed_date)::text AS oldest,
        max(observed_date)::text AS newest,count(DISTINCT observed_date)::int AS observed_days
        FROM legacy_analytics.daily_price_observations` : Promise.resolve([]),
      availability[0]?.sentiment ? sql`SELECT 'daily_sentiment' AS dataset,count(*)::text AS records,
        count(DISTINCT ticker)::int AS symbols,min(summary_date)::text AS oldest,
        max(summary_date)::text AS newest,count(DISTINCT summary_date)::int AS observed_days
        FROM legacy_analytics.daily_sentiment` : Promise.resolve([])
    ]);
    return Response.json({sources,collection,archive,historical:historical.flat(),checked_at:new Date().toISOString()},
      {headers:{"Cache-Control":"public, s-maxage=300, stale-while-revalidate=600"}});
  }catch{return Response.json({error:"Coverage unavailable"},{status:503});}
}
