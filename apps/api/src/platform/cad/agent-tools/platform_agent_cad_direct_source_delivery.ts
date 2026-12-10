import {checkCadFinalDelivery, type CadDeliveryCheck} from "./platform_agent_cad_delivery_gate.js";
import {cadCompleteSourceRequestIntent} from "./platform_agent_cad_complete_source_arguments.js";
import type {AgentModelToolLoopRuntimeInput, AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import {verifiedCadCompleteSourceStatus} from "../../../core/runtime/cad/cad_complete_source.js";
import {cadSourceUnavailableDelivery} from "./platform_agent_cad_source_unavailable.js";

/** A closed vocabulary keeps unknown extra work on the normal model path. This
 * recognizes source-list requests, not arbitrary natural-language completion. */
export function cadLiteralSourceListOnly(input:string, calls:AgentToolCallPreview[]):boolean {
  const intent=cadCompleteSourceRequestIntent(input);
  if(!intent.literal)return false;
  let rest=intent.remainingInput;
  for(const call of calls){
    const name=row(row(call.resultPreview).drawing).name;
    if(typeof name==="string"&&name.length)rest=rest.split(name).join(" ");
  }
  rest=rest.replace(/[A-Za-z0-9_#().-]+\.(?:dwg|dxf|pdf)\b/giu," ")
    .replace(/(?:不要|無需|无需|不用|不必|不需|别|別|不)\s*(?:只|仅|僅)?\s*(?:(?:列出?|显示|顯示|给|給|提供|读取|讀取)\s*)?(?:前\s*\d+\s*(?:项|項|条|條|行|个|個)|筛选|篩選|合并|合併|补填|補填)/gu," ")
    .replace(/\b(?:do\s+not|don't|without)\s+(?:filter|merge|fill|deduplicate)(?:\s+(?:the\s+)?(?:rows|records))?\b/giu," ")
    .replace(/\b(?:please|only|just|list|show|read|return|display|provide|follow|all|every|complete|full|entire|original|raw|source|authored|electrical|drawing|drawings|bom|bills?|of|materials|parts|table|tables|rows?|records?|candidates?|terminal|fields?|connection|points?|from|for|in|the|this|that|its|with|and|or|to|as|a|by|referenced?|target|preserve|keep|verbatim|quantity|quantities|catalogue|catalog|number|numbers|manufacturer|description|tag|tags)\b/giu," ")
    .replace(/(?:电气图纸|電氣圖紙|电气|電氣|开关柜|開關櫃|全部|所有|完整|原始|原文|原样|原樣|清单|清單|记录|記錄|图纸|圖紙|表格|表内|表內|自带|自帶|自有|引用|目标|目標|跟随|跟隨|读取|讀取|列出|显示|顯示|提供|输出|輸出|展示|保留|保持|数量|數量|料号|料號|制造商|製造商|名称|名稱|描述|源表|源|候选|候選|端子|字段|连接点|連接點|由系统|由系統|直接|即可|就行|请|請|帮我|幫我|给我|給我|的|中|内|內|行|项|項|条|條|表|与|與|和|或|按)/gu," ")
    .replace(/[\s\p{P}\p{S}\d]/gu,"");
  return rest.length===0;
}

type DirectInput=Pick<AgentModelToolLoopRuntimeInput,"draft"|"userInput"|"request"|"toolCalls"|"bindingByToolName"|"descriptorByToolName">;
export function cadDirectSourceRequestEligible(input:DirectInput):boolean {
  const binding=input.bindingByToolName.get("agent.cad"),config=row(binding?.config);
  if(input.draft.outputContract||!binding||(binding.mode!==undefined&&binding.mode!=="native")||config.argumentSelection!=="model"
    ||Object.keys(row(config.modelInputSchema)).length||config.deliveryScope!==undefined
    ||input.descriptorByToolName.get("agent.cad")?.permission!=="read"
    ||input.toolCalls.some(call=>call.name!=="agent.cad"||call.permission!=="read"||call.ok!==true)
    ||!cadLiteralSourceListOnly(input.userInput,input.toolCalls))return false;
  return true;
}
export function cadDirectSourceDelivery(input:DirectInput):CadDeliveryCheck|undefined {
  if(!cadDirectSourceRequestEligible(input)||!input.toolCalls.length)return undefined;
  const unavailable=cadSourceUnavailableDelivery(input.userInput,input.toolCalls);
  if(unavailable)return unavailable;
  const results=input.toolCalls.map(call=>row(call.resultPreview));
  if(results.some(result=>result.operation!=="boq_candidates"||result.deliveryScope!=="all_rows"
    ||!["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1","cad-electrical-terminal-fields-review-v1"].includes(String(result.schema)))
    ||!results.some(result=>verifiedCadCompleteSourceStatus(result)==="ready"))return undefined;
  const delivery=checkCadFinalDelivery(input.userInput,"",input.toolCalls,true,input.request.conversationHistory);
  return delivery.applied&&delivery.ok&&delivery.state==="complete"&&delivery.answer?delivery:undefined;
}
