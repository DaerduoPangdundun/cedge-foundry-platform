import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {requiresCompleteCadDelivery} from "./platform_agent_cad_request_intent.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";

export function cadCompleteSourceRequestIntent(input:string):{literal:boolean; remainingInput:string}{
  const actions=String.raw`(?:\b(?:why|explain|analysis|analy[sz]e|compare|diff|summari[sz]e|sum|total|group|risk|classify|estimate|price|cost)\b|解释|解釋|分析|对比|對比|比较|比較|汇总|彙總|合计|合計|求和|分类|分類|风险|風險|价格|價格|成本|计算|計算|统计|統計)`;
  const analyticInput=input.replace(new RegExp(String.raw`(?:不要|无需|無需|不用|不必|不需|别|別|do\s+not|don't|without|no(?:\s+need\s+to)?)\s*(?:进行|進行|做|任何|any)?\s*${actions}(?:\s*(?:、|,|和|与|與|或|and|or)\s*${actions})*`,"giu"),"");
  const analytic=new RegExp(actions,"iu").test(analyticInput);
  const transportInput=analyticInput.replace(/(?:不要|无需|無需|不用|别|別|do\s+not|don't)\s*(?:使用|use)?\s*(?:分页|分頁|逐页|逐頁|pagination|paged|page-by-page|page\s+by\s+page)/giu,"");
  const explicitPage=/\bdeliveryScope\s*[:=]\s*["']?page\b|分页|分頁|逐页|逐頁|\b(?:paged|pagination|page-by-page|page\s+by\s+page)\b/iu.test(transportInput);
  return {literal:requiresCompleteCadDelivery(input)&&!analytic&&!explicitPage,
    remainingInput:transportInput};
}

/** Source selectors and filters stay untouched. Analytical tasks retain row access. */
export function cadCompleteSourceArguments(args:Record<string,unknown>,history:AgentToolCallPreview[],input:string,config:Record<string,unknown>){
  if(config.argumentSelection!=="model"||Object.keys(row(config.modelInputSchema)).length||config.deliveryScope!==undefined
    ||args.operation!=="boq_candidates"||!["electrical_parts_list","electrical_connection_points"].includes(String(args.candidateSource))
    ||Number(args.offset??0)!==0||Number(args.blockedOffset??0)!==0
    ||history.some(call=>call.name==="agent.cad"&&(call.ok===false||row(call.resultPreview).ok===false)))return args;
  if(cadCompleteSourceRequestIntent(input).literal)
    return args.deliveryScope==="all_rows"?args:{...args,deliveryScope:"all_rows",offset:0,blockedOffset:0};
  return args.deliveryScope==="all_rows"?{...args,deliveryScope:"page"}:args;
}
