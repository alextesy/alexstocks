import { getPriceHistory } from "../../../../lib/prices";
export const dynamic="force-dynamic";
export async function GET(_request:Request,{params}:{params:Promise<{symbol:string}>}) {
  const symbol=(await params).symbol.toUpperCase();
  try {
    const data=await getPriceHistory(symbol,30);
    if(!data) return Response.json({error:"Unknown ticker"},{status:404});
    const last=data.prices.at(-1);
    if(!last) return Response.json({error:"No price observations"},{status:404});
    const prev=data.prices.at(-2);
    const comparable=last.source!=="legacy-archive"&&prev&&prev.source===last.source&&prev.kind===last.kind;
    return Response.json({symbol,price:last.price,asOf:last.day,source:last.source,currency:last.currency,
      kind:last.kind,live:false,state:data.state,previous_close:comparable?prev.price:null,
      change:comparable?last.price-prev.price:null,
      change_percent:comparable&&prev.price>0?100*(last.price-prev.price)/prev.price:null},
      {headers:{"Cache-Control":"no-store"}});
  } catch { return Response.json({error:"Price unavailable"},{status:503}); }
}
