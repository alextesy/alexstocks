/** Vendor-neutral, versioned questions. No provider calls or paid inference. */
export const QUESTION_SET_VERSION="finance-v1";
export type Question={id:string;prompt:string;options:readonly string[]};
const q=(id:string,prompt:string,options:readonly string[]):Question=>({id,prompt,options});
export const ARTICLE_QUESTIONS=[
  q("relevance","How relevant is this text to financial markets?",["irrelevant","relevant","unclear"]),
  q("type","What is the primary content type?",["news","analysis","opinion","question","meme","promotion","official_disclosure","other","unclear"]),
  q("topic","What is the primary financial topic?",["earnings","guidance","valuation","macro","product","competition","regulation","merger","financing","other","unclear"]),
  q("substance","How much useful financial reasoning or factual content does the text contain?",["low","medium","high","unclear"]),
  q("claim_type","How is the central claim presented (not whether it is true)?",["reported_fact","rumor","opinion","prediction","unclear"]),
  q("promotion","Is this primarily promotional or spam-like?",["yes","no","unclear"])
] as const;
export function tickerQuestions(symbol:string):Question[]{
  if(!/^[A-Z0-9.^=\-]{1,24}$/.test(symbol))throw Error("Invalid symbol");
  return [
    q("ticker_relevance","Does the text materially refer to "+symbol+"?",["yes","no","unclear"]),
    q("stance","What is the expressed investment stance toward "+symbol+"?",["bullish","bearish","neutral","unclear"]),
    q("direction","What future price direction is explicitly predicted for "+symbol+"?",["up","down","flat","no_prediction","unclear"]),
    q("horizon","What explicit investment horizon is expressed for "+symbol+"?",["intraday","short_term","long_term","unspecified","unclear"])
  ];
}
export type DecisionInput={eventKey:string;contentHash:string;text:string;ticker?:string;questionSetVersion:string;questions:readonly Question[]};
export type DecisionResult={provider:string;modelVersion:string;questionSetVersion:string;probabilities:Record<string,Record<string,number>>;usage?:{inputTokens:number;outputTokens:number;costUsd?:number}};
export interface DecisionProvider {
  readonly name:string;
  decide(input:DecisionInput):Promise<DecisionResult>;
}
export function validateResult(input:DecisionInput,result:DecisionResult):DecisionResult{
  if(!result.provider||!result.modelVersion||result.questionSetVersion!==input.questionSetVersion)throw Error("Invalid decision provenance");
  if(Object.keys(result.probabilities).length!==input.questions.length)throw Error("Unexpected question IDs");
  for(const question of input.questions){
    const distribution=result.probabilities[question.id];
    if(!distribution||Object.keys(distribution).length!==question.options.length)throw Error("Missing probability distribution");
    let sum=0;
    for(const option of question.options){
      const value=distribution[option];
      if(!Number.isFinite(value)||value<0||value>1)throw Error("Invalid probability");
      sum+=value;
    }
    if(Math.abs(sum-1)>0.0001)throw Error("Probabilities do not sum to one");
  }
  return result;
}
