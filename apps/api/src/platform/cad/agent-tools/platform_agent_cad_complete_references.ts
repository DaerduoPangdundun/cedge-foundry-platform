import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import type {CadDeliveryCheck} from "./platform_agent_cad_delivery_contract.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import {isCadDrawingNumber,matchesCadDrawingNumber} from "../../../presets/core/platform_core_runtime_cad_drawing_number.js";
import {isDeepStrictEqual} from "node:util";
const schemas=new Set(["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"]);
const sha=(value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);

/** Follow only witnessed literal BOM references. Each target retains its own
 * complete table, source identity and quantity boundary. No cross-table sums. */
export function cadReferencedCompleteDelivery(input:string,calls:AgentToolCallPreview[],render:(calls:AgentToolCallPreview[])=>CadDeliveryCheck):CadDeliveryCheck|undefined{
  const selected=calls.filter(call=>row(call.resultPreview).operation==="boq_candidates");
  const isParent=(value:Record<string,unknown>)=>schemas.has(String(value.schema))&&Array.isArray(value.lines)&&value.lines.length===0
    &&row(value.page).totalRows===0&&Array.isArray(value.blocked)&&value.blocked.length===0&&row(value.blockedPage).totalRows===0
    &&(value.schema==="cad-text-source-parts-list-draft-v1"?value.recognizedTableCount===0:value.selectedSourceRowCount===0)
    &&Array.isArray(value.sourceDocumentReferences)&&value.sourceDocumentReferences.length>0;
  if(!selected.some(call=>isParent(row(call.resultPreview))))return;
  const fail=(error:string):CadDeliveryCheck=>({applied:true,ok:false,state:"incomplete",scope:"referenced_source_bom_tables",errors:[error],
    sourceCandidateLineCount:null,matchedCandidateLineCount:null,answer:/[\p{Script=Han}]/u.test(input)
      ?"引用 BOM 的完整交付尚未核对完成。目标缺失、歧义、来源不一致或缺页必须先解决；数量保持未确认。"
      :"Referenced BOM delivery is incomplete. Resolve missing, ambiguous, inconsistent or partial target evidence; quantities remain unconfirmed."});
  try{
    const groups=new Map<string,{calls:AgentToolCallPreview[];value:Record<string,unknown>;parent:boolean}>();
    for(const call of selected){
      const value=row(call.resultPreview),page=row(value.page);
      if(call.ok!==true||value.ok!==true||!schemas.has(String(value.schema))||value.sourceTableReadComplete!==true
        ||!call.resultRef?.resultId||!sha(call.resultRef.sha256)||!sha(value.sourceSha256)||typeof page.snapshotId!=="string"||!page.snapshotId||page.sourceSha256!==value.sourceSha256)
        throw Error("Referenced BOM source identity or seal is missing");
      const same=[...groups].find(([,candidate])=>candidate.value.projectId===value.projectId&&candidate.value.sourceSha256===value.sourceSha256
        &&row(candidate.value.page).snapshotId===page.snapshotId&&isDeepStrictEqual(candidate.value.drawing,value.drawing));
      const key=same?.[0]??String(groups.size);
      const group=groups.get(key)??{calls:[],value,parent:isParent(value)};
      if(group.parent!==isParent(value)||group.parent&&!isDeepStrictEqual(group.value.sourceDocumentReferences,value.sourceDocumentReferences))
        throw Error("Conflicting source BOM reference pages");
      group.calls.push(call);groups.set(key,group);
    }
    const edges=new Map<string,string[]>(),incoming=new Set<string>();
    for(const [key,group]of groups){
      if(!group.parent)continue;
      const refs=group.value.sourceDocumentReferences as unknown[],targets=new Set<string>();
      for(const item of refs){
        const ref=row(item);if(ref.referenceType!=="bill_of_materials")continue;
        if(ref.quantityTransferAllowed!==false||typeof ref.referenceId!=="string"||!ref.referenceId||typeof ref.sourceHandle!=="string"||!ref.sourceHandle
          ||!Array.isArray(ref.targetDrawingNumbers)||!ref.targetDrawingNumbers.length||!ref.targetDrawingNumbers.every(isCadDrawingNumber))
          throw Error("Unqualified literal BOM reference");
        for(const target of ref.targetDrawingNumbers)targets.add(target.toUpperCase());
      }
      if(!targets.size)throw Error("No literal BOM target was established");
      const children:string[]=[];
      for(const target of targets){
        const matches=[...groups].filter(([,candidate])=>matchesCadDrawingNumber(row(candidate.value.drawing).name,target));
        if(matches.length!==1)throw Error(`BOM target missing or ambiguous: ${target}`);
        const [childKey,child]=matches[0]!,parentDrawing=row(group.value.drawing),childDrawing=row(child.value.drawing);
        if(group.value.projectId!==child.value.projectId||parentDrawing.sourceScope!==childDrawing.sourceScope
          ||parentDrawing.sourceResourceId!==childDrawing.sourceResourceId)throw Error("BOM reference target changed its governed source binding");
        children.push(childKey);incoming.add(childKey);
      }
      edges.set(key,[...new Set(children)]);
    }
    const roots=[...groups].filter(([key,group])=>group.parent&&!incoming.has(key));
    if(!roots.length)throw Error("BOM reference cycle has no source root");
    if(roots.length>1){
      const named=[...input.matchAll(/(?<![A-Z\d])[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?(?![A-Z\d])/giu)].map(match=>match[0]);
      if(roots.some(([,group])=>!named.some(target=>matchesCadDrawingNumber(row(group.value.drawing).name,target))))
        throw Error("Multiple independent source roots were not explicitly requested");
    }
    const visited=new Set<string>(),active=new Set<string>(),leaves:string[]=[];
    const visit=(key:string)=>{
      if(active.has(key))throw Error("Cyclic BOM reference");if(visited.has(key))return;
      active.add(key);const children=edges.get(key);
      if(children)for(const child of children)visit(child);else leaves.push(key);
      active.delete(key);visited.add(key);
    };
    for(const [key]of roots)visit(key);
    if(visited.size!==groups.size)throw Error("Unrelated BOM evidence cannot be merged into the referenced source scope");
    const parts:CadDeliveryCheck[]=[],answers:string[]=[];
    for(const key of leaves){
      const group=groups.get(key)!,part=render(group.calls);if(!part.ok||part.deliveredRowCount===undefined)
        throw Error("A referenced BOM target is not complete: "+part.errors.join("; "));
      const label=String(row(group.value.drawing).name).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
        .replace(/([\\`*_~\[\]#])/gu,"\\$1").replace(/[\r\n]/gu," ");
      parts.push(part);answers.push(`### ${label}\n\n${part.answer}`);
    }
    const answer=(/[\p{Script=Han}]/u.test(input)?"已按明确引用分别核对以下源 BOM 表。相同源表保留一次；安装数量与选型不在各图之间累加。":"Referenced source BOM tables are delivered separately. Repeated references retain one source table; installed quantities and selections are not summed.")+"\n\n"+answers.join("\n\n");
    if(answer.length>256_000)throw Error("Referenced BOM output exceeds the bounded response size; a governed artifact is required");
    const total=parts.reduce((sum,part)=>sum+part.deliveredRowCount!,0);
    return {applied:true,ok:true,state:"complete",scope:"referenced_source_bom_tables",errors:[],expectedRowCount:total,deliveredRowCount:total,answer};
  }catch(error){return fail(error instanceof Error?error.message:String(error));}
}
