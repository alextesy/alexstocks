import Link from "next/link";
import { getDashboard, type DashboardData } from "../lib/market";
import { getCurrentMarket, normalizeSource, sourceName, type CurrentMarket } from "../lib/current-market";

export const dynamic="force-dynamic";
const fmt=(n:number)=>n.toLocaleString("en-US");
function dateLabel(value:string|null) {
  return value?new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(value)):"—";
}
function href(query:string,source:string) {
  const params=new URLSearchParams();
  if(query) params.set("q",query);
  if(source) params.set("source",source);
  return params.size?"/?"+params.toString():"/";
}
export default async function Home({searchParams}:{searchParams:Promise<{q?:string|string[];source?:string|string[]}>}) {
  const params=await searchParams;
  const q=typeof params.q==="string"?params.q.trim().slice(0,60):"";
  const source=normalizeSource(typeof params.source==="string"?params.source:"");
  let data:CurrentMarket|null=null;
  try {data=await getCurrentMarket(q,source);}catch{console.error("Current market overview unavailable");}
  // Keep ticker discovery usable when the current feed has no linked records.
  // Archive figures have their own dates and never enter the current rankings.
  const showArchive = !source && (!data || data.linked === 0);
  let archive: DashboardData | null = null;
  if (showArchive) {
    try { archive = await getDashboard(q); }
    catch { console.error("Ticker archive unavailable"); }
  }
  return <main className="content market-overview">
    <section className="editorial-intro">
      <h1>Stocks</h1>
      <div className="editorial-deck"><p>Explore stock discussions, price observations, and source coverage.</p><span className="mono muted">{data?dateLabel(data.from)+" – "+dateLabel(data.to)+" · UTC":"Coverage unavailable"}</span></div>
    </section>
    <section id="stocks" className="editorial-section ticker-discovery">
      <div className="editorial-section-head">
        <h2>{q ? "Ticker search" : archive ? "Most discussed in the archive" : "Most mentioned tickers"}</h2>
        {source && <Link href={href(q,"")}>Clear {sourceName(source)} filter</Link>}
      </div>
      <form className="overview-search" role="search" action="/#stocks">
        <label htmlFor="ticker-query" className="mono">Ticker or company</label>
        <input id="ticker-query" type="search" name="q" defaultValue={q} maxLength={60} placeholder="NVDA, NVIDIA…"/>
        {source && <input type="hidden" name="source" value={source}/>}
        <button type="submit">Search</button>
        {q && <Link href={href("",source)+"#stocks"}>Clear</Link>}
      </form>
      {archive ? <>
        <p className="muted">{data ? "No ticker-linked events in the current window. " : "Current ticker activity is unavailable. "}{archive.asOf && <>Archived discussion window ending {dateLabel(archive.asOf)}. </>}Price observations are dated individually.</p>
        <div className="tablewrap"><table className="overview-table">
          <thead><tr><th scope="col">Company</th><th scope="col">Mentions</th><th scope="col">Sentiment</th><th scope="col">Last observed price</th></tr></thead>
          <tbody>{archive.rows.map(row => <tr key={row.symbol}>
            <th scope="row"><Link className="stock-symbol" href={"/t/"+encodeURIComponent(row.symbol)}>{row.symbol}</Link><small>{row.name ?? row.exchange}</small></th>
            <td className="mono">{row.mentions == null ? "—" : fmt(row.mentions)}</td>
            <td className="mono">{row.sentiment == null ? "—" : Number(row.sentiment).toFixed(2)}</td>
            <td><span className="mono">{row.close == null ? "—" : Number(row.close).toLocaleString("en-US",{maximumFractionDigits:2})}</span>{row.price_date && <small className="muted">{dateLabel(row.price_date)}</small>}</td>
          </tr>)}</tbody>
        </table></div>
        {!archive.rows.length && <p role="status" className="empty">No matching ticker records.</p>}
      </> : data ? <>
        <p className="muted">{source ? sourceName(source) : "All sources"} · Candidate-linked events published in the last seven days.</p>
        <div className="tablewrap"><table className="overview-table">
          <thead><tr><th scope="col">Company</th><th scope="col">Linked events</th><th scope="col">Sources</th></tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.symbol}>
            <th scope="row"><Link className="stock-symbol" href={"/t/"+encodeURIComponent(row.symbol)}>{row.symbol}</Link><small>{row.name ?? row.exchange}</small></th>
            <td className="mono">{fmt(row.events)}</td><td className="mono">{row.providers}</td>
          </tr>)}</tbody>
        </table></div>
        {!data.rows.length && <p role="status" className="empty">{q ? "No matching tickers." : "No ticker-linked events in this window."}</p>}
      </> : <p role="status" className="empty">Ticker discovery is temporarily unavailable.</p>}
    </section>
    <section id="sources" className="editorial-section">
      <div className="editorial-section-head">
        <h2>Source snapshot</h2>
        <Link href={source ? "/sources?" + new URLSearchParams({source}) : "/sources"}>Explore sources →</Link>
      </div>
      {data ? <p className="muted" aria-label="Source coverage for the last seven days">
        <strong>{fmt(data.activeSources)}</strong> sources with records · <strong>{fmt(data.total)}</strong> collected events · Last 7 days
      </p> : <p role="status" className="empty">Current source coverage is temporarily unavailable.</p>}
    </section>
    <p className="archive-foot muted">Open a ticker for price history and archived discussion.</p>
  </main>;
}
