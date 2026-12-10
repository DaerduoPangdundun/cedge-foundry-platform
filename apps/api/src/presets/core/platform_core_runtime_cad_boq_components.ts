import {createHash} from "node:crypto";
import {readCadBoqSourceRows,type CadBoqPage} from "./platform_core_runtime_cad_boq.js";
import {cadRadialSupportRelationships} from "./platform_core_runtime_cad_radial_relationships.js";

export async function readCadBoqComponentCandidates(fetch:(offset:number,snapshot?:string)=>Promise<CadBoqPage>,label?:string){
 const source=await readCadBoqSourceRows(fetch);
 return aggregateCadBoqComponents(source.rows,source.snapshotId,label,source.sourceSha256);
}

export function aggregateCadBoqComponents(source:Array<Record<string,unknown>>,snapshotId:string,label?:string,expectedSourceSha256?:string){
 if(expectedSourceSha256!==undefined&&!/^[a-f0-9]{64}$/.test(expectedSourceSha256))throw new Error("Invalid component source SHA256");
 if(label!==undefined && (!label.trim()||label.length>160))throw new Error("Invalid proposed component label");
 const rows=source.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value==null?"":String(value)])));
 const byId=new Map<string,typeof rows[number]>(),occurrences=new Set<string>();let sourceSha256:string|null=expectedSourceSha256??null;
 for(const row of rows){
  if(!row.candidateId||!row.handle||!row.containerName||byId.has(row.candidateId))throw new Error("Duplicate or missing component identity");
  byId.set(row.candidateId,row);
  const e=JSON.parse(row.evidenceJson??"");const sha=e.sourceDrawingSha256;
  if(typeof sha!=="string"||!/^[a-f0-9]{64}$/.test(sha)||(sourceSha256&&sha!==sourceSha256))throw new Error("Mixed component source evidence");
  if(e.arcHandle!==row.handle||e.container!==row.containerName)throw new Error("Mismatched component source identity");
  const path=e.insertPathRootToLeaf??[];
  if(!Array.isArray(path)||path.some((step:any)=>!step||typeof step.insertHandle!=="string"||!step.insertHandle||typeof step.definitionName!=="string"||!step.definitionName||!Number.isSafeInteger(step.row)||step.row<0||!Number.isSafeInteger(step.column)||step.column<0))throw new Error("Invalid component instance path");
  const occurrence=JSON.stringify([row.containerName,path.map((step:any)=>[step.insertHandle,step.definitionName,step.row,step.column]),row.handle]);
  if(occurrences.has(occurrence))throw new Error("Duplicate component source occurrence");occurrences.add(occurrence);
  if(row.componentClassification!=="unresolved"||row.installedQuantity!=='')throw new Error("Unexpected component classification authority");
  sourceSha256=sha;
 }
 const relationships=cadRadialSupportRelationships(rows);
 if(relationships.status!=="returned_evidence_evaluated")throw new Error("Incomplete component relationship evidence");
 const memberships=new Map<string,number>();
 for(const group of relationships.groups)for(const id of [group.anchorCandidateId,...group.memberCandidateIds])memberships.set(id,(memberships.get(id)??0)+1);
 const blocked:Array<{sourceCandidateIds:string[];sourceHandles:string[];reason:string;candidateQuantity:null;approvedQuantity:null;
  relationshipKind?:string;primaryCandidateIds?:string[];nativeRelationIds?:string[]}>=[];
 const lines=[];
 for(const group of relationships.groups){
  const members=[group.anchorCandidateId,...group.memberCandidateIds].map(id=>{const row=byId.get(id);if(!row)throw new Error("Unknown component member");return row;});
  const handles=members.map(row=>row.handle!);
  const sourceCandidateIds=members.map(row=>row.candidateId!);
  if(members.some(row=>row.containerName!==members[0]!.containerName))throw new Error("Cross-container component association");
  if(sourceCandidateIds.some(id=>(memberships.get(id)??0)>1)){
   blocked.push({sourceCandidateIds,sourceHandles:handles,reason:"overlapping_or_ambiguous_membership",candidateQuantity:null,approvedQuantity:null,
    ...(group.relationshipKind?{relationshipKind:group.relationshipKind,primaryCandidateIds:group.primaryCandidateIds,nativeRelationIds:group.nativeRelationIds}:{})});continue;
  }
  lines.push({lineId:"boq-component:"+createHash("sha256").update(snapshotId+":"+sourceCandidateIds.join(":" )).digest("hex").slice(0,24),
   specification:label?.trim()??(group.relationshipKind?"Unclassified opposing-radial component candidate":"Unclassified shared-support component candidate"),sourceLayer:members[0]!.layer,
   classificationAuthority:label?"caller_proposed_label_not_verified":"unclassified",unit:"depicted_component_candidate",
   candidateQuantity:1,approvedQuantity:null,approvedQuantityDisplay:"未确认",quantityStatus:"candidate_review_required",
   anchorHandle:group.anchorHandle,sourceHandles:handles,sourceCandidateIds,sourceEntityCount:members.length,
   relationshipKind:group.relationshipKind??"shared_radial_support_v1",
   primaryCandidateIds:group.primaryCandidateIds??[group.anchorCandidateId],
   primaryHandles:(group.primaryCandidateIds??[group.anchorCandidateId]).map(id=>byId.get(id)!.handle!),
   primaryArcCount:group.primaryCandidateIds?.length??1,nativeRelationIds:group.nativeRelationIds??[],
   containerName:members[0]!.containerName,installationScopeConfirmed:false,material:null,actualWidthM:null});
 }
 for(const row of rows)if(!memberships.has(row.candidateId!))blocked.push({sourceCandidateIds:[row.candidateId!],sourceHandles:[row.handle!],reason:"no_shared_support_group",candidateQuantity:null,approvedQuantity:null});
 const assignedIds=new Set(lines.flatMap(line=>line.sourceCandidateIds));
 return {schema:"cad-boq-component-candidates-v1",snapshotId,sourceSha256,sourceTable:"radial_geometry_candidates",sourceRowsRead:rows.length,sourceTableReadComplete:true,
  lines,blocked,assignedSourceCandidateCount:assignedIds.size,unassignedSourceCandidateCount:rows.length-assignedIds.size,
  candidateGroupSubtotal:lines.length,candidateAllocationComplete:blocked.length===0&&rows.length>0,
  opposingEndpointCandidateGroups:lines.filter(line=>line.relationshipKind==="opposing_radial_endpoints_v1").length,
  ambiguousOpposingCandidates:relationships.ambiguousOpposingCandidates,
  approvedQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,
  coverage:"Complete radial candidate table only, not all drawing components. Shared-support and opposing-endpoint groups remain semantic candidates.",
  instruction:"Candidate labels are caller proposals, not verified classifications. Each non-overlapping group contributes one depicted candidate; supporting detail arcs are not counted separately. Opposing-endpoint groups explicitly retain two primary arcs and do not establish a double-leaf door or any component type. Blocked or empty results do not mean zero installation quantity. Query radial_geometry_candidates by evidenceId using sourceCandidateIds for source details."};
}
