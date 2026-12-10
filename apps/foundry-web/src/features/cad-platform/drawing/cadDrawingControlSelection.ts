import {cadDrawingEllipseClosed} from './cadDrawingEllipse';
import {cadDrawingRegionVertexReference} from './cadDrawingRegion';
import {cadDrawingLimits,cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
export type CadDrawingControlRef={entityId:string;kind:'vertex';index:number;loopId?:string}|{entityId:string;kind:'arc-endpoint';endpoint:'start'|'end'};
export type CadDrawingControlOwner={document:CadDrawingDocument;historyEntryId:string|null;contextKey:string;readOnly:boolean;tool:'vertex';committedGeneration:number};
export type CadDrawingControlSelection={owner:CadDrawingControlOwner;editEntityIds:string[];controls:CadDrawingControlRef[];revision:number;participantSignatures:string[]};
export type CadDrawingControlFPlan={kind:'connect';ids:[string,string];options:{firstEndpoint:'start'|'end';secondEndpoint:'start'|'end';close?:boolean}}|{kind:'close';entityId:string;indices:[number,number]};
function fail(message:string):never{throw Error('Control selection: '+message);}
function signature(entity:CadDrawingEntity){return JSON.stringify(entity.kind==='spline'?[entity.id,entity.layerId,entity.kind,entity.frame,entity.degree,entity.knots,entity.controlPoints,entity.weights,entity.closed,entity.periodic]:entity.kind==='point'?[entity.id,entity.layerId,entity.kind,entity.position]:entity.kind==='line'?[entity.id,entity.layerId,entity.kind,entity.start,entity.end]:entity.kind==='arc'?[entity.id,entity.layerId,entity.kind,entity.center,entity.radius,entity.startAngle,entity.sweepAngle]:entity.kind==='path'?[entity.id,entity.layerId,entity.kind,entity.points,entity.bulges,entity.closed,entity.constantWidth]:entity.kind==='polyline'?[entity.id,entity.layerId,entity.kind,entity.points,entity.closed]:entity.kind==='ellipse'?[entity.id,entity.layerId,entity.kind,entity.frame,entity.center,entity.radius,entity.startAngle,entity.sweepAngle]:entity.kind==='region'?[entity.id,entity.layerId,entity.kind,entity.frame,entity.loops,entity.hatchStyle]:[entity.id,entity.kind]);}
function revision(value:number){if(!Number.isSafeInteger(value)||value<0)fail('revision must be a nonnegative safe integer');}
function snapshot(owner:CadDrawingControlOwner):CadDrawingControlOwner{
 if(!owner||!Number.isSafeInteger(owner.committedGeneration)||owner.committedGeneration<0||owner.tool!=='vertex'||typeof owner.contextKey!=='string'||!owner.contextKey||owner.historyEntryId!==null&&typeof owner.historyEntryId!=='string'||typeof owner.readOnly!=='boolean')fail('invalid committed owner');
 if(owner.readOnly)fail('read-only owner cannot edit controls');return{document:owner.document,historyEntryId:owner.historyEntryId,contextKey:owner.contextKey,readOnly:owner.readOnly,tool:owner.tool,committedGeneration:owner.committedGeneration};
}
function admitted(owner:CadDrawingControlOwner,ids:readonly string[]){
 if(!Array.isArray(ids)||!ids.length)fail('edit IDs must be a complete dense selection');for(let i=0;i<ids.length;i++)if(!Object.hasOwn(ids,i)||typeof ids[i]!=='string')fail('edit IDs must be dense strings');
 const entities=cadDrawingEditableSelection(cadValidateDrawingDocument(owner.document),ids);if(entities.some(e=>e.kind!=='spline'&&e.kind!=='point'&&e.kind!=='line'&&e.kind!=='polyline'&&e.kind!=='path'&&e.kind!=='arc'&&e.kind!=='region'&&(e.kind!=='ellipse'||cadDrawingEllipseClosed(e))))fail('only line/polyline/path/analytic arc edit participants are supported');return entities;
}
function refs(entities:readonly CadDrawingEntity[],controls:readonly CadDrawingControlRef[]){
 if(!Array.isArray(controls)||controls.length>cadDrawingLimits.vertices)fail('invalid control count');const index=new Map(entities.map(e=>[e.id,e])),seen=new Set<string>(),result:CadDrawingControlRef[]=[];
 for(let i=0;i<controls.length;i++){
  if(!Object.hasOwn(controls,i))fail('sparse controls');const ref=controls[i];if(!ref||typeof ref!=='object'||Array.isArray(ref)||!index.has(ref.entityId))fail('control must belong to the complete edit cohort');const entity=index.get(ref.entityId)!;
  if(ref.kind==='vertex'){
   if(Object.keys(ref).some(k=>!['entityId','kind','index','loopId'].includes(k)))fail('invalid vertex reference fields');
   const canonical=cadDrawingControlVertexRef(entity,ref.index);
   const sameLoop=entity.kind==='region'
    ?Object.hasOwn(ref,'loopId')&&canonical.loopId===ref.loopId
    :!Object.hasOwn(ref,'loopId')&&ref.loopId===undefined;
   if(!sameLoop)fail('vertex loop identity changed');
   result.push(canonical);
  }else if(ref.kind==='arc-endpoint'){
   if(Object.keys(ref).some(k=>!['entityId','kind','endpoint'].includes(k))||(entity.kind!=='arc'&&(entity.kind!=='ellipse'||cadDrawingEllipseClosed(entity)))||entity.kind==='ellipse'&&!['entityId','kind','endpoint'].every(field=>Object.hasOwn(ref,field))||ref.endpoint!=='start'&&ref.endpoint!=='end')fail('analytic arc requires an explicit endpoint reference');result.push({entityId:ref.entityId,kind:'arc-endpoint',endpoint:ref.endpoint});
  }else fail('unknown control kind');
  const key=JSON.stringify(result[result.length-1]);if(seen.has(key))fail('duplicate control reference');seen.add(key);
 }
 return result;
}
/** Only the committed document identity is deliberately shared. The caller owns
 * a per-lifetime monotonically increasing committedGeneration in layout. Every
 * document/history/scope/tool/permission transition increments it, including ABA.
 * Cancellation/teardown irrevocably abort old tasks. No global epoch or hidden
 * single-owner selection exists inside this pure module. */
export function cadDrawingCreateControlSelection(owner:CadDrawingControlOwner,editEntityIds:readonly string[],controls:readonly CadDrawingControlRef[]=[],value=0):CadDrawingControlSelection{
 const captured=snapshot(owner);revision(value);const entities=admitted(captured,editEntityIds);return{owner:captured,editEntityIds:[...editEntityIds],controls:refs(entities,controls),revision:value,participantSignatures:entities.map(signature)};
}
export function cadDrawingAssertControlOwner(selection:CadDrawingControlSelection,currentOwner:CadDrawingControlOwner,expectedRevision:number){
 revision(expectedRevision);const owner=snapshot(currentOwner),previous=selection.owner;if(selection.revision!==expectedRevision||previous.committedGeneration!==owner.committedGeneration||previous.document!==owner.document||previous.historyEntryId!==owner.historyEntryId||previous.contextKey!==owner.contextKey||previous.readOnly!==owner.readOnly)fail('stale committed owner or control revision');
 const entities=admitted(owner,selection.editEntityIds);if(entities.length!==selection.participantSignatures.length||entities.some((e,i)=>signature(e)!==selection.participantSignatures[i]))fail('participant geometry changed without a new owner');refs(entities,selection.controls);return entities;
}
export function cadDrawingSetControlSelection(selection:CadDrawingControlSelection,currentOwner:CadDrawingControlOwner,expectedRevision:number,controls:readonly CadDrawingControlRef[]):CadDrawingControlSelection{
 const entities=cadDrawingAssertControlOwner(selection,currentOwner,expectedRevision),next=refs(entities,controls);if(JSON.stringify(next)===JSON.stringify(selection.controls))return selection;if(selection.revision===Number.MAX_SAFE_INTEGER)fail('revision exhausted');return{...selection,controls:next,revision:selection.revision+1};
}
/** Tools that require one vertex-based object use this projection. Unselected
 * controls on a second edit participant do not enable single-object mutation ports. Arc
 * endpoint references never pretend to be persistent indices or generic G. */
export function cadDrawingSingleVertexProjection(selection:CadDrawingControlSelection,currentOwner:CadDrawingControlOwner,expectedRevision:number):{entityId:string;indices:number[]}|null{
 const entities=cadDrawingAssertControlOwner(selection,currentOwner,expectedRevision);if(entities.length!==1||entities[0]!.kind==='spline'||entities[0]!.kind==='arc'||entities[0]!.kind==='ellipse'||selection.controls.some(ref=>ref.kind!=='vertex'||ref.entityId!==entities[0]!.id))return null;return{entityId:entities[0]!.id,indices:selection.controls.map(ref=>(ref as Extract<CadDrawingControlRef,{kind:'vertex'}>).index)};
}

/** Region controls retain their local loop identity across world-space edits. */
export function cadDrawingControlVertexRef(entity:CadDrawingEntity,index:number):Extract<CadDrawingControlRef,{kind:'vertex'}>{
 if(!Number.isSafeInteger(index)||index<0)fail('invalid persistent vertex index');
 if(entity.kind==='region'){
  const {loopId}=cadDrawingRegionVertexReference(entity,index);
  return {entityId:entity.id,kind:'vertex',index,loopId};
 }
 if(entity.kind!=='spline'&&entity.kind!=='point'&&entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path')fail('persistent vertex requires a vertex-based entity');
 const count=entity.kind==='spline'?entity.controlPoints.length:entity.kind==='point'?1:entity.kind==='line'?2:entity.points.length;
 if(index>=count)fail('invalid persistent vertex index');
 return {entityId:entity.id,kind:'vertex',index};
}
