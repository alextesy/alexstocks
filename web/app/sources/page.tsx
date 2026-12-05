import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentMarket, normalizeSource, safeEventLink, sourceName, type CurrentMarket } from "../../lib/current-market";

export const metadata: Metadata = { title: "Sources | AlexStocks" };
export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("en-US");
function stamp(value:string|null) {
  return value?new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"UTC"}).format(new Date(value))+" UTC":"—";
}

function href(source: string) {
  return source ? "/sources?" + new URLSearchParams({source}) : "/sources";
}

const healthLabels:Record<string,string>={"recent-run":"Recent run",stale:"Last run stale",error:"Collection error",pending:"Pending",observed:"Records available","no-run":"No recorded run"};

export default async function SourcesPage({searchParams}: {searchParams: Promise<{source?: string | string[]}>}) {
  const params = await searchParams;
  const source = normalizeSource(typeof params.source === "string" ? params.source : "");
  let data: CurrentMarket | null = null;
  try { data = await getCurrentMarket("", source); }
  catch { console.error("Market sources unavailable"); }
  const visible = data?.sources.filter(s => s.provider !== "news" || s.events > 0) ?? [];

  return <main className="content market-overview">
    <section className="editorial-intro">
      <h1>Sources</h1>
      <div className="editorial-deck"><p>See what AlexStocks collects, when each source last ran successfully, and which records mention candidate tickers.</p></div>
    </section>
    <section id="sources" className="editorial-section">
      <div className="editorial-section-head"><h2>Source coverage</h2><span className="mono muted">Published in the last 7 days</span></div>
      {data ? <>
        <div className="overview-metrics" aria-label="Current data coverage">
          <div><span>Collected events · 7 days</span><strong>{fmt(data.total)}</strong></div>
          <div><span>Published · 24 hours</span><strong>{fmt(data.last24)}</strong></div>
          <div><span>Ticker-linked events</span><strong>{fmt(data.linked)}</strong></div>
          <div><span>Sources with records</span><strong>{data.activeSources}</strong></div>
        </div>
        <div className="source-list">
          {visible.map(s=><Link href={href(source===s.provider?"":s.provider)+"#records"} key={s.provider} className={"source-row"+(source===s.provider?" source-selected":"")} aria-current={source===s.provider?"true":undefined}>
            <div className="source-ident"><strong>{s.name}</strong><small>{s.kind}</small></div>
            <div className="source-volume"><span className="source-track" aria-hidden="true"><i style={{width:(data.total?100*s.events/data.total:0)+"%"}}/></span><span className="mono">{fmt(s.events)}</span></div>
            <div className="source-detail"><span className="mono">{fmt(s.last24)} / 24h</span><small>{healthLabels[s.health]??"Unknown"} · {stamp(s.lastSuccess)}</small></div>
          </Link>)}
        </div>
        <p className="muted">Select a source to filter recent records. Counts reflect collected records.</p>
      </> : <p role="status" className="empty">Current source coverage is temporarily unavailable.</p>}
    </section>
    <section id="records" className="editorial-section">
      <div className="editorial-section-head">
        <div><h2>Recent records</h2><span className="mono muted">{source ? sourceName(source) : "All sources"} · Latest 20</span></div>
        {source && <Link href="/sources#records">Show all sources</Link>}
      </div>
      {source && <p><Link href={"/?" + new URLSearchParams({source}) + "#stocks"}>View stocks linked to {sourceName(source)}</Link></p>}
      {data&&<div className="source-stream">{data.events.map(e=>{const url=safeEventLink(e.canonical_url);return <article key={e.source+":"+e.external_id} className="stream-row"><div className="mono muted">{sourceName(e.provider)}<br/>{stamp(e.published_at)}</div><div><h3>{url?<a href={url} target="_blank" rel="noopener noreferrer">{e.title}</a>:e.title}</h3><p className="muted">{e.symbols.length?<>Candidate tickers: {e.symbols.map((symbol,i)=><span key={symbol}>{i>0?" · ":""}<Link href={"/t/"+encodeURIComponent(symbol)}>{symbol}</Link></span>)}</>:"No ticker link"}</p></div></article>;})}{!data.events.length&&<p role="status" className="empty">No collected records match this selection.</p>}</div>}
    </section>
  </main>;
}
