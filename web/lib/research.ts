import { database } from "./db";

type Highlight = {
  run_date: string;
  symbol: string;
  finding: {
    headline: string;
    observation: string;
    followup_question: string;
    evidence_ids: number[];
  };
  evidence: { id: number; canonical_url: string; title: string }[];
  followups: { horizon_days: number; evidence: { distinct_sources_by_type: Record<string, number> } }[];
};

export async function getResearchHighlights(symbol?: string): Promise<Highlight[]> {
  if (process.env.MARKET_RESEARCH_VISIBLE !== "true") return [];
  try {
    const sql = database();
    return await sql`
      SELECT h.run_date::text, h.symbol, h.finding, r.candidates->h.symbol AS evidence,
             coalesce(f.followups, '[]'::jsonb) AS followups
      FROM intelligence.research_highlights h JOIN intelligence.research_runs r USING (run_date)
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('horizon_days', horizon_days, 'evidence', evidence)
                        ORDER BY horizon_days) AS followups
        FROM intelligence.research_followups
        WHERE run_date=h.run_date AND symbol=h.symbol
      ) f ON true
      WHERE (${symbol ?? null}::text IS NULL OR h.symbol=${symbol ?? null})
      ORDER BY h.run_date DESC, h.symbol LIMIT ${symbol ? 10 : 5}
    ` as Highlight[];
  } catch {
    console.error("Research highlights unavailable");
    return [];
  }
}
