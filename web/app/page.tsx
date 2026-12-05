import { ResearchHighlights } from "./research-highlights";
import Link from "next/link";
import { getCurrentMarket, normalizeSource, safeEventLink, sourceName, type CurrentMarket } from "../lib/current-market";

export const dynamic="force-dynamic";
const fmt=(n:number)=>n.toLocaleString("en-US");
function dateLabel(value:string|null) {
  return value?new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(value)):"—";
}
function stamp(value:string|null) {
  return value?new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"UTC"}).format(new Date(value))+" UTC":"—";
}
function href(query:string,source:string) {
  const params=new URLSearchParams();
  if(query) params.set("q",query);
  if(source) params.set("source",source);
  return params.size?"/?"+params.toString():"/";
}
const healthLabels:Record<string,string>={"recent-run":"Recent run",stale:"Last run stale",error:"Collection error",pending:"Pending",observed:"Records available","no-run":"No recorded run"};

export default async function Home({searchParams}:{searchParams:Promise<{q?:string|string[];source?:string|string[]}>}) {
  const params=await searchParams;
  const q=typeof params.q==="string"?params.q.slice(0,60):"";
  const source=normalizeSource(typeof params.source==="string"?params.source:"");
  let data:CurrentMarket|null=null;
  try {data=await getCurrentMarket(q,source);}catch{console.error("Current market overview unavailable");}
  const visible=data?.sources.filter(s=>s.provider!=="news"||s.events>0)??[];
  return <main className="content market-overview">
    <section className="editorial-intro">
      <p className="mono kicker">MARKET INTELLIGENCE / CURRENT COVERAGE</p>
      <h1>Market attention.</h1>
      <div className="editorial-deck"><p>Follow the filings, discussions and announcements shaping market attention.</p><span className="mono muted">{data?dateLabel(data.from)+" – "+dateLabel(data.to)+" · UTC":"Coverage unavailable"}</span></div>
    </section>
    {data?<div className="overview-metrics" aria-label="Current data coverage">
      <div><span>Collected events · 7 days</span><strong>{fmt(data.total)}</strong><small>Unique stored records</small></div>
      <div><span>Published · 24 hours</span><strong>{fmt(data.last24)}</strong><small>Within available coverage</small></div>
      <div><span>Ticker-linked events</span><strong>{fmt(data.linked)}</strong><small>Candidate links, not verified relevance</small></div>
      <div><span>Sources with records</span><strong>{data.activeSources}</strong><small>In the current window</small></div>
    </div>:<p role="status" className="empty">Current data is temporarily unavailable. Archived figures are not substituted.</p>}
    {!q && !source && <ResearchHighlights />}
    <section className="editorial-section">
      <div className="editorial-section-head"><div><p className="mono kicker">01 / COVERAGE</p><h2>Where the data comes from</h2></div><span className="mono muted">Published in the last 7 days</span></div>
      {data&&<><p className="muted">Counts are stored events, not total market coverage. A zero means no collected records in this window, not an absence of news.</p>
      <div className="source-list">
        {visible.map(s=><Link href={href(q,source===s.provider?"":s.provider)} key={s.provider} className={"source-row"+(source===s.provider?" source-selected":"")} aria-current={source===s.provider?"true":undefined}>
          <div className="source-ident"><strong>{s.name}</strong><small>{s.kind}</small></div>
          <div className="source-volume"><span className="source-track" aria-hidden="true"><i style={{width:(data.total?100*s.events/data.total:0)+"%"}}/></span><span className="mono">{fmt(s.events)}</span></div>
          <div className="source-detail"><span className="mono">{fmt(s.last24)} / 24h</span><small>{healthLabels[s.health]??"Unknown"} · {stamp(s.lastSuccess)}</small></div>
        </Link>)}
      </div><p className="muted">Select a source to filter the ticker ranking and event stream. Collection runs do not guarantee complete capture.</p></>}
    </section>
    <section className="editorial-section">
      <div className="editorial-section-head"><div><p className="mono kicker">02 / DISCOVERY</p><h2>{q?"Search results":"Most mentioned tickers"}</h2></div>{source&&<Link href={href(q,"")}>Clear {sourceName(source)} filter</Link>}</div>
      <form className="overview-search" role="search" action="/">
        <label htmlFor="ticker-query" className="mono">Ticker or company</label>
        <input id="ticker-query" type="search" name="q" defaultValue={q} maxLength={60} placeholder="NVDA, NVIDIA…"/>
        {source&&<input type="hidden" name="source" value={source}/>}
        <button type="submit">Search</button>{q&&<Link href={href("",source)}>Clear</Link>}
      </form>
      <p className="muted">{source?sourceName(source)+" · ":"All sources · "}Candidate-linked records in the last seven days. Sentiment and current prices are unavailable until their pipelines provide fresh data.</p>
      {data&&<div className="tablewrap"><table className="overview-table"><thead><tr><th scope="col">Company</th><th scope="col">Linked events</th><th scope="col">Sources</th><th scope="col">Sentiment</th><th scope="col">Current price</th></tr></thead><tbody>
        {data.rows.map(r=><tr key={r.symbol}><th scope="row"><Link className="mono" href={"/t/"+encodeURIComponent(r.symbol)}>{r.symbol}</Link><small>{r.name??r.exchange??""}</small></th><td className="mono">{fmt(r.events)}</td><td className="mono">{r.providers}</td><td className="muted">Unavailable</td><td className="muted">Unavailable</td></tr>)}
      </tbody></table>{!data.rows.length&&<p role="status" className="empty">{q?"No matching tickers.":"No ticker-linked events in this window yet. Browse the source stream below."}</p>}</div>}
    </section>
    <section className="editorial-section">
      <div className="editorial-section-head"><div><p className="mono kicker">03 / SOURCE STREAM</p><h2>Recent records</h2></div><span className="mono muted">{source?sourceName(source):"All sources"} · Latest 20</span></div>
      {data&&<div className="source-stream">{data.events.map(e=>{const url=safeEventLink(e.canonical_url);return <article key={e.source+":"+e.external_id} className="stream-row"><div className="mono muted">{sourceName(e.provider)}<br/>{stamp(e.published_at)}</div><div><h3>{url?<a href={url} target="_blank" rel="noopener noreferrer">{e.title}</a>:e.title}</h3><p className="muted">{e.symbols.length?<>Candidate tickers: {e.symbols.map((symbol,i)=><span key={symbol}>{i>0?" · ":""}<Link href={"/t/"+encodeURIComponent(symbol)}>{symbol}</Link></span>)}</>:"No ticker link"}</p></div></article>;})}{!data.events.length&&<p role="status" className="empty">No collected records match this selection.</p>}</div>}
    </section>
    <p className="archive-foot muted">Historical prices and sentiment remain available on ticker pages, explicitly labeled as archived. This overview never substitutes older data for current activity.</p>
  </main>;
}
