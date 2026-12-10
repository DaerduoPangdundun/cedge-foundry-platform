import {createHash} from "node:crypto";

type OpposingRelation = {
 candidateId:string;sourceArcHandle:string;relationId:string;
 relationKind:"opposing_radial_endpoints_v1";coordinateSpace:"drawing_world";
 ownEndpointIndex:number;otherEndpointIndex:number;
 centerDistanceRaw:number;radiusSumRaw:number;endpointResidualRaw:number;
 coplanarityResidualRaw:number;centerSpanResidualRaw:number;
 ownMaximumRadialCoverage:number;otherMaximumRadialCoverage:number;
};
type Candidate = {
 handle:string;neighbors:string[];support:Set<string>;scope:string;
 opposing:OpposingRelation[];opposingScope?:string;sourceSha256?:string;
};
type RelationshipGroup = {
 anchorCandidateId:string;memberCandidateIds:string[];anchorHandle:string;memberHandles:string[];
 relationshipKind?:"opposing_radial_endpoints_v1";primaryCandidateIds?:string[];nativeRelationIds?:string[];
};
function supportScope(row:Record<string,string>,e:Record<string,unknown>):string {
 const path=e.insertPathRootToLeaf??[];
 if(!Array.isArray(path))throw Error();
 const identity=path.map(step=>{
  if(!step||typeof step!=="object")throw Error();
  return [step.insertHandle??null,step.definitionName??null,step.row??null,step.column??null];
 });
 return JSON.stringify([e.sourceDrawingSha256??"",row.containerName??"",e.layout??e.container??row.containerName??"",
  e.rootInsertHandle??identity[0]?.[0]??null,identity]);
}
function opposingScope(row:Record<string,string>,e:Record<string,unknown>):string {
 const sha=e.sourceDrawingSha256;
 if(typeof sha!=="string"||!/^[a-f0-9]{64}$/.test(sha)||!row.containerName
   ||e.arcHandle!==row.handle||e.container!==row.containerName)throw Error();
 const path=e.insertPathRootToLeaf??[];
 if(!Array.isArray(path))throw Error();
 const identity=path.map(step=>{
  if(!step||typeof step!=="object"||typeof step.insertHandle!=="string"||!step.insertHandle
    ||typeof step.definitionName!=="string"||!step.definitionName
    ||!Number.isSafeInteger(step.row)||step.row<0||!Number.isSafeInteger(step.column)||step.column<0)throw Error();
  return [step.insertHandle,step.definitionName,step.row,step.column];
 });
 const root=identity[0]?.[0]??null;
 if(e.rootInsertHandle!==undefined&&e.rootInsertHandle!==root)throw Error();
 const layout=e.layout??e.container;
 if(typeof layout!=="string"||!layout)throw Error();
 return JSON.stringify([sha,row.containerName,layout,root,identity]);
}
function opposingRelations(value:unknown):OpposingRelation[] {
 if(value===undefined)return [];
 if(!Array.isArray(value))throw Error();
 const seen=new Set<string>();
 for(const relation of value){
  if(!relation||typeof relation!=="object"||typeof relation.candidateId!=="string"||!relation.candidateId
    ||typeof relation.sourceArcHandle!=="string"||!relation.sourceArcHandle
    ||typeof relation.relationId!=="string"||!/^cad-radial-pair:[a-f0-9]{32}$/.test(relation.relationId)
    ||relation.relationKind!=="opposing_radial_endpoints_v1"||relation.coordinateSpace!=="drawing_world"
    ||![0,1].includes(relation.ownEndpointIndex)||![0,1].includes(relation.otherEndpointIndex)
    ||seen.has(relation.candidateId))throw Error();
  for(const field of ["centerDistanceRaw","radiusSumRaw","endpointResidualRaw","coplanarityResidualRaw",
    "centerSpanResidualRaw","ownMaximumRadialCoverage","otherMaximumRadialCoverage"]){
   if(typeof relation[field]!=="number"||!Number.isFinite(relation[field])||relation[field]<0)throw Error();
  }
  if(relation.centerDistanceRaw===0||relation.radiusSumRaw===0
    ||relation.ownMaximumRadialCoverage>1||relation.otherMaximumRadialCoverage>1)throw Error();
  seen.add(relation.candidateId);
 }
 return value as OpposingRelation[];
}
// Relates native evidence by exact source identifiers; performs no geometry calculation.
export function cadRadialSupportRelationships(rows:Array<Record<string,string>>) {
 const parsed=new Map<string,Candidate>();let unavailableRows=0;
 for(const row of rows){
  try{
   const e=JSON.parse(row.evidenceJson??"");
   if(!row.candidateId||!row.handle||parsed.has(row.candidateId)||!Array.isArray(e.rays)||!Array.isArray(e.largerNearbyCandidateIds))throw Error();
   const support=new Set<string>();
   for(const ray of e.rays){
    if(!Array.isArray(ray.intervals))throw Error();
    for(const interval of ray.intervals){
     if(typeof interval.handle!=="string"||!interval.handle)throw Error();
     const segmentIndex=interval.segmentIndex;
     if(segmentIndex!==undefined&&(!Number.isSafeInteger(segmentIndex)||segmentIndex<0))throw Error();
     // A polyline handle identifies all of its segments. LINE evidence has no segment index.
     support.add(JSON.stringify([interval.handle,segmentIndex??null]));
    }
   }
   if(!e.largerNearbyCandidateIds.every((id:unknown)=>typeof id==="string"))throw Error();
   const opposing=opposingRelations(e.opposingEndpointRelations);
   parsed.set(row.candidateId,{handle:row.handle,neighbors:e.largerNearbyCandidateIds,support,
    scope:supportScope(row,e),opposing,
    ...(opposing.length?{opposingScope:opposingScope(row,e),sourceSha256:e.sourceDrawingSha256}:{})});
  }catch{unavailableRows++;}
 }
 const groups=new Map<string,Set<string>>();
 let sharedSupportPairs=0,missingReferencedCandidates=0,ambiguousMembers=0,withoutSharedSupport=0;
 for(const [candidateId,entry] of parsed){
  if(!entry.neighbors.length)continue;
  const supported:string[]=[];
  for(const id of new Set(entry.neighbors)){
   const parent=parsed.get(id);if(!parent){missingReferencedCandidates++;continue;}
   if(entry.scope===parent.scope&&[...entry.support].some(handle=>parent.support.has(handle)))supported.push(id);
  }
  if(supported.length>1)ambiguousMembers++;
  if(!supported.length)withoutSharedSupport++;
  for(const id of supported){sharedSupportPairs++;const members=groups.get(id)??new Set<string>();members.add(candidateId);groups.set(id,members);}
 }
 let invalidOpposingRelationships=0,ambiguousOpposingCandidates=0;
 const opposingPairs=new Map<string,{ids:string[];relationId:string}>();
 for(const [id,entry] of parsed){
  if(entry.opposing.length>1)ambiguousOpposingCandidates++;
  for(const relation of entry.opposing){
   const peer=parsed.get(relation.candidateId);
   if(!peer){missingReferencedCandidates++;continue;}
   const reciprocal=peer.opposing.find(other=>other.candidateId===id);
   const ids=[id,relation.candidateId].sort();
   const expectedId="cad-radial-pair:"+createHash("sha256").update(
    entry.sourceSha256+":"+ids.join(":")+":opposing-radial-endpoints-v1").digest("hex").slice(0,32);
   if(id===relation.candidateId||!entry.opposingScope||entry.opposingScope!==peer.opposingScope
     ||relation.sourceArcHandle!==peer.handle||!reciprocal||reciprocal.sourceArcHandle!==entry.handle
     ||relation.relationId!==expectedId||reciprocal.relationId!==expectedId
     ||relation.ownEndpointIndex!==reciprocal.otherEndpointIndex||relation.otherEndpointIndex!==reciprocal.ownEndpointIndex
     ||relation.ownMaximumRadialCoverage!==reciprocal.otherMaximumRadialCoverage
     ||relation.otherMaximumRadialCoverage!==reciprocal.ownMaximumRadialCoverage
     ||["centerDistanceRaw","radiusSumRaw","endpointResidualRaw","coplanarityResidualRaw","centerSpanResidualRaw"].some(
       field=>relation[field as keyof OpposingRelation]!==reciprocal[field as keyof OpposingRelation])){
    invalidOpposingRelationships++;continue;
   }
   opposingPairs.set(expectedId,{ids,relationId:expectedId});
  }
 }
 const pairedAnchors=new Set([...opposingPairs.values()].flatMap(pair=>pair.ids));
 const published:RelationshipGroup[]=[...groups].filter(([id])=>!pairedAnchors.has(id)).map(([id,members])=>({
  anchorCandidateId:id,memberCandidateIds:[...members].sort(),anchorHandle:parsed.get(id)!.handle,
  memberHandles:[...members].sort().map(member=>parsed.get(member)!.handle)}));
 for(const pair of opposingPairs.values()){
  const [anchor,...other]=pair.ids;const members=new Set(other);
  for(const id of pair.ids)for(const member of groups.get(id)??[])if(member!==anchor)members.add(member);
  const memberCandidateIds=[...members].sort();
  published.push({anchorCandidateId:anchor!,memberCandidateIds,anchorHandle:parsed.get(anchor!)!.handle,
   memberHandles:memberCandidateIds.map(member=>parsed.get(member)!.handle),
   relationshipKind:"opposing_radial_endpoints_v1",primaryCandidateIds:pair.ids,nativeRelationIds:[pair.relationId]});
 }
 return {status:unavailableRows||missingReferencedCandidates||invalidOpposingRelationships?"incomplete_returned_evidence":"returned_evidence_evaluated",
  sourceRows:rows.length,unavailableRows,missingReferencedCandidates,sharedSupportPairs,ambiguousMembers,withoutSharedSupport,
  opposingEndpointPairs:opposingPairs.size,invalidOpposingRelationships,ambiguousOpposingCandidates,
  groups:published.sort((a,b)=>a.anchorHandle.localeCompare(b.anchorHandle)||a.anchorCandidateId.localeCompare(b.anchorCandidateId)
   ||a.memberCandidateIds.join(":").localeCompare(b.memberCandidateIds.join(":"))),
  instruction:"Shared-support groups use exact native supporting entity handles and segment indices plus a native larger-neighbor relation. Opposing-radial groups use reciprocal native endpoint evidence within the same source, root, path, container and layout; primaryCandidateIds identifies both principal arcs. Their supporting detail arcs are included once. No geometry is recomputed or component type inferred here. Multiple opposing partners and overlapping memberships remain ambiguous, not installed quantities. Counts and missing references apply only to this returned page."};
}
