import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import {isCadDrawingNumber,matchesCadDrawingNumber} from "../../../presets/core/platform_core_runtime_cad_drawing_number.js";

const sourceSchemas=new Set(["cad-text-source-parts-list-draft-v1","eplan-source-parts-list-draft-v1"]);
const sha=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);

export function requiresCadReferenceFollowup(input:string):boolean {
  if(!/\bBOM\b|bill\s+of\s+materials|parts\s+list|物料表|材料表/iu.test(input))return false;
  const scoped=input.replace(/(?:不要|无需|無需|不必|不用|别|別|do\s+not|don't)\s*(?:沿|跟随|跟隨|追踪|追蹤|读取|讀取|follow|read)[^。；;!?！？\n]*/giu,"");
  return /(?:沿|跟随|跟隨|追踪|追蹤)[^。！？\n]{0,80}(?:引用|目标|目標)[^。！？\n]{0,80}(?:读取|讀取|取|列出|提取)/u.test(scoped)
    ||/(?:读取|讀取|提取|列出)[^。！？\n]{0,30}(?:引用的|所引用|目标|目標)[^。！？\n]{0,30}(?:BOM|物料表|材料表)/iu.test(scoped)
    ||/\bfollow\b[^.;!?\n]{0,100}(?:\bBOM\b|reference|cited)|\b(?:read|extract|return)\b[^.;!?\n]{0,80}\b(?:referenced|cited)\b[^.;!?\n]{0,30}(?:\bBOM\b|parts\s+list)/iu.test(scoped);
}

/** Completion requires a real sealed read of each explicit target. An unread
 * source reference establishes neither missing availability nor target rows. */
export function checkCadReferenceDelivery(input:string,calls:AgentToolCallPreview[],cadToolAvailable=false){
  if(!requiresCadReferenceFollowup(input))return undefined;
  const cad=calls.filter(call=>call.name==="agent.cad");
  if(!cad.length&&!cadToolAvailable)return undefined;
  const pending:string[]=[];
  for(const call of cad){
    const result=row(call.resultPreview),page=row(result.page);
    if(call.ok!==true||!sourceSchemas.has(String(result.schema))||!Array.isArray(result.sourceDocumentReferences)
      ||!Array.isArray(result.lines)||result.lines.length||page.totalRows!==0)continue;
    for(const value of result.sourceDocumentReferences){
      const reference=row(value);
      if(reference.referenceType!=="bill_of_materials"||!Array.isArray(reference.targetDrawingNumbers))continue;
      for(const target of reference.targetDrawingNumbers.filter(isCadDrawingNumber)){
        const targetRead=cad.some(candidate=>{
          const source=row(candidate.resultPreview);
          return candidate.ok===true&&candidate.resultRef?.resultId&&sha(candidate.resultRef.sha256)
            &&source.ok!==false&&sourceSchemas.has(String(source.schema))&&source.operation==="boq_candidates"
            &&sha(source.sourceSha256)&&sha(result.sourceSha256)&&source.sourceSha256!==result.sourceSha256
            &&matchesCadDrawingNumber(row(source.drawing).name,target);
        });
        if(!call.resultRef?.resultId||!sha(call.resultRef.sha256)||!targetRead)pending.push(target);
      }
    }
  }
  if(cad.length&&!pending.length)return undefined;
  const targets=[...new Set(pending)].join(", ");
  return {applied:true as const,ok:false as const,state:"incomplete" as const,sourceCandidateLineCount:null,matchedCandidateLineCount:null,
    errors:[cad.length?`Referenced BOM drawing(s) have not been read: ${targets}`:"No current CAD evidence established the requested BOM reference"],
    answer:/[\p{Script=Han}]/u.test(input)
      ?cad.length?`原图引用了 BOM 图纸 ${targets}，但本次尚未读取目标图，未完成所要求的物料表读取。不能据此判断目标不存在。`
        :"本次尚未读取源图，未确认其 BOM 引用，也未完成所要求的跨图物料表读取。"
      :cad.length?`The source names BOM drawing(s) ${targets}, but the target has not been read. The requested cross-drawing BOM read is incomplete; availability is not established.`
        :"The source drawing and its BOM references have not been read. The requested cross-drawing BOM read is incomplete."};
}
