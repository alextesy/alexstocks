export type SourceName = "reddit" | "sec" | "news" | "hacker-news";
export type SourceEvent = {
  source: SourceName;
  externalId: string;
  canonicalUrl: string;
  publishedAt: string;
  title: string;
  symbols: string[];
  metadata?: Record<string, string | number | boolean | null>;
};
export interface SourceAdapter<Cursor = string> {
  readonly source: SourceName;
  fetchPage(options: { cursor?: Cursor; limit: number }): Promise<{
    items: SourceEvent[];
    nextCursor?: Cursor;
  }>;
}

export async function getJSON<T>(url: string, headers: Record<string,string> = {}): Promise<T> {
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Source HTTP " + response.status);
  return await response.json() as T;
}
