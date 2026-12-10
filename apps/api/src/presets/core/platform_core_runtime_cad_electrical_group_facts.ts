import {isDeepStrictEqual} from "node:util";
import {cadElectricalComponentFacts} from "./platform_core_runtime_cad_electrical_component_facts.js";
type Row=Record<string,unknown>;
const object=(value:unknown):value is Row=>!!value&&typeof value==="object"&&!Array.isArray(value);
const text=(value:unknown)=>typeof value==="string"?value:"";

/** Preserve explicit drawing associations without promoting them to device identity or quantity. */
export function attachElectricalSourceGroupFacts(lines:Row[],blocked:Row[],inserts:Row[],sha:string):void {
 const groups=new Map<string,Row>(),invalid=new Set<string>(),rows=new Map<string,Row[]>();
 for(const row of inserts){
  const handle=text(row.handle);rows.set(handle,[...(rows.get(handle)??[]),row]);
  let parsed:unknown;try{parsed=JSON.parse(String(row.sourceGroupsJson??"[]"));}catch{continue;}
  if(!Array.isArray(parsed))continue;
  for(const group of parsed){
   if(!object(group)||group.methodVersion!=="source-cad-group-v1"||group.sourceSha256!==sha
    ||group.allMembersResolved!==true||!Array.isArray(group.sourceIssues)||group.sourceIssues.length
    ||!Array.isArray(group.memberHandles)||group.memberHandles.length<2||group.memberHandles.some(h=>!text(h)))continue;
   const id=text(group.groupHandle),members=group.memberHandles as string[];
   if(!id||new Set(members).size!==members.length||!members.includes(handle))continue;
   if(groups.has(id)&&!isDeepStrictEqual(groups.get(id),group))invalid.add(id);
   else groups.set(id,group);
  }
 }
 const anchors=new Map<string,Row[]>();
 for(const line of lines)for(const ref of Array.isArray(line.references)?line.references:[]){
  if(object(ref))anchors.set(text(ref.sourceHandle),[...(anchors.get(text(ref.sourceHandle))??[]),line]);
 }
 const pending:Array<{line:Row;group:Row;handle:string;facts:Row[];anchorHandles:string[]}>=[];
 const claims=new Map<string,Set<Row>>();
 for(const [id,group]of groups){
  if(invalid.has(id))continue;
  const members=group.memberHandles as string[];
  const named=[...new Set(members.flatMap(h=>anchors.get(h)??[]))];
  if(named.length!==1)continue;
  const line=named[0]!,anchorHandles=members.filter(h=>(anchors.get(h)??[]).includes(line));
  if(anchorHandles.some(h=>rows.get(h)?.length!==1||rows.get(h)![0]!.containerName!=="Model"))continue;
  for(const handle of members){
   if(anchors.has(handle)||rows.get(handle)?.length!==1||rows.get(handle)![0]!.containerName!=="Model")continue;
   const unbound=blocked.filter(row=>row.sourceHandle===handle&&row.reason==="symbol_device_identity_not_established");
   if(unbound.length!==1)continue;
   const facts=cadElectricalComponentFacts([{sourceHandle:handle,fieldEvidence:unbound[0]!.fieldEvidence}]);
   if(!facts.length)continue;
   const claimed=claims.get(handle)??new Set<Row>();claimed.add(line);claims.set(handle,claimed);
   pending.push({line,group,handle,facts,anchorHandles});
  }
 }
 for(const {line,group,handle,facts,anchorHandles}of pending){
  if(claims.get(handle)?.size!==1)continue;
  const association={kind:"source_cad_group",groupHandle:group.groupHandle,anchorHandles,
   physicalAssemblyConfirmed:false,quantityTransferAllowed:false};
  const current=Array.isArray(line.sourceComponentFacts)?line.sourceComponentFacts:[];
  const additional=facts.map(fact=>({...fact,sourceAssociation:association}));
  line.sourceComponentFacts=[...current,...additional];
  const unbound=blocked.find(row=>row.sourceHandle===handle)!;
  const related=Array.isArray(unbound.sourceDrawingGroupRelations)?unbound.sourceDrawingGroupRelations:[];
  unbound.sourceDrawingGroupRelations=[...related,{...association,relatedReviewLineId:line.lineId}];
 }
}
