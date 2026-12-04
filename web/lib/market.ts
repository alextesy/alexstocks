import { database } from "./db";

export type TickerRow = { symbol: string; name: string | null; exchange: string | null; mentions: number | null; sentiment: number | null; close: number | null; price_date: string | null };
export type DashboardData = { asOf: string | null; rows: TickerRow[] };
export type TickerDetail = { company: {symbol:string;name:string|null;exchange:string|null}; prices: {day:string;price:number;kind:string}[]; sentiment: {day:string;mentions:number;engagement:number;score:number|null}[] };

export async function getDashboard(query: string): Promise<DashboardData> {
  const sql = database();
  const dates = await sql`SELECT max(summary_date)::text AS day FROM legacy_analytics.daily_sentiment`;
  const asOf = dates[0]?.day as string | null;
  const term = query.trim().slice(0, 60);
  const rows = await sql`
    WITH totals AS (
      SELECT ticker, sum(mention_count)::int AS mentions,
        sum(avg_sentiment * mention_count) FILTER (WHERE avg_sentiment IS NOT NULL)
          / NULLIF(sum(mention_count) FILTER (WHERE avg_sentiment IS NOT NULL),0) AS sentiment
      FROM legacy_analytics.daily_sentiment
      WHERE summary_date BETWEEN ${asOf}::date - 6 AND ${asOf}::date
      GROUP BY ticker
    ), selected AS (
      SELECT t.symbol,t.name,t.exchange,a.mentions,a.sentiment
      FROM legacy_analytics.tickers t LEFT JOIN totals a ON a.ticker=t.symbol
      WHERE (${term} <> '' AND (strpos(lower(t.symbol),lower(${term}))>0 OR strpos(lower(coalesce(t.name,'')),lower(${term}))>0))
         OR (${term} = '' AND a.mentions IS NOT NULL)
      ORDER BY CASE WHEN lower(t.symbol)=lower(${term}) THEN 0 ELSE 1 END, a.mentions DESC NULLS LAST,t.symbol
      LIMIT 40
    )
    SELECT s.*,p.close_price AS close,p.observed_date::text AS price_date
    FROM selected s LEFT JOIN LATERAL (
      SELECT close_price,observed_date FROM legacy_analytics.daily_price_observations
      WHERE symbol=s.symbol AND close_price IS NOT NULL ORDER BY observed_date DESC LIMIT 1
    ) p ON true
    ORDER BY CASE WHEN lower(s.symbol)=lower(${term}) THEN 0 ELSE 1 END,s.mentions DESC NULLS LAST,s.symbol`;
  return {asOf, rows: rows as TickerRow[]};
}

export async function getTicker(symbol: string): Promise<TickerDetail | null> {
  const sql = database();
  const rows = await sql`SELECT symbol,name,exchange FROM legacy_analytics.tickers WHERE symbol=${symbol}`;
  if (!rows.length) return null;
  const [prices,sentiment] = await Promise.all([
    sql`SELECT observed_date::text AS day,close_price AS price,observation_kind AS kind FROM legacy_analytics.daily_price_observations
        WHERE symbol=${symbol} AND close_price IS NOT NULL ORDER BY observed_date DESC LIMIT 180`,
    sql`SELECT summary_date::text AS day,mention_count AS mentions,engagement_count AS engagement,avg_sentiment AS score
        FROM legacy_analytics.daily_sentiment WHERE ticker=${symbol} ORDER BY summary_date DESC LIMIT 180`
  ]);
  return {company:rows[0] as TickerDetail["company"],prices:(prices as TickerDetail["prices"]).reverse(),sentiment:(sentiment as TickerDetail["sentiment"]).reverse()};
}
