export const companies = [
  {symbol:"NVDA",name:"NVIDIA",cik:"1045810",aliases:["NVIDIA"]},
  {symbol:"TSLA",name:"Tesla",cik:"1318605",aliases:["Tesla"]},
  {symbol:"MSFT",name:"Microsoft",cik:"789019",aliases:["Microsoft"]},
  {symbol:"PLTR",name:"Palantir",cik:"1321655",aliases:["Palantir"]},
  {symbol:"AMD",name:"AMD",cik:"2488",aliases:["Advanced Micro Devices"]},
  {symbol:"AAPL",name:"Apple",cik:"320193",aliases:[]},
] as const;

/** Conservative first pass: cashtags and distinctive company names.
 * Bare ambiguous symbols or names (e.g. Apple) are not matched. */
export function linkTitle(title:string):string[] {
  return companies.filter(c =>
    new RegExp("(^|[^A-Za-z0-9_])\\$"+c.symbol+"(?=$|[^A-Za-z0-9_])","i").test(title) ||
    c.aliases.some(alias=>new RegExp("\\b"+alias+"\\b","i").test(title))
  ).map(c=>c.symbol);
}
