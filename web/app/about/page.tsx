import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "About | AlexStocks" };

export default function About() {
  return <main className="content market-overview">
    <section className="editorial-intro">
      <h1>About AlexStocks</h1>
      <div className="editorial-deck"><p>AlexStocks explores how market discussion, sentiment, and company events relate to historical prices.</p></div>
    </section>
    <section className="editorial-section">
      <h2>What you can explore</h2>
      <p>Use <Link href="/">Stocks</Link> to find ticker activity, archived discussion, and price observations. Use <Link href="/sources">Sources</Link> to see where recent records came from and when collection last ran successfully.</p>
    </section>
    <section className="editorial-section">
      <h2>How to read the data</h2>
      <p>Recent counts reflect the records AlexStocks collected. Ticker links are candidates, and historical observations can be incomplete or stale. Sentiment may be missing or inaccurate. AlexStocks is for research and education.</p>
    </section>
  </main>;
}
