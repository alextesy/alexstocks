import { randomUUID } from "node:crypto";
import { database } from "./db";
import { companies } from "./universe";
import { getJSON } from "./sources/types";
import type { SourceEvent } from "./sources/types";

type FilingRows = { accessionNumber:string[]; filingDate:string[]; acceptanceDateTime?:string[]; form:string[]; primaryDocument:string[] };
type Archive = {name:string;filingFrom:string;filingTo:string};
type Submission = {name:string;filings:{recent:FilingRows;files:Archive[]}};
type Job = {job_key:string;symbol:string;archive_file:string|null;start_date:string;end_date:string;attempts:number};
const SEC="https://data.sec.gov/submissions/";
const archivePattern=/^CIK\d{10}-submissions-\d+\.json$/;
const datePattern=/^\d{4}-\d{2}-\d{2}$/;

export function toEvents(rows:FilingRows,company:{symbol:string;cik:string;name:string},start:string,end:string):SourceEvent[]{
  const events=new Map<string,SourceEvent>();
  for(let i=0;i<rows.accessionNumber.length;i++){
    const date=rows.filingDate[i], accession=rows.accessionNumber[i], doc=rows.primaryDocument[i];
    if(!datePattern.test(date)||date<start||date>end||!/^\d{10}-\d{2}-\d{6}$/.test(accession)||!doc)continue;
    const time=rows.acceptanceDateTime?.[i];
    const ms=time&&/(Z|[+-]\d{2}:?\d{2})$/.test(time)?Date.parse(time):NaN;
    events.set(accession,{source:"sec",externalId:accession,
      canonicalUrl:"https://www.sec.gov/Archives/edgar/data/"+Number(company.cik)+"/"+accession.replace(/-/g,"")+"/"+doc.split("/").map(encodeURIComponent).join("/"),
      publishedAt:Number.isFinite(ms)?new Date(ms).toISOString():date+"T00:00:00Z",
      title:company.name+" — "+(rows.form[i]??"Filing"),symbols:[company.symbol],
      metadata:{form:rows.form[i]??"unknown",timestampPrecision:Number.isFinite(ms)?"datetime":"date"}});
  }
  return [...events.values()];
}

export async function seedSecBackfill(){
  const sql=database();
  // A stable job per company; repeat invocations never reset progress or move the range.
  const created=await sql`INSERT INTO intelligence.backfill_jobs(job_key,source,symbol,start_date,end_date)
  SELECT 'sec:initial-year:'||symbol,'sec',symbol,current_date-365,current_date
  FROM unnest(${companies.map(c=>c.symbol)}::text[]) AS t(symbol)
  ON CONFLICT(job_key) DO NOTHING RETURNING job_key`;
  return created.length;
}

export async function runSecBackfill(){
  if(process.env.PIPELINE_OWNER==="python"||process.env.ENABLE_HISTORICAL_BACKFILL!=="true")return {state:"disabled"};
  if(process.env.ENABLE_SEC!=="true"||process.env.ENABLE_BACKFILL!=="true"||!process.env.SEC_USER_AGENT?.includes("@"))return {state:"disabled"};
  const sql=database();
  await seedSecBackfill();
  const token=randomUUID();
  const claimed=await sql`WITH candidate AS (
    SELECT job_key FROM intelligence.backfill_jobs
    WHERE source='sec' AND attempts<5 AND next_attempt_at<=now()
      AND (state='pending' OR (state='running' AND lease_until<now()))
    ORDER BY created_at,job_key LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE intelligence.backfill_jobs b SET state='running',attempts=attempts+1,
    lease_token=${token}::uuid,lease_until=now()+interval '3 minutes'
    FROM candidate c WHERE b.job_key=c.job_key
    RETURNING b.job_key,b.symbol,b.archive_file,b.start_date::text,b.end_date::text,b.attempts`;
  // Mark final-attempt abandoned leases failed, rather than leave them silently stranded.
  await sql`UPDATE intelligence.backfill_jobs SET state='failed',lease_token=NULL,lease_until=NULL,last_error='retry budget exhausted'
    WHERE state='running' AND attempts>=5 AND lease_until<now()`;
  if(!claimed.length)return {state:"idle"};
  const job=claimed[0] as Job;
  try{
    const company=companies.find(c=>c.symbol===job.symbol);
    if(!company)throw new Error("Unknown symbol");
    const headers={"User-Agent":process.env.SEC_USER_AGENT!,"Accept":"application/json"};
    const cik=company.cik.padStart(10,"0");
    let rows:FilingRows;
    let archives:Archive[]=[];
    if(job.archive_file){
      if(!archivePattern.test(job.archive_file)||!job.archive_file.startsWith("CIK"+cik+"-"))throw Error("Invalid archive");
      rows=await getJSON<FilingRows>(SEC+job.archive_file,headers);
    }else{
      const data=await getJSON<Submission>(SEC+"CIK"+cik+".json",headers);
      rows=data.filings.recent;
      archives=(data.filings.files??[]).filter(a=>archivePattern.test(a.name)&&a.name.startsWith("CIK"+cik+"-")&&a.filingFrom<=job.end_date&&a.filingTo>=job.start_date);
    }
    const events=toEvents(rows,company,job.start_date,job.end_date);
    const batch=events.map(e=>({source:e.source,external_id:e.externalId,canonical_url:e.canonicalUrl,published_at:e.publishedAt,title:e.title,symbols:e.symbols,metadata:e.metadata??{}}));
    // Atomic fenced write: persist events, enqueue discovered archive partitions,
    // and finish the current partition in a single statement.
    const result=await sql`WITH owned AS (
      SELECT * FROM intelligence.backfill_jobs WHERE job_key=${job.job_key}
       AND lease_token=${token}::uuid AND lease_until>now() FOR UPDATE
    ), written AS (
      INSERT INTO intelligence.events(source,external_id,canonical_url,published_at,title,symbols,metadata)
      SELECT e.source,e.external_id,e.canonical_url,e.published_at,e.title,e.symbols,e.metadata
      FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS e(source text,external_id text,canonical_url text,published_at timestamptz,title text,symbols text[],metadata jsonb)
      CROSS JOIN owned
      ON CONFLICT(source,external_id) DO UPDATE SET symbols=ARRAY(SELECT DISTINCT unnest(intelligence.events.symbols||excluded.symbols))
      RETURNING 1
    ), queued AS (
      INSERT INTO intelligence.backfill_jobs(job_key,source,symbol,archive_file,start_date,end_date)
      SELECT o.job_key||':'||a.name,o.source,o.symbol,a.name,o.start_date,o.end_date
      FROM owned o CROSS JOIN jsonb_to_recordset(${JSON.stringify(archives)}::jsonb) AS a(name text)
      ON CONFLICT(job_key) DO NOTHING RETURNING 1
    ) UPDATE intelligence.backfill_jobs SET state='done',lease_token=NULL,lease_until=NULL,finished_at=now(),
      processed=(SELECT count(*) FROM written),last_error=NULL WHERE job_key IN(SELECT job_key FROM owned)
      RETURNING processed,(SELECT count(*) FROM queued)::int AS queued`;
    return result.length?{state:"ok",processed:Number(result[0].processed),queued:Number(result[0].queued)}:{state:"lease-expired"};
  }catch(error){
    console.error("SEC backfill failed",error instanceof Error?error.name:"UnknownError");
    await sql`UPDATE intelligence.backfill_jobs SET state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
      next_attempt_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error='partition failed'
      WHERE job_key=${job.job_key} AND lease_token=${token}::uuid`;
    return {state:"failed"};
  }
}
