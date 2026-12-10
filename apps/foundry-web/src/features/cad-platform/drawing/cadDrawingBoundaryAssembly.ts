import {cadDrawingArcRoundoffEnvelope,CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR} from './cadDrawingArcPrecision';
﻿import {cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint,type CadDrawingSourceRef} from './cadDrawingDocument';
import {cadDrawingPathEdges} from './cadDrawingPath';
import {cadDrawingArcBounds,cadDrawingArcPoint,cadDrawingNormalizeAngle} from './cadDrawingArc';
import type {CadDrawingBoundaryAssembly,CadDrawingBoundaryContour,CadDrawingBoundaryOptions,CadDrawingBoundarySegment} from './cadDrawingBoundaryTypes';
export const CAD_DRAWING_BOUNDARY_ENDPOINT_COMPARISONS=2_000_000;
type Point=CadDrawingPoint;
type Path={entity:CadDrawingEntity;segments:CadDrawingBoundarySegment[];closed:boolean};
type Endpoint={path:number;side:0|1;point:Point;envelope:number;index:number};
const fail=(reason:string):never=>{throw Error('Cannot assemble boundaries: '+reason);};
const same=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
/** Only an arc's trigonometric endpoint residual is admitted, never a user weld
 * tolerance. World-coordinate rounding is admitted only if the resulting bound
 * also satisfies an explicit relative-radius/arc-length conditioning criterion. */
export const CAD_DRAWING_BOUNDARY_MAX_RELATIVE_ENDPOINT_ERROR=CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR;
export function cadDrawingBoundaryEndpointEnvelope(segment:CadDrawingBoundarySegment):number{return segment.arc?cadDrawingArcRoundoffEnvelope([segment.arc],[segment.start,segment.end]):0;}

class Sum{private total=0;private correction=0;add(value:number){const next=this.total+value;this.correction+=Math.abs(this.total)>=Math.abs(value)?this.total-next+value:value-next+this.total;this.total=next;}value(){return this.total+this.correction;}}

function reverse(segment:CadDrawingBoundarySegment):CadDrawingBoundarySegment{return{...segment,start:[...segment.end],end:[...segment.start],...(segment.arc?{arc:{...segment.arc,center:[...segment.arc.center],startAngle:cadDrawingNormalizeAngle(segment.arc.startAngle+segment.arc.sweepAngle),sweepAngle:-segment.arc.sweepAngle}}:{})};}
/** Stable half of r²(theta-sin(theta)); tiny sweeps use physical arc length
 * squared, avoiding both cancellation and underflow of theta cubed. */
function arcCorrection(radius:number,theta:number):number{if(Math.abs(theta)>.1)return radius*radius*(theta-Math.sin(theta))/2;const q=theta*theta,length=radius*theta;return length*length*theta*(1/12+q*(-1/240+q*(1/10080+q*(-1/725760+q/79833600))));}
export function* cadDrawingBoundaryAssemblyTask(input:CadDrawingDocument,options:CadDrawingBoundaryOptions):Generator<void,CadDrawingBoundaryAssembly,unknown>{
 if(!options||!['all','selection'].includes(options.scope)||options.includeHidden!==undefined&&typeof options.includeHidden!=='boolean')fail('invalid boundary scope');
 const doc=cadValidateDrawingDocument(input),includeHidden=options.includeHidden??false,layers=new Map(doc.layers.map(l=>[l.id,l])),byId=new Map(doc.entities.map(e=>[e.id,e]));let excludedHiddenCount=0;
 const selected:CadDrawingEntity[]=[];
 if(options.scope==='selection'){
  if(!Array.isArray(options.selectedIds)||!options.selectedIds.length)fail('selection must contain boundary entities');const seen=new Set<string>();
  for(const id of options.selectedIds!){const entity=byId.get(id);if(typeof id!=='string'||seen.has(id)||!entity)fail('selected identities must be distinct and exist');seen.add(id);if(!includeHidden&&!layers.get(entity!.layerId)!.visible)fail('explicitly include hidden selection');if(entity!.kind==='point'||entity!.kind==='text')fail('selected boundaries must be geometric entities');if(entity!.kind==='region')fail('select centerline contours for boundary assembly');selected.push(entity!);}
 }else for(const entity of doc.entities){if(!includeHidden&&!layers.get(entity.layerId)!.visible)excludedHiddenCount++;else if(entity.kind!=='point'&&entity.kind!=='text'&&entity.kind!=='region')selected.push(entity);}
 yield;
 const paths:Path[]=[];
 for(const entity of selected){
  if(entity.kind==='point'||entity.kind==='text')return fail('selected boundaries must be geometric entities');
  if(entity.kind==='region')return fail('select centerline contours for boundary assembly');
  if (entity.kind === 'spline') throw Error('Spline intersections or parallel-curve operations are unavailable');
  if (entity.kind === 'ellipse') return fail('elliptic boundary assembly requires analytic conic intersections');
  const segments:CadDrawingBoundarySegment[]=[];
  if(entity.kind==='circle'){
   const right:Point=[entity.center[0]+entity.radius,entity.center[1]],left:Point=[entity.center[0]-entity.radius,entity.center[1]];
   segments.push({entityId:entity.id,edgeIndex:0,start:right,end:left,arc:{center:[...entity.center],radius:entity.radius,startAngle:0,sweepAngle:Math.PI}},{entityId:entity.id,edgeIndex:1,start:left,end:right,arc:{center:[...entity.center],radius:entity.radius,startAngle:Math.PI,sweepAngle:Math.PI}});
  }else if(entity.kind==='arc')segments.push({entityId:entity.id,edgeIndex:0,start:cadDrawingArcPoint(entity,0),end:cadDrawingArcPoint(entity,1),arc:{center:[...entity.center],radius:entity.radius,startAngle:entity.startAngle,sweepAngle:entity.sweepAngle}});
  else if(entity.kind==='path'){let edgeIndex=0;for(const edge of cadDrawingPathEdges(entity)){segments.push({entityId:entity.id,edgeIndex:edgeIndex++,...edge});yield;}}
  else{const points=entity.kind==='line'?[entity.start,entity.end]:entity.points,count=points.length-(entity.kind==='polyline'&&entity.closed?0:1);for(let i=0;i<count;i++){segments.push({entityId:entity.id,edgeIndex:i,start:[...points[i]!],end:[...points[(i+1)%points.length]!]});yield;}}
  paths.push({entity,segments,closed:entity.kind==='circle'||(entity.kind==='polyline'||entity.kind==='path')&&entity.closed});yield;
 }
 const endpoints:Endpoint[]=[];let maximumEnvelope=0;
 for(let path=0;path<paths.length;path++){const item=paths[path]!;if(item.closed)continue;const first=item.segments[0]!,last=item.segments[item.segments.length-1]!;
  for(const side of [0,1] as const){const segment=side===0?first:last,envelope=cadDrawingBoundaryEndpointEnvelope(segment);maximumEnvelope=Math.max(maximumEnvelope,envelope);endpoints.push({path,side,point:side===0?first.start:last.end,envelope,index:endpoints.length});}yield;
 }
 const pairs=Array<number>(endpoints.length).fill(-1),residuals=Array<number>(endpoints.length).fill(0);let comparisons=0,maxEndpointResidual=0;
 const mayPair=(a:Endpoint,b:Endpoint)=>a.path!==b.path||same(a.point,b.point)&&(paths[a.path]!.entity.kind==='polyline'||paths[a.path]!.entity.kind==='path');
 const connect=(a:Endpoint,b:Endpoint,distance:number)=>{if(pairs[a.index]!==-1||pairs[b.index]!==-1)fail('endpoint branches or ambiguous numeric neighbours');pairs[a.index]=b.index;pairs[b.index]=a.index;residuals[a.index]=distance;residuals[b.index]=distance;maxEndpointResidual=Math.max(maxEndpointResidual,distance);};
 const exactBuckets=new Map<string,Endpoint[]>();
 for(const endpoint of endpoints){const key=JSON.stringify(endpoint.point),bucket=exactBuckets.get(key);if(bucket){bucket.push(endpoint);if(bucket.length>2)fail('endpoint branches or ambiguous numeric neighbours');}else exactBuckets.set(key,[endpoint]);yield;}
 for(const bucket of exactBuckets.values()){if(bucket.length===2&&mayPair(bucket[0]!,bucket[1]!))connect(bucket[0]!,bucket[1]!,0);yield;}
 if(maximumEnvelope>0){
  // All endpoint envelopes are <= maximumEnvelope. A 2*maximum cell therefore
  // contains any admissible pair in its own or an adjacent cell. Two-cell
  // padding protects floor rounding. If coordinate/cell exceeds integer
  // resolution, distinct coordinates cannot be closer than a cell width;
  // exact-coordinate buckets above already handle the remaining shared axes.
  const width=2*maximumEnvelope,cells=new Map<string,Endpoint[]>();
  for(const endpoint of endpoints){const x=Math.floor(endpoint.point[0]/width),y=Math.floor(endpoint.point[1]/width),keys=new Set<string>();
   for(const dx of [-2,-1,0,1,2])for(const dy of [-2,-1,0,1,2])keys.add(`${x+dx},${y+dy}`);
   for(const key of keys)for(const other of cells.get(key)??[]){if(++comparisons>CAD_DRAWING_BOUNDARY_ENDPOINT_COMPARISONS)fail('endpoint comparison budget exceeded');yield;if(same(endpoint.point,other.point)||!mayPair(endpoint,other))continue;const distance=Math.hypot(endpoint.point[0]-other.point[0],endpoint.point[1]-other.point[1]);if(distance<=endpoint.envelope+other.envelope)connect(endpoint,other,distance);}
   const key=`${x},${y}`,bucket=cells.get(key);if(bucket)bucket.push(endpoint);else cells.set(key,[endpoint]);yield;
  }
 }
 if(pairs.some(index=>index===-1))fail('participating paths contain an open end or disconnected gap');
 const endpointIndex=new Map<string,number>();for(const endpoint of endpoints)endpointIndex.set(`${endpoint.path}:${endpoint.side}`,endpoint.index);
 const visited=new Set<number>(),contours:CadDrawingBoundaryContour[]=[];
 function* contour(segments:CadDrawingBoundarySegment[],entities:CadDrawingEntity[],residualSum:number):Generator<void,CadDrawingBoundaryContour,unknown>{
  const origin=segments[0]!.start,areaSum=new Sum(),lengthSum=new Sum(),magnitudeSum=new Sum(),min:Point=[Infinity,Infinity],max:Point=[-Infinity,-Infinity];
  for(const segment of segments){const a=segment.start,b=segment.end,left=(a[0]-origin[0])*(b[1]-origin[1]),right=(b[0]-origin[0])*(a[1]-origin[1]),chord=(left-right)/2,correction=segment.arc?arcCorrection(segment.arc.radius,segment.arc.sweepAngle):0;areaSum.add(chord);areaSum.add(correction);magnitudeSum.add((Math.abs(left)+Math.abs(right))/2+Math.abs(correction));lengthSum.add(segment.arc?segment.arc.radius*Math.abs(segment.arc.sweepAngle):Math.hypot(b[0]-a[0],b[1]-a[1]));
   const bounds=segment.arc?cadDrawingArcBounds(segment.arc):{min:[Math.min(a[0],b[0]),Math.min(a[1],b[1])] as Point,max:[Math.max(a[0],b[0]),Math.max(a[1],b[1])] as Point};for(const axis of [0,1] as const){min[axis]=Math.min(min[axis],bounds.min[axis],a[axis],b[axis]);max[axis]=Math.max(max[axis],bounds.max[axis],a[axis],b[axis]);}yield;
  }
  const signedArea=areaSum.value(),area=Math.abs(signedArea),perimeter=lengthSum.value(),uncertainty=Number.EPSILON*64*magnitudeSum.value()+residualSum*Math.hypot(max[0]-min[0],max[1]-min[1]);
  if(![signedArea,area,perimeter,uncertainty,...min,...max].every(Number.isFinite)||area===0||area<=uncertainty)fail('contour area is degenerate or numerically uncertain');
  const references=new Map<string,CadDrawingSourceRef>();for(const entity of entities){for(const ref of [...(entity.sourceRef?[entity.sourceRef]:[]),...(entity.sourceRefs??[])]){const key=JSON.stringify([ref.handle,ref.entityType,ref.sourceInstanceKey,ref.primitivePath]);if(!references.has(key))references.set(key,ref);}yield;}
  return{id:entities[0]!.id,entityIds:entities.map(e=>e.id),segments,signedArea,area,perimeter,bounds:{min,max},sourceRefs:[...references.values()]};
 }
 for(let start=0;start<paths.length;start++){
  if(visited.has(start))continue;const item=paths[start]!;
  if(item.closed){visited.add(start);contours.push(yield* contour(item.segments,[item.entity],0));continue;}
  const segments:CadDrawingBoundarySegment[]=[],entities:CadDrawingEntity[]=[];let current=start,forward=true,residualSum=0;
  for(;;){if(visited.has(current))fail('cycle reuses a participating path');visited.add(current);const path=paths[current]!;entities.push(path.entity);if(forward){for(const segment of path.segments){segments.push(segment);yield;}}else for(let i=path.segments.length-1;i>=0;i--){segments.push(reverse(path.segments[i]!));yield;}
   const exit:number=endpointIndex.get(`${current}:${forward?1:0}`)!,next:Endpoint=endpoints[pairs[exit]!]!;residualSum+=residuals[exit]!;
   if(next.path===start&&next.side===0)break;if(visited.has(next.path))fail('paths do not form a unique closed cycle');current=next.path;forward=next.side===0;yield;
  }
  contours.push(yield* contour(segments,entities,residualSum));yield;
 }
 return{contours,maxEndpointResidual,excludedHiddenCount,originMetres:[...(doc.originMetres??[0,0,0])],...(doc.sourceCopy?{sourceCopy:{...(doc.sourceCopy.geometryQuality?{geometryQuality:{...doc.sourceCopy.geometryQuality}}:{}),fileName:doc.sourceCopy.source.fileName,sourceSha256:doc.sourceCopy.source.sourceSha256,unitPolicySha256:doc.sourceCopy.source.unitPolicySha256}}:{})};
}
export function cadDrawingAssembleBoundaries(input:CadDrawingDocument,options:CadDrawingBoundaryOptions):CadDrawingBoundaryAssembly{const task=cadDrawingBoundaryAssemblyTask(input,options);for(;;){const next=task.next();if(next.done)return next.value;}}
