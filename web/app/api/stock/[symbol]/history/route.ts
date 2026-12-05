import { getPriceHistory, periods } from "../../../../../lib/prices";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{symbol:string}>}) {
  const symbol=(await params).symbol.toUpperCase();
  const period=new URL(request.url).searchParams.get("period")??"1mo";
  if(!Object.hasOwn(periods,period)) return Response.json({error:"Unsupported period"},{status:400});
  try {
    const data=await getPriceHistory(symbol,periods[period]);
    if(!data) return Response.json({error:"Unknown ticker"},{status:404});
    return Response.json({...data,interval:"1d",live:false},{headers:{"Cache-Control":"no-store"}});
  } catch { return Response.json({error:"Price history unavailable"},{status:503}); }
}
