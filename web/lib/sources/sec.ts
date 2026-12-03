import { getJSON, type SourceAdapter, type SourceEvent } from "./types";

type Recent = { accessionNumber: string[]; filingDate: string[]; acceptanceDateTime: string[]; form: string[]; primaryDocument: string[] };
type Submission = { name: string; filings: { recent: Recent } };

/** One adapter per company. Numeric cursor is a page offset, not a durable checkpoint.
 * Production incremental runs must overlap recent pages and upsert by accession ID. */
export class SecSource implements SourceAdapter<number> {
  readonly source = "sec" as const;
  constructor(private company: { cik: string; symbol: string }, private userAgent: string) {
    if (!/^\d{1,10}$/.test(company.cik) || !userAgent.includes("@")) throw new Error("Valid SEC CIK and contact user agent required");
  }
  async fetchPage({cursor=0,limit}: {cursor?:number;limit:number}) {
    if (!Number.isInteger(cursor)||cursor<0||!Number.isInteger(limit)||limit<1||limit>100) throw new Error("Invalid page");
    const cik=this.company.cik.padStart(10,"0");
    const data=await getJSON<Submission>("https://data.sec.gov/submissions/CIK"+cik+".json",{"User-Agent":this.userAgent,"Accept":"application/json"});
    const r=data.filings.recent;
    const items:SourceEvent[]=[];
    const end=Math.min(cursor+limit,r.accessionNumber.length);
    for(let i=cursor;i<end;i++){
      const accession=r.accessionNumber[i],doc=r.primaryDocument[i];
      if(!/^\d{10}-\d{2}-\d{6}$/.test(accession)||!doc||!r.filingDate[i]) continue;
      const accepted=r.acceptanceDateTime?.[i];
      const time=accepted&&/(Z|[+-]\d{2}:?\d{2})$/.test(accepted)?Date.parse(accepted):NaN;
      items.push({source:this.source,externalId:accession,canonicalUrl:"https://www.sec.gov/Archives/edgar/data/"+Number(cik)+"/"+accession.replace(/-/g,"")+"/"+doc.split("/").map(encodeURIComponent).join("/"),publishedAt:Number.isFinite(time)?new Date(time).toISOString():r.filingDate[i]+"T00:00:00Z",title:data.name+" — "+r.form[i],symbols:[this.company.symbol],metadata:{form:r.form[i],timestampPrecision:Number.isFinite(time)?"datetime":"date"}});
    }
    return {items,nextCursor:end<r.accessionNumber.length?end:undefined};
  }
}
