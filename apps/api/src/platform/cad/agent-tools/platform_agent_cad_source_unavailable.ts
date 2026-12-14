import {verifiedCadCompleteSourceStatus} from "../../../core/runtime/cad/cad_complete_source.js";
import type {CadDeliveryCheck} from "./platform_agent_cad_delivery_contract.js";
import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";

/** A verified reader limitation is an incomplete outcome, never an empty BOM.
 * References and unresolved entries still require the ordinary recovery path. */
export function cadSourceUnavailableDelivery(input:string,calls:AgentToolCallPreview[]):CadDeliveryCheck|undefined {
  if(calls.length!==1)return;
  const call=calls[0]!,result=row(call.resultPreview),ref=call.resultRef;
  if(call.name!=="agent.cad"||call.permission!=="read"||call.ok!==true
    ||!ref?.resultId||!ref.path||typeof ref.bytes!=="number"||ref.bytes<=0||!/^[a-f0-9]{64}$/u.test(ref.sha256)
    ||verifiedCadCompleteSourceStatus(result)!=="source_not_qualified"
    ||(result.lines as unknown[]).length||(result.blocked as unknown[]).length
    ||(result.sourceDocumentReferences!==undefined&&(!Array.isArray(result.sourceDocumentReferences)||result.sourceDocumentReferences.length)))return;
  const terminal=result.schema==="cad-electrical-terminal-fields-review-v1",chinese=/[\p{Script=Han}]/u.test(input);
  return {applied:true,ok:false,state:"incomplete",sourceAvailability:"source_not_qualified",
    sourceCandidateLineCount:null,matchedCandidateLineCount:null,errors:[terminal?"No qualified source terminal-field profile was read":"No qualified source BOM table was read"],
    answer:chinese?terminal
      ?"源数据已完整读取，但当前解析规则未取得可核验的端子源字段，无法交付所请求的完整表格。端子或设备数量仍未知，不能记为 0。需要补充带端子标识的源图或相关表格。"
      :"源数据已完整读取，但当前解析规则未取得可核验的 BOM 源表，无法交付所请求的完整清单。这不代表图纸没有元件，也不代表数量为 0。若要继续生成采购清单，需要补充料号、数量或选型与设备关系证据。"
      :terminal
      ?"The source data was read completely, but the current reader did not obtain a qualified source terminal-field table. The requested complete table is unavailable. Terminal and device quantities remain unknown, not zero. Supply a source drawing or table with terminal identifiers."
      :"The source data was read completely, but the current reader did not obtain a qualified source BOM table. The requested complete list is unavailable. This does not establish that the drawing contains no components or that quantity is zero. Procurement needs source part numbers, quantities, or selection and device-relationship evidence."};
}
