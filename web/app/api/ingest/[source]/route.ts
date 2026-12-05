import {timingSafeEqual} from "node:crypto";
import {ingest,isRunnableSource} from "../../../../lib/ingest";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=120;

export async function GET(request:Request,{params}:{params:Promise<{source:string}>}){
  const secret=process.env.CRON_SECRET;
  const got=request.headers.get("authorization")??"";
  const expected="Bearer "+(secret??"");
  if(!secret||secret.length<32||Buffer.byteLength(got)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(got),Buffer.from(expected))){
    return Response.json({error:"Unauthorized"},{status:401});
  }
  const {source}=await params;
  if(!isRunnableSource(source))return Response.json({error:"Unknown source"},{status:404});
  try{
    const result=await ingest(source);
    return Response.json(result,{status:result.state==="failed"?502:result.state==="lease-expired"?409:200});
  }catch{
    return Response.json({error:"Ingestion unavailable"},{status:503});
  }
}
