/** Market observations are not article sentiment. No live requests or storage yet. */
export type PredictionObservation={
  provider:"kalshi"|"polymarket";marketId:string;outcomeId:string;question:string;
  observedAt:string;probability:number;priceKind:"last_trade"|"midpoint"|"bid"|"ask";
  volume?:number;volumeUnit?:"contracts"|"usd";currency?:string;
};
export function normalizePrediction(input:PredictionObservation):PredictionObservation{
  if(!["kalshi","polymarket"].includes(input.provider)||!input.marketId||!input.outcomeId||!input.question.trim())throw Error("Invalid market identity");
  if(!["last_trade","midpoint","bid","ask"].includes(input.priceKind)||!Number.isFinite(input.probability)||input.probability<0||input.probability>1)throw Error("Invalid probability");
  if(!/(Z|[+-]\d{2}:?\d{2})$/.test(input.observedAt)||!Number.isFinite(Date.parse(input.observedAt)))throw Error("Invalid observation time");
  if(input.volume!==undefined&&(!Number.isFinite(input.volume)||input.volume<0||!input.volumeUnit))throw Error("Volume requires unit");
  return {...input,observedAt:new Date(input.observedAt).toISOString()};
}
