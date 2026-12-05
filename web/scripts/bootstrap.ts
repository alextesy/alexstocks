import { readFile } from "node:fs/promises";
import { database } from "../lib/db";
import { ingest } from "../lib/ingest";

async function main(){
  // Explicit opt-in, production only; previews and local builds never touch production.
  if(process.env.VERCEL_ENV!=="production"||process.env.BOOTSTRAP_DATA!=="true")return;
  const sql=database();
  for(const name of ["001_market_intelligence.sql","002_backfill.sql","003_hn_backfill.sql"]){
    const raw=await readFile(new URL("../db/"+name,import.meta.url),"utf8");
    // These two reviewed migration files contain simple semicolon-delimited SQL,
    // no procedural bodies or semicolons inside literals.
    const statements=raw.split(";").map(s=>s.trim()).filter(s=>s&&!/^(BEGIN|COMMIT)$/i.test(s));
    await sql.transaction(statements.map(s=>sql.query(s)));
    console.log("Applied migration:",name);
  }
  if(process.env.PIPELINE_OWNER!=="python"&&process.env.ENABLE_HACKER_NEWS==="true"){
    const prior=await sql`SELECT last_success_at FROM intelligence.source_status WHERE source='hacker-news'`;
    if(!prior[0]?.last_success_at){
      const result=await ingest("hacker-news");
      if(result.state!=="ok")throw Error("Initial HN collection not successful: "+result.state);
      console.log("Initial HN collection:",result.processed,"records processed");
    }
  }
  const rows=await sql`SELECT source,count(*)::int AS records FROM intelligence.events GROUP BY source ORDER BY source`;
  console.log("Database coverage:",JSON.stringify(rows));
}
main().catch(e=>{console.error("Bootstrap failed:",e instanceof Error?e.name:"UnknownError");process.exitCode=1;});
