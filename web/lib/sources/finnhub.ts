import {getJSON,type SourceEvent} from "./types";
import {safeURL} from "./normalize";
type News={id:number;headline:string;datetime:number;url:string;source?:string;category?:string};
export async function collectCompanyNews(symbol:string,apiKey:string,now=new Date()):Promise<SourceEvent[]>{
  if(!/^[A-Z0-9.^=\-]{1,24}$/.test(symbol)||!apiKey)throw Error("Missing news configuration");
  const from=new Date(now.getTime()-2*86400000).toISOString().slice(0,10),to=now.toISOString().slice(0,10);
  const params=new URLSearchParams({symbol,from,to});
  const data=await getJSON<News[]>("https://finnhub.io/api/v1/company-news?"+params,{"X-Finnhub-Token":apiKey});
  if(!Array.isArray(data))throw Error("Invalid news response");
  return data.slice(0,100).flatMap(item=>{
    if(!Number.isSafeInteger(item.id)||typeof item.headline!=="string"||!item.headline.trim()||!Number.isFinite(item.datetime)||item.datetime<=0)return [];
    let canonicalUrl:string;
    try{canonicalUrl=safeURL(item.url);}catch{return [];}
    const published=new Date(item.datetime*1000);
    if(!Number.isFinite(published.getTime()))return [];
    return [{source:"news" as const,externalId:String(item.id),canonicalUrl,publishedAt:published.toISOString(),title:item.headline,symbols:[symbol],metadata:{publisher:item.source??"unknown",category:item.category??"unknown"}}];
  });
}
