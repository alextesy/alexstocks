import { timingSafeEqual } from "node:crypto";
import { runSecBackfill } from "../../../../lib/backfill";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(request:Request){
  const secret=process.env.CRON_SECRET;
  const received=Buffer.from(request.headers.get("authorization")??"");
  const expected=Buffer.from("Bearer "+(secret??""));
  if(!secret||secret.length<32||received.length!==expected.length||!timingSafeEqual(received,expected))
    return Response.json({error:"Unauthorized"},{status:401});
  try {
    const result=await runSecBackfill();
    return Response.json(result,{status:result.state==="failed"?502:result.state==="lease-expired"?409:200});
  }catch{return Response.json({error:"Backfill unavailable"},{status:503});}
}
