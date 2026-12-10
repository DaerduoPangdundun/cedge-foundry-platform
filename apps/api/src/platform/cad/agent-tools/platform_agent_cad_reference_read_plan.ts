import {verifiedCadCompleteSourceStatus} from "../../../core/runtime/cad/cad_complete_source.js";
import {isCadDrawingNumber,matchesCadDrawingNumber} from "../../../presets/core/platform_core_runtime_cad_drawing_number.js";
import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";

type Row=Record<string,unknown>;
export type CadReferenceReadPlan={kind:"read";parentResultId:string;parentSourceSha256:string;target:string;arguments:Row}
  |{kind:"done"}|{kind:"stop";reason:string};
const schemas=new Set(["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"]);
const sealed=(call:AgentToolCallPreview)=>call.name==="agent.cad"&&call.permission==="read"&&call.ok===true
  &&!!call.resultRef?.resultId&&!!call.resultRef.path&&typeof call.resultRef.bytes==="number"&&call.resultRef.bytes>0&&/^[a-f0-9]{64}$/u.test(call.resultRef.sha256);
function referenceParent(value:Row):boolean {
  return schemas.has(String(value.schema))&&verifiedCadCompleteSourceStatus(value)==="source_not_qualified"
    &&Array.isArray(value.lines)&&!value.lines.length&&Array.isArray(value.blocked)&&!value.blocked.length
    &&(value.schema==="cad-text-source-parts-list-draft-v1"?value.recognizedTableCount===0:value.selectedSourceRowCount===0)
    &&Array.isArray(value.sourceDocumentReferences)&&value.sourceDocumentReferences.length>0;
}

/** Plans a literal read only. Project/resource access and exact-name discovery are
 * still revalidated by the normal governed tool execution for every target. */
export function cadReferenceReadPlan(calls:AgentToolCallPreview[],projectId:string,input=""):CadReferenceReadPlan|undefined {
  const first=calls[0],root=row(first?.resultPreview),scope=row(root.drawing);
  if(!first||!sealed(first)||!referenceParent(root)||root.projectId!==projectId||scope.sourceScope!=="project_file"
    ||typeof scope.sourceResourceId!=="string"||!scope.sourceResourceId)return;
  const stop=(reason:string):CadReferenceReadPlan=>({kind:"stop",reason});
  const nodes=calls.map(call=>({call,value:row(call.resultPreview)}));
  for(const {call,value}of nodes){
    const drawing=row(value.drawing),status=verifiedCadCompleteSourceStatus(value);
    if(!sealed(call)||!schemas.has(String(value.schema))||value.projectId!==projectId||drawing.sourceScope!==scope.sourceScope
      ||drawing.sourceResourceId!==scope.sourceResourceId)return stop("Referenced source binding or seal changed");
    if(status!=="ready"&&status!=="source_not_qualified")return stop("Referenced source proof is incomplete or unresolved");
  }
  const visited=new Set<number>(),active=new Set<number>(),pending:Array<{parent:number;target:string}>=[],targetsByNode=new Map<number,string[]>(),incoming=new Set<number>();
  try{
    for(const [index,{value}]of nodes.entries()){
      if(!referenceParent(value))continue;
      const targets=new Set<string>();
      for(const item of value.sourceDocumentReferences as unknown[]){
        const ref=row(item);if(ref.referenceType!=="bill_of_materials")continue;
        if(ref.quantityTransferAllowed!==false||typeof ref.referenceId!=="string"||!ref.referenceId||typeof ref.sourceHandle!=="string"||!ref.sourceHandle
          ||!Array.isArray(ref.targetDrawingNumbers)||!ref.targetDrawingNumbers.length||!ref.targetDrawingNumbers.every(isCadDrawingNumber))throw Error("Unqualified literal BOM reference");
        for(const target of ref.targetDrawingNumbers)targets.add(target.toUpperCase());
      }
      if(!targets.size)throw Error("No witnessed literal BOM target");
      targetsByNode.set(index,[...targets]);
      for(const target of targets){
        const matches=nodes.flatMap(({value},i)=>matchesCadDrawingNumber(row(value.drawing).name,target)?[i]:[]);
        if(matches.length>1)throw Error("Ambiguous already-read BOM target: "+target);
        if(matches.length)incoming.add(matches[0]!);
      }
    }
    const named=[...input.matchAll(/(?<![A-Z\d])[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?(?![A-Z\d])/giu)].map(match=>match[0].toUpperCase());
    const allTargets=[...targetsByNode.values()].flat();
    // A named second source not yet read remains the model's pending work. Do
    // not prematurely finish the first root and silently omit another request.
    if(named.some(target=>!nodes.some(({value})=>matchesCadDrawingNumber(row(value.drawing).name,target))&&!allTargets.includes(target)))return;
    const roots=[...targetsByNode.keys()].filter(index=>!incoming.has(index));
    if(!roots.length)throw Error("Cyclic BOM reference has no source root");
    if(roots.length>1&&roots.some(index=>!named.some(target=>matchesCadDrawingNumber(row(nodes[index]!.value.drawing).name,target))))
      throw Error("Multiple independent roots were not explicitly requested");
    const visit=(index:number)=>{
      if(active.has(index))throw Error("Cyclic BOM reference");if(visited.has(index))return;
      active.add(index);const value=nodes[index]!.value;
      const targets=targetsByNode.get(index);
      if(targets){
        for(const target of targets){
          const matches=nodes.flatMap(({value},i)=>matchesCadDrawingNumber(row(value.drawing).name,target)?[i]:[]);
          if(matches.length>1)throw Error("Ambiguous already-read BOM target: "+target);
          if(matches.length)visit(matches[0]!);else pending.push({parent:index,target});
        }
      }else if(verifiedCadCompleteSourceStatus(value)!=="ready")throw Error("A referenced target did not yield a qualified source table");
      active.delete(index);visited.add(index);
    };
    for(const index of roots)visit(index);if(visited.size!==nodes.length)throw Error("Unrelated source evidence cannot authorize additional reads");
  }catch(error){return stop(error instanceof Error?error.message:String(error));}
  if(!pending.length)return {kind:"done"};
  const next=pending[0]!,parent=nodes[next.parent]!;
  return {kind:"read",parentResultId:parent.call.resultRef!.resultId,parentSourceSha256:String(parent.value.sourceSha256),target:next.target,
    arguments:{sourceScope:"project_file",sourceResourceId:scope.sourceResourceId,drawingQuery:next.target,
      operation:"boq_candidates",candidateSource:"electrical_parts_list",deliveryScope:"all_rows",offset:0,blockedOffset:0}};
}
