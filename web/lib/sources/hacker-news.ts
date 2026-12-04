import {getJSON,type SourceAdapter,type SourceEvent} from "./types";
type Story = {id:number;type:string;title?:string;time:number;url?:string;deleted?:boolean;dead?:boolean;score?:number};
const base="https://hacker-news.firebaseio.com/v0/";

/** Bounded discovery from the official top stories feed. No ticker guesswork.
 * Top-story positions are volatile; use overlapping polls and deduplicate by ID. */
export class HackerNewsSource implements SourceAdapter<number> {
  readonly source="hacker-news" as const;
  constructor(private feed:"topstories"|"newstories"="topstories"){}
  async fetchPage({cursor=0,limit}:{cursor?:number;limit:number}) {
    if(!Number.isInteger(cursor)||cursor<0||!Number.isInteger(limit)||limit<1||limit>20) throw new Error("Invalid page");
    const ids=await getJSON<number[]>(base+this.feed+".json");
    const batch=ids.slice(cursor,cursor+limit);
    const items:SourceEvent[]=[];
    // Bound fan-out to five requests at a time. A failed request fails the page,
    // so the caller can retry without silently skipping records.
    for(let i=0;i<batch.length;i+=5){
      const stories=await Promise.all(batch.slice(i,i+5).map(id=>getJSON<Story|null>(base+"item/"+id+".json")));
      for(const story of stories){
        if(!story||story.dead||story.deleted||story.type!=="story"||!story.title||!Number.isFinite(story.time)) continue;
        items.push({source:this.source,externalId:String(story.id),canonicalUrl:"https://news.ycombinator.com/item?id="+story.id,publishedAt:new Date(story.time*1000).toISOString(),title:story.title,symbols:[],metadata:{score:story.score??0}});
      }
    }
    const end=cursor+batch.length;
    return {items,nextCursor:end<ids.length?end:undefined};
  }
}
