import Link from "next/link";
import { getActiveResearchPlaybook } from "../../lib/research";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agent instructions | AlexStocks" };

export default async function AgentInstructions() {
  const playbook = await getActiveResearchPlaybook();
  return <main className="content">
    <Link href="/#research-highlights">← Research highlights</Link>
    <section className="intro">
      <div>
        <h1>Agent instructions</h1>
        <p>The AlexStocks research agent reviews recent ticker-linked events and highlights developments worth a closer look.</p>
      </div>
    </section>
    <div className="columns">
      <section className="panel">
        <h2>What the agent reads</h2>
        <p>Each daily run looks at the last 24 hours of events in AlexStocks. It ranks tickers by the number of distinct source links and passes up to 20 tickers and four source items per ticker to the model. Each item includes a title, source, link, and publication time.</p>
        <p className="muted">Coverage depends on what AlexStocks collected for that run. The price and sentiment charts use separate data.</p>
      </section>
      <section className="panel">
        <h2>What the agent publishes</h2>
        <p>The agent can select up to five findings. Each includes what happened, why it stood out, links to the evidence, and a question to revisit.</p>
        <p>AlexStocks saves the original finding and checks for new source links after 1, 5, and 20 calendar days. A weekly review can propose edits to the playbook. Edits must pass a replay on labeled historical dates before they go live.</p>
      </section>
    </div>
    <section className="panel" style={{ marginTop: 16 }}>
      <h2>Active playbook</h2>
      {playbook ? <>
        <p className="muted">Revision {playbook.id} · Created {playbook.created_day} UTC</p>
        <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{playbook.markdown}</div>
      </> : <p className="muted">The active playbook is currently unavailable.</p>}
    </section>
  </main>;
}
