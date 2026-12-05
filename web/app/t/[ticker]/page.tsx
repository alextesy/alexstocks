import { ResearchHighlights } from "../../research-highlights";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTicker, type TickerDetail } from "../../../lib/market";

export const dynamic = "force-dynamic";
function Timeline({points,label}:{points:{day:string;value:number}[];label:string}) {
  if (!points.length) return <p className="empty">No observations available.</p>;
  const min=Math.min(...points.map(p=>p.value)),max=Math.max(...points.map(p=>p.value));
  const first=Date.parse(points[0].day),last=Date.parse(points[points.length-1].day);
  const coordinates=points.map(p=>[20+560*(Date.parse(p.day)-first)/Math.max(last-first,1),135-115*(p.value-min)/Math.max(max-min,0.000001)]);
  return <><svg viewBox="0 0 600 160" role="img" aria-label={label+" from "+points[0].day+" to "+points[points.length-1].day} style={{width:"100%",height:"auto"}}><path d="M20 20H580 M20 77H580 M20 135H580" stroke="var(--border)" fill="none"/><polyline points={coordinates.map(p=>p.join(",")).join(" ")} fill="none" stroke="var(--accent)" strokeWidth="2.5"/>{coordinates.length===1&&<circle cx={coordinates[0][0]} cy={coordinates[0][1]} r="4" fill="var(--accent)"/>}</svg><div className="barlabel muted"><span>{points[0].day}</span><span>{points[points.length-1].day}</span></div><p className="muted">Observed range: {min.toLocaleString(undefined,{maximumFractionDigits:2})} – {max.toLocaleString(undefined,{maximumFractionDigits:2})}</p></>;
}
export default async function Ticker({params}:{params:Promise<{ticker:string}>}) {
  const symbol=(await params).ticker.toUpperCase();
  if (!/^[A-Z0-9.^=\-]{1,24}$/.test(symbol)) notFound();
  let data:TickerDetail|null;
  try { data=await getTicker(symbol); } catch { return <main className="content"><Link href="/">← Market overview</Link><h1>Data unavailable</h1><p>Please try again later.</p></main>; }
  if (!data) notFound();
  const price=data.prices.at(-1),sentiment=data.sentiment.at(-1);
  const licensed=price?.source==="finnhub";
  return <main className="content"><Link href="/">← Market overview</Link><section className="intro"><div><p className="eyebrow">{data.company.exchange ?? "TICKER"}</p><h1>{symbol}</h1><p>{data.company.name}</p></div><span className="status-pill">{licensed?"Daily market data":"Historical archive"}</span></section>
    <section className="stats"><article className="panel metric"><span>{licensed?"Latest daily close":"Last observed price"}</span><strong>{price?.price.toLocaleString(undefined,{maximumFractionDigits:2}) ?? "—"}</strong><small>{price?.day ?? "No data"}{price?.currency?" · "+price.currency:""}</small></article><article className="panel metric"><span>Latest mentions</span><strong>{sentiment?.mentions.toLocaleString() ?? "—"}</strong><small>{sentiment?.day ?? "No data"}</small></article><article className="panel metric"><span>Latest sentiment</span><strong>{sentiment?.score?.toFixed(2) ?? "—"}</strong><small>{sentiment?.day ?? "No data"}</small></article><article className="panel metric"><span>Latest engagement</span><strong>{sentiment?.engagement.toLocaleString() ?? "—"}</strong><small>{sentiment?.day ?? "No data"}</small></article></section>
    <div className="columns"><section className="panel"><h2>Price observations</h2><p className="muted">{licensed?"Finnhub daily split-adjusted prices in USD; not live quotes.":"Archived observations; not official closing prices or live quotes."}{data.priceState==="provider-unavailable"||data.priceState==="archive-fallback"?" Refresh unavailable; showing stored data.":""}</p><Timeline points={data.prices.map(p=>({day:p.day,value:p.price}))} label="Historical price observations"/></section><section className="panel"><h2>Discussion activity</h2><p className="muted">Daily archived mentions; gaps are not zero.</p><Timeline points={data.sentiment.map(p=>({day:p.day,value:p.mentions}))} label="Daily mentions"/></section></div>
    <ResearchHighlights symbol={symbol} />
    <section className="panel" style={{marginTop:16}}><h2>Recent historical sentiment</h2><div className="tablewrap"><table><thead><tr><th>Date</th><th>Mentions</th><th>Engagement</th><th>Mean sentiment</th></tr></thead><tbody>{data.sentiment.slice(-30).reverse().map(s=><tr key={s.day}><td>{s.day}</td><td>{s.mentions}</td><td>{s.engagement}</td><td>{s.score?.toFixed(2) ?? "Unavailable"}</td></tr>)}</tbody></table>{!data.sentiment.length&&<p className="empty">No archived sentiment for this ticker.</p>}</div></section>
  </main>;
}
