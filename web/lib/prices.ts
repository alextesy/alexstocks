import { database } from "./db";

export type PricePoint = {day:string;price:number;kind:string;source:string;currency:string|null;open?:number|null;high?:number|null;low?:number|null;volume?:number|null};
export type PriceHistory = {symbol:string;state:string;asOf:string|null;prices:PricePoint[]};
export const periods: Record<string,number> = {day:1,week:7,month:30,"1d":1,"5d":5,"1mo":30,"3mo":90,"6mo":180,"1y":365};
export function validSymbol(symbol:string) { return /^[A-Z0-9.^=\-]{1,24}$/.test(symbol); }

export async function getPriceHistory(symbol:string,days=180):Promise<PriceHistory|null> {
  if(!validSymbol(symbol)||!Number.isInteger(days)||days<1||days>365) return null;
  const sql=database();
  const known=await sql`SELECT symbol FROM legacy_analytics.tickers WHERE symbol=${symbol}`;
  if(!known.length) return null;
  // Read the archived series first. Anchor its range to the last observation, not today's date.
  const archive=await sql`
    SELECT observed_date::text AS day,close_price AS price,observation_kind AS kind,
           'legacy-archive' AS source,NULL::text AS currency,
           open_price AS open,high_price AS high,low_price AS low,volume
    FROM legacy_analytics.daily_price_observations
    WHERE symbol=${symbol} AND close_price IS NOT NULL
      AND observed_date > (SELECT max(observed_date) FROM legacy_analytics.daily_price_observations
                             WHERE symbol=${symbol} AND close_price IS NOT NULL)-${days}::int
    ORDER BY observed_date`;
  const archived=archive as PricePoint[];
  let state="archive";
  // Server-only, opt-in. Worker enforces provider rights, DB cache, cooldown and global quota.
  // Do not combine different adjustment bases or represent archived data as a live quote.
  if(process.env.PUBLIC_PRICE_REFRESH_ENABLED==="true"&&process.env.PRICE_WORKER_URL&&process.env.PRICE_REFRESH_SECRET) {
    try {
      const url=new URL(process.env.PRICE_WORKER_URL);
      if(url.protocol!=="https:"||!url.hostname.endsWith(".vercel.app")||url.username||url.password) throw Error("Invalid worker URL");
      const response=await fetch(new URL("/api/prices/"+encodeURIComponent(symbol)+"/history?days="+days,url),{
        headers:{Authorization:"Bearer "+process.env.PRICE_REFRESH_SECRET},
        cache:"no-store",signal:AbortSignal.timeout(12000),redirect:"error"
      });
      if(response.ok) {
        const result=await response.json() as {state:string;prices:PricePoint[]};
        if(Array.isArray(result.prices)&&result.prices.length&&result.prices.every(p=>p.source==="finnhub"&&Number.isFinite(p.price)&&p.price>0)) {
          return {symbol,state:result.state,asOf:result.prices.at(-1)?.day??null,prices:result.prices};
        }
        state="archive-fallback";
      } else state="archive-fallback";
    } catch { state="archive-fallback"; }
  }
  return {symbol,state,asOf:archived.at(-1)?.day??null,prices:archived};
}
