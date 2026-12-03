import {database} from "../../../lib/db";
export const dynamic="force-dynamic";
// Public aggregate only. No credentials, individual user data, stack traces or job internals.
export async function GET(){
  try{
    const sql=database();
    const sources=await sql`SELECT source,count(*)::bigint::text AS events,
      min(published_at) AS oldest,max(published_at) AS newest
      FROM intelligence.events GROUP BY source ORDER BY source`;
    return Response.json({sources},{headers:{"Cache-Control":"public, s-maxage=60, stale-while-revalidate=300"}});
  }catch{return Response.json({error:"Coverage unavailable"},{status:503});}
}
