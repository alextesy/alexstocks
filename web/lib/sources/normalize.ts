import {createHash} from "node:crypto";
import type {SourceEvent,SourceName} from "./types";

export type Provider = "sec"|"hacker-news"|"federal-reserve"|"finnhub"|"reddit"|"news";
export const NORMALIZATION_VERSION=1;
const families:Record<Provider,SourceName>={"sec":"sec","hacker-news":"hacker-news","federal-reserve":"news","finnhub":"news","reddit":"reddit","news":"news"};
const metadataKeys=new Set(["score","comments","archive","form","timestampPrecision","publisher","category","feed","linkedUrl"]);
export function stableId(value:string){return createHash("sha256").update(value).digest("hex");}
export function safeURL(value:string){
  const url=new URL(value);
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password||value.length>4096)throw Error("Invalid event URL");
  url.hash="";
  return url.toString();
}
export function normalizeEvent(event:SourceEvent,provider:Provider=event.source) {
  if(families[provider]!==event.source)throw Error("Provider/source mismatch");
  const id=event.externalId.trim(), title=event.title.trim();
  if(!id||id.length>256||!title||title.length>4096)throw Error("Invalid event identity or title");
  if(!/(Z|[+-]\d{2}:?\d{2})$/.test(event.publishedAt))throw Error("Timestamp requires timezone");
  const time=Date.parse(event.publishedAt);
  if(!Number.isFinite(time))throw Error("Invalid timestamp");
  const symbols=[...new Set(event.symbols.map(s=>s.trim().toUpperCase()))].filter(s=>/^[A-Z0-9.^=\-]{1,24}$/.test(s)).sort();
  const metadata=Object.fromEntries(Object.entries(event.metadata??{}).filter(([key,value])=>metadataKeys.has(key)&&(value===null||typeof value==="boolean"||typeof value==="string"&&value.length<=4096||typeof value==="number"&&Number.isFinite(value))));
  const kind=provider==="sec"?"filing":provider==="federal-reserve"?"official_announcement":provider==="hacker-news"||provider==="reddit"?"discussion":"news";
  return {source:event.source,external_id:provider===event.source?id:provider+":"+id,canonical_url:safeURL(event.canonicalUrl),published_at:new Date(time).toISOString(),title,symbols,metadata:{...metadata,normalizationVersion:NORMALIZATION_VERSION,provider,kind,timestampPrecision:metadata.timestampPrecision==="date"?"date":"datetime",tickerLinkStatus:"candidate"}};
}
export function normalizeBatch(events:SourceEvent[],provider:Provider){
  const unique=new Map<string,ReturnType<typeof normalizeEvent>>();
  for(const event of events){
    const normalized=normalizeEvent(event,provider),key=normalized.source+":"+normalized.external_id;
    const previous=unique.get(key);
    unique.set(key,{...normalized,symbols:[...new Set([...(previous?.symbols??[]),...normalized.symbols])].sort()});
  }
  return [...unique.values()];
}
