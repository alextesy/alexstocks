import {XMLParser,XMLValidator} from "fast-xml-parser";
import type {SourceEvent} from "./types";
import {safeURL,stableId} from "./normalize";

const feeds=[
  {name:"monetary-policy",url:"https://www.federalreserve.gov/feeds/press_monetary.xml"},
  {name:"speeches-and-testimony",url:"https://www.federalreserve.gov/feeds/speeches_and_testimony.xml"}
];
type Item={title?:string;link?:string;pubDate?:string};
export function parseFedFeed(raw:string,feed:string):SourceEvent[]{
  if(raw.length>2_000_000||/<!\s*(DOCTYPE|ENTITY)/i.test(raw)||XMLValidator.validate(raw)!==true)throw Error("Invalid Fed RSS");
  const parser=new XMLParser({processEntities:false,parseTagValue:false,ignoreAttributes:true});
  const parsed=parser.parse(raw) as {rss?:{channel?:{item?:Item|Item[]}}};
  if(!parsed.rss?.channel)throw Error("Missing RSS channel");
  const items=parsed.rss.channel.item;
  return (Array.isArray(items)?items:items?[items]:[]).flatMap(item=>{
    if(typeof item.title!=="string"||!item.title.trim()||typeof item.link!=="string"||typeof item.pubDate!=="string"||!Number.isFinite(Date.parse(item.pubDate)))return [];
    let canonicalUrl:string;
    try{canonicalUrl=safeURL(new URL(item.link,"https://www.federalreserve.gov").toString());}catch{return [];}
    if(new URL(canonicalUrl).hostname!=="www.federalreserve.gov"||!canonicalUrl.startsWith("https:"))return [];
    return [{source:"news" as const,externalId:stableId(canonicalUrl),canonicalUrl,publishedAt:new Date(item.pubDate).toISOString(),title:item.title,symbols:[],metadata:{feed,publisher:"Federal Reserve"}}];
  });
}
export async function collectFed():Promise<SourceEvent[]>{
  const pages=await Promise.all(feeds.map(async feed=>{
    const response=await fetch(feed.url,{cache:"no-store",signal:AbortSignal.timeout(15000),headers:{Accept:"application/rss+xml, application/xml, text/xml"}});
    if(!response.ok)throw Error("Fed HTTP "+response.status);
    return parseFedFeed(await response.text(),feed.name).slice(0,50);
  }));
  return pages.flat();
}
