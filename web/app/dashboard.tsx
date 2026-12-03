"use client";

import { useMemo, useState } from "react";

const sources = ["Reddit", "SEC", "News", "Hacker News"] as const;
type Source = typeof sources[number];
type Window = "24h" | "7d";
const companies = [
  { symbol:"NVDA", name:"NVIDIA", sector:"Semiconductors" },
  { symbol:"TSLA", name:"Tesla", sector:"Automotive" },
  { symbol:"MSFT", name:"Microsoft", sector:"Software" },
  { symbol:"PLTR", name:"Palantir", sector:"Software" },
  { symbol:"AMD", name:"AMD", sector:"Semiconductors" },
  { symbol:"AAPL", name:"Apple", sector:"Consumer tech" },
];
const fixture = companies.flatMap((company,i) => sources.map((source,j) => ({
  symbol:company.symbol, source, mentions: Math.max(8, 280-i*38-j*33),
  prior:Math.max(5, 100-i*11+j*13), sentiment: [0.72,-0.24,0.48,0.55,0.31,0.12][i] * (1-j*0.15),
  title: ["Example discussion about demand", "Example filing activity", "Example headline about earnings", "Example technology discussion"][j],
  age: (i+j+1)*2,
})));
function signed(n:number) { return (n>0?"+":"")+Math.round(n)+"%"; }

export default function Dashboard() {
  const [period,setPeriod]=useState<Window>("24h");
  const [active,setActive]=useState<Source[]>([...sources]);
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState("NVDA");
  const [watch,setWatch]=useState<string[]>([]);
  const [watchOnly,setWatchOnly]=useState(false);
  const rows=useMemo(()=>companies.map(c=>{
    const records=fixture.filter(r=>r.symbol===c.symbol&&active.includes(r.source));
    const factor=period==="7d"?5:1;
    const mentions=records.reduce((s,r)=>s+r.mentions*factor,0);
    const baseline=records.reduce((s,r)=>s+r.prior*factor,0);
    return {...c,mentions,velocity:baseline?100*(mentions-baseline)/baseline:0,
      sentiment:mentions?records.reduce((s,r)=>s+r.sentiment*r.mentions*factor,0)/mentions:0,
      diversity:records.length,records};
  }).filter(c=>(c.name+" "+c.symbol+" "+c.sector).toLowerCase().includes(query.toLowerCase())&&(!watchOnly||watch.includes(c.symbol))).sort((a,b)=>b.velocity-a.velocity),[active,period,query,watch,watchOnly]);
  const total=rows.reduce((s,r)=>s+r.mentions,0);
  const sentiment=total?rows.reduce((s,r)=>s+r.sentiment*r.mentions,0)/total:0;
  const focused=rows.find(r=>r.symbol===selected)??rows[0];
  const toggleSource=(source:Source)=>setActive(a=>a.includes(source)?a.filter(s=>s!==source):[...a,source]);
  const toggleWatch=(symbol:string)=>setWatch(a=>a.includes(symbol)?a.filter(s=>s!==symbol):[...a,symbol]);
  return <main className="shell">
    <header className="top"><div className="brand"><span className="logo">A<span>↗</span></span><div><strong>AlexStocks</strong><small>MARKET INTELLIGENCE</small></div></div><span className="preview">● DEMO DATA</span></header>
    <section className="intro"><div><p className="eyebrow">MARKET RADAR / OVERVIEW</p><h1>What is moving attention?</h1><p>Track emerging conversations and catalysts across market sources.</p></div><div className="tabs" aria-label="Time window">{(["24h","7d"] as Window[]).map(p=><button key={p} aria-pressed={p===period} className={p===period?"on":""} onClick={()=>setPeriod(p)}>{p}</button>)}</div></section>
    <aside className="notice">Preview with synthetic data. Not live market information. Watchlist resets on reload.</aside>
    <section className="filters" aria-label="Source filters"><span>Sources</span>{sources.map(s=><button key={s} aria-pressed={active.includes(s)} className={active.includes(s)?"chip active":"chip"} onClick={()=>toggleSource(s)}>{s}</button>)}</section>
    <section className="stats" aria-label="Overview">
      <article className="panel metric"><span>Total mentions</span><strong>{total.toLocaleString()}</strong><small>Across filtered sources</small></article>
      <article className="panel metric"><span>Weighted sentiment</span><strong className={sentiment>=0?"up":"down"}>{sentiment.toFixed(2)}</strong><small>Scale: −1 to +1</small></article>
      <article className="panel metric"><span>Unusual attention</span><strong>{rows.filter(r=>r.velocity>=100).length}</strong><small>At least 2× baseline</small></article>
      <article className="panel metric"><span>Active sources</span><strong>{active.length}<em> / {sources.length}</em></strong><small>Selected demo sources</small></article>
    </section>
    <div className="columns">
      <section className="panel radar"><div className="sectionhead"><div><p className="eyebrow">DISCOVERY</p><h2>Trending tickers</h2></div><button className="chip" aria-pressed={watchOnly} onClick={()=>setWatchOnly(x=>!x)}>{watchOnly?"★ Watchlist":"☆ Watchlist"}</button></div>
        <label className="search"><span>⌕</span><input aria-label="Search stocks" placeholder="Search ticker, company or sector" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <div className="tablewrap"><table><thead><tr><th>Company</th><th>Mentions</th><th>Velocity</th><th>Sentiment</th><th><span className="sr">Watch</span></th></tr></thead><tbody>{rows.map(r=><tr key={r.symbol} className={focused?.symbol===r.symbol?"selected":""}><td><button className="ticker" onClick={()=>setSelected(r.symbol)}><b>{r.symbol}</b><small>{r.name}</small></button></td><td>{r.mentions.toLocaleString()}</td><td className={r.velocity>=0?"up":"down"}>{signed(r.velocity)}</td><td><span className={r.sentiment>=0?"up":"down"}>{r.sentiment.toFixed(2)}</span></td><td><button className="star" aria-label={(watch.includes(r.symbol)?"Remove ":"Add ")+r.symbol+" watchlist"} aria-pressed={watch.includes(r.symbol)} onClick={()=>toggleWatch(r.symbol)}>{watch.includes(r.symbol)?"★":"☆"}</button></td></tr>)}</tbody></table>{rows.length===0&&<p className="empty">No matching tickers.</p>}</div>
      </section>
      <section className="panel detail"><p className="eyebrow">TICKER INTELLIGENCE</p>{focused?<><h2>{focused.symbol} <span className="muted">/ {focused.name}</span></h2><p className="muted">{focused.sector} · {focused.diversity} selected sources</p><h3>Attention by source</h3><div className="bars">{focused.records.map(r=><div key={r.source}><div className="barlabel"><span>{r.source}</span><b>{r.mentions*(period==="7d"?5:1)}</b></div><div className="track"><div style={{width:(100*r.mentions/Math.max(...focused.records.map(x=>x.mentions),1))+"%"}}/></div></div>)}</div><h3>Evidence feed <span className="muted">/ examples</span></h3>{focused.records.map(r=><article className="event" key={r.source}><span className="source">{r.source}</span><p>{r.title}</p><small>{r.age}h ago · Synthetic</small></article>)}{!focused.records.length&&<p className="empty">Select a source to explore.</p>}</>:<p className="empty">Select a ticker to inspect.</p>}</section>
    </div>
    <footer>AlexStocks v2 • Research and education • Synthetic preview</footer>
  </main>;
}
