import { ResearchHighlights } from "./research-highlights";
import Link from "next/link";
import { getDashboard, type DashboardData } from "../lib/market";

export const dynamic = "force-dynamic";
export default async function Home({searchParams}:{searchParams:Promise<{q?:string|string[]}>}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0,60) : "";
  let data: DashboardData | null = null;
  try { data = await getDashboard(q); } catch { console.error("Market data unavailable"); }
  return <main className="content">
    <section className="intro"><div><p className="eyebrow">MARKET INTELLIGENCE</p><h1>Discover market attention.</h1><p>Explore historical discussion, sentiment and price observations.</p></div><span className="status-pill">Historical archive</span></section>
    <aside className="notice">Data is historical, not live. Discussion collection is pending Reddit access. Missing sentiment scores are shown as unavailable.</aside>
    {!q && <ResearchHighlights />}
    <section className="panel" style={{marginTop:20}}>
      <div className="sectionhead"><div><p className="eyebrow">DISCOVERY</p><h2>{q ? "Search results" : "Most discussed tickers"}</h2><p className="muted">Seven-day discussion window ending {data?.asOf ?? "unavailable"}</p></div></div>
      <form className="search" action="/"><input name="q" defaultValue={q} maxLength={60} aria-label="Search ticker or company" placeholder="Search ticker or company" /><button className="chip" type="submit">Search</button>{q&&<Link href="/" className="chip">Clear</Link>}</form>
      {data ? <div className="tablewrap"><table><thead><tr><th>Company</th><th>Mentions</th><th>Sentiment</th><th>Last observed price</th><th>Price date</th></tr></thead><tbody>{data.rows.map(r=><tr key={r.symbol}><td><Link className="ticker" href={"/t/"+encodeURIComponent(r.symbol)}><b>{r.symbol}</b><small>{r.name || r.exchange || ""}</small></Link></td><td>{r.mentions?.toLocaleString() ?? "—"}</td><td className={r.sentiment==null?"muted":r.sentiment>=0?"up":"down"}>{r.sentiment?.toFixed(2) ?? "—"}</td><td>{r.close==null?"—":r.close.toLocaleString(undefined,{maximumFractionDigits:2})}</td><td>{r.price_date ?? "—"}</td></tr>)}</tbody></table>{!data.rows.length&&<p className="empty">No matching records.</p>}</div>:<p className="empty" role="status">Historical data is temporarily unavailable. Please try again later.</p>}
    </section>
  </main>;
}
