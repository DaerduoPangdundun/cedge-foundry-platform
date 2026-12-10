import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingPathDimensionEdgeIndices} from './cadDrawingArcDimensionRange';
import {cadDrawingLimits,cadValidateDrawingDocument,cadDrawingValidatePoint,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingArcPoint,cadDrawingNormalizeAngle,cadDrawingArcContainsAngle} from './cadDrawingArc';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {cadDrawingTrimLine,cadDrawingTrimBoundaries,type CadDrawingTrimResult} from './cadDrawingTrim';
import {cadDrawingTrimCurve} from './cadDrawingCurvedTrim';

export type CadDrawingPathTrimOptions={entityId:string;pick:Point;boundaryIds?:readonly string[];allocateId:(sourceId:string,index:number)=>string};
type Edge={start:Point;end:Point;bulge:number;original:number|null;startOrigin:number|null;endOrigin:number|null};
const EPS=Number.EPSILON;
function fail(reason:string):never{throw Error('Cannot trim path: '+reason);}
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function lineDistance(p:Point,a:Point,b:Point){const x=b[0]-a[0],y=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y)));return distance(p,[a[0]+t*x,a[1]+t*y]);}

/** Remove one picked analytic edge interval and rebuild only the resulting
 * open paths. Unaffected edges retain their stored vertices, bulges and IDs. */
export function cadDrawingTrimPath(input:CadDrawingDocument,options:CadDrawingPathTrimOptions):CadDrawingTrimResult{
 if(!options||typeof options.allocateId!=='function')fail('an ID allocator is required');
 const document=cadValidateDrawingDocument(input),pick=cadDrawingValidatePoint(options.pick),target=cadDrawingEditableSelection(document,[options.entityId])[0]!;
 if(target.kind!=='path')fail('target must be an analytic path');
 cadDrawingTrimBoundaries(document,target.id,options.boundaryIds);
 const edges=target.bulges.map((bulge,index)=>({...cadDrawingPathEdge(target,index),bulge,index}));let nearest=-1,best=Infinity,tied=false;
 for(const edge of edges){const gap=edge.arc?(cadDrawingArcContainsAngle(edge.arc,Math.atan2(pick[1]-edge.arc.center[1],pick[0]-edge.arc.center[0]),0)?Math.abs(distance(pick,edge.arc.center)-edge.arc.radius):Math.min(distance(pick,edge.start),distance(pick,edge.end))):lineDistance(pick,edge.start,edge.end),roundoff=EPS*32*Math.max(Math.abs(pick[0]),Math.abs(pick[1]),gap,Number.MIN_VALUE);if(gap<best-roundoff){best=gap;nearest=edge.index;tied=false;}else if(Math.abs(gap-best)<=roundoff)tied=true;}
 if(nearest<0||tied)fail('pick a unique edge away from shared vertices or crossings');
 const chosen=edges[nearest]!,identity={id:target.id,layerId:target.layerId},primitive:CadDrawingEntity=chosen.arc?{...identity,kind:'arc',...chosen.arc}:{...identity,kind:'line',start:chosen.start,end:chosen.end};
 const occupied=new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(dimension=>dimension.id)]);let serial=0;
 function temporaryId(){let id:string;do{id='__path_trim_internal_'+serial++;}while(occupied.has(id));occupied.add(id);return id;}
 const temporaryDocument={...document,entities:document.entities.map(entity=>entity.id===target.id?primitive:entity),dimensions:document.dimensions.filter(d=>d.entityId!==target.id)},trimOptions={...options,allocateId:()=>temporaryId()},trim=chosen.arc?cadDrawingTrimCurve(temporaryDocument,trimOptions):cadDrawingTrimLine(temporaryDocument,trimOptions),remainders=trim.selectedIds.map(id=>trim.document.entities.find(entity=>entity.id===id)!);
 const prefix:Edge[]=[],suffix:Edge[]=[],sourceLength=chosen.arc?Math.abs(chosen.arc.sweepAngle):distance(chosen.start,chosen.end);
 for(const remainder of remainders){let start:number,end:number,bulge:number,a:Point,b:Point;
  if(remainder.kind==='arc'&&chosen.arc){start=cadDrawingNormalizeAngle((remainder.startAngle-chosen.arc.startAngle)*Math.sign(chosen.arc.sweepAngle));end=start+Math.abs(remainder.sweepAngle);bulge=Math.tan(remainder.sweepAngle/4);a=cadDrawingArcPoint(remainder,0);b=cadDrawingArcPoint(remainder,1);}
  else if(remainder.kind==='line'){const dx=chosen.end[0]-chosen.start[0],dy=chosen.end[1]-chosen.start[1],length2=dx*dx+dy*dy;start=((remainder.start[0]-chosen.start[0])*dx+(remainder.start[1]-chosen.start[1])*dy)/length2*sourceLength;end=((remainder.end[0]-chosen.start[0])*dx+(remainder.end[1]-chosen.start[1])*dy)/length2*sourceLength;bulge=0;a=remainder.start;b=remainder.end;}
  else fail('temporary trim returned an unexpected primitive');
  const tolerance=EPS*64*Math.max(sourceLength,Number.MIN_VALUE),atStart=Math.abs(start)<=tolerance,atEnd=Math.abs(end-sourceLength)<=tolerance;
  if(atStart)a=chosen.start;if(atEnd)b=chosen.end;
  const part:Edge={start:a,end:b,bulge,original:null,startOrigin:atStart?nearest:null,endOrigin:atEnd?(nearest+1)%target.points.length:null};if(atStart)prefix.push(part);else if(atEnd)suffix.push(part);else fail('trim produced an unsupported interior remainder');
 }
 const whole=edges.map(edge=>({start:edge.start,end:edge.end,bulge:edge.bulge,original:edge.index,startOrigin:edge.index,endOrigin:(edge.index+1)%target.points.length})),chains:Edge[][]=target.closed?[[...suffix,...whole.slice(nearest+1),...whole.slice(0,nearest),...prefix]]:[[...whole.slice(0,nearest),...prefix],[...suffix,...whole.slice(nearest+1)]];
 const nonempty=chains.filter(chain=>chain.length>0);if(!nonempty.length)fail('trim cannot leave an empty analytic path');
 const staged=nonempty.map((chain,index)=>{const points:Point[]=[chain[0]!.start];for(const edge of chain)points.push(edge.end);return{...target,id:index===0?target.id:temporaryId(),closed:false,points,bulges:chain.map(edge=>edge.bulge)};});
 const edgeMap=new Map<number,{piece:number;index:number}>();nonempty.forEach((chain,piece)=>chain.forEach((edge,index)=>{if(edge.original!==null)edgeMap.set(edge.original,{piece,index});}));
 const angleMap=new Map<number,{piece:number;index:number}>();nonempty.forEach((chain,piece)=>{for(let index=1;index<chain.length;index++){const previous=chain[index-1]!,next=chain[index]!;if(previous.endOrigin!==null&&previous.endOrigin===next.startOrigin)angleMap.set(previous.endOrigin,{piece,index});}});
 const retiredDimensionIds:string[]=[],dimensions=document.dimensions.flatMap(dimension=>{
  if(dimension.entityId!==target.id)return[dimension];
  if(dimension.kind==='angle'){
   const mapped=angleMap.get(dimension.vertexIndex!);if(!mapped){retiredDimensionIds.push(dimension.id);return[];}
   return[{...dimension,entityId:staged[mapped.piece]!.id,vertexIndex:mapped.index}];
  }
  if(dimension.kind==='arc-length'||dimension.kind==='arc-sweep'){
   const indices=cadDrawingPathDimensionEdgeIndices(target,dimension.edgeIndex,dimension.edgeCount);
   const mappings=indices.map(edge=>edgeMap.get(edge)),piece=mappings[0]?.piece;
   const complete=piece!==undefined&&mappings.every(mapping=>mapping?.piece===piece);
   const mapped=complete?cadDrawingRemapArcDimensionRange(dimension,target,staged[piece!]!,edge=>[edgeMap.get(edge)!.index]):undefined;
   if(mapped)return[mapped];
   retiredDimensionIds.push(dimension.id);return[];
  }
  const mapped=edgeMap.get(dimension.edgeIndex??0);if(!mapped){retiredDimensionIds.push(dimension.id);return[];}return[{...dimension,entityId:staged[mapped.piece]!.id,edgeIndex:mapped.index}];
 });
 // Complete geometry, dimensions and global budget admission before consuming
 // caller-owned identities. Temporary IDs never escape this operation.
 const preflight=cadValidateDrawingDocument({...document,entities:document.entities.flatMap(entity=>entity.id===target.id?staged:[entity]),dimensions});
 if(preflight.entities.length>cadDrawingLimits.entities)fail('trim exceeds the entity budget');
 const finalOccupied=new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(d=>d.id)]),renames=new Map<string,string>();for(let index=1;index<staged.length;index++){const id=options.allocateId(target.id,index);if(typeof id!=='string'||!id.trim()||finalOccupied.has(id))fail('trim identity collides with existing geometry or dimensions');finalOccupied.add(id);renames.set(staged[index]!.id,id);}
 const result=cadValidateDrawingDocument({...preflight,entities:preflight.entities.map(entity=>renames.has(entity.id)?{...entity,id:renames.get(entity.id)!}:entity),dimensions:preflight.dimensions.map(d=>renames.has(d.entityId)?{...d,entityId:renames.get(d.entityId)!}:d)});
 return{document:result,selectedIds:staged.map(entity=>renames.get(entity.id)??entity.id),retiredDimensionIds,removedLength:trim.removedLength};
}
