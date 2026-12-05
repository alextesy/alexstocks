import Link from "next/link";
import { getResearchHighlights } from "../lib/research";

export async function ResearchHighlights({ symbol }: { symbol?: string }) {
  const highlights = await getResearchHighlights(symbol);
  if (!highlights.length && (symbol || process.env.MARKET_RESEARCH_VISIBLE !== "true")) return null;
  return <section id="research-highlights" className="panel" style={{ marginTop: 16 }}>
    <div className="sectionhead">
      <div>
        <h2>Research highlights</h2>
        <p className="muted">The agent reviews recent AlexStocks events and highlights developments with supporting sources.</p>
      </div>
      <Link href="/agent" className="chip">Agent instructions</Link>
    </div>
    {!highlights.length && <p className="empty">No research highlights available yet.</p>}
    {highlights.map(({ run_date, symbol: ticker, finding, evidence, followups }) =>
      <article key={run_date + ticker} style={{ marginBottom: 16 }}>
        <p className="muted"><Link href={"/t/" + encodeURIComponent(ticker)}>{ticker}</Link> · {run_date} UTC</p>
        <h3>{finding.headline}</h3>
        <p>{finding.observation}</p>
        <p>Watching for {finding.followup_question}</p>
        <ul>{evidence.filter(item => finding.evidence_ids.includes(item.id)).map(item =>
          <li key={item.id}>{/^https?:\/\//i.test(item.canonical_url)
            ? <a href={item.canonical_url}>{item.title}</a> : item.title}</li>
        )}</ul>
        {symbol && followups.map(({ horizon_days, evidence }) => {
          const observed = Object.entries(evidence.distinct_sources_by_type)
            .map(([source, count]) => count + " " + source).join(", ");
          return <p key={horizon_days} className="muted">
            By day {horizon_days} · {observed || "No new items in the collected sources"}
          </p>;
        })}
      </article>
    )}
  </section>;
}
