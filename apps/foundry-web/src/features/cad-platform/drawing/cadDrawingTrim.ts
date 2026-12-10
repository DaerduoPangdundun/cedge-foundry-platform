import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {createCadDrawingBoundaryPredicates} from './cadDrawingBoundaryPredicates';
import {cadDrawingPrimitives} from './cadDrawingPrimitives';
import {cadValidateDrawingDocument,cadDrawingValidatePoint,type CadDrawingDocument,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingLineCircleRoots,cadDrawingFiniteArcClassifier} from './cadDrawingFiniteArc';

export type CadDrawingTrimResult={document:CadDrawingDocument;selectedIds:string[];retiredDimensionIds:string[];removedLength:number};
type Point=CadDrawingPoint;
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
const sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]];
/** Preserve the line trim's local-root and exact endpoint incidence contract. */
function finiteArcRootMembership(boundary:Extract<import('./cadDrawingDocument').CadDrawingEntity,{kind:'arc'}>,start:Point,end:Point,tangent:boolean){
 const roots=cadDrawingLineCircleRoots(boundary,start,end,tangent),classify=cadDrawingFiniteArcClassifier(boundary),planar=createCadPlanarPredicates();
 return(point:Point,side:number)=>classify(point,roots(side),endpoint=>planar.orientation(start,end,endpoint)===0);
}
/** Explicit cutting scopes are complete read-only sets, never silently filtered. */
export function cadDrawingTrimBoundaries(document:CadDrawingDocument,targetId:string,ids?:readonly string[]):void{
 if(ids===undefined)return;if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('Explicit trim boundaries must be nonempty and distinct');const entities=new Map(document.entities.map(entity=>[entity.id,entity])),visible=new Set(document.layers.filter(layer=>layer.visible).map(layer=>layer.id));for(const id of ids){const entity=entities.get(id);if(typeof id!=='string'||id===targetId||!entity||entity.kind==='point'||entity.kind==='text'||entity.kind==='region'||!visible.has(entity.layerId))throw Error('Every trim boundary must exist, be visible and differ from target');}
}
/** Remove the clicked interval of a real line, using exact visible boundaries.
 * Circles are analytic cutting boundaries, never sampled polylines. Trimming a
 * circle itself requires an arc entity and is deliberately outside this API.
 */
export function cadDrawingTrimLine(input:CadDrawingDocument,options:{entityId:string;pick:Point;boundaryIds?:readonly string[];allocateId:(sourceId:string,index:number)=>string}):CadDrawingTrimResult{
 const document=cadValidateDrawingDocument(input),pick=cadDrawingValidatePoint(options.pick),target=document.entities.find(entity=>entity.id===options.entityId);
 if(!target||target.kind!=='line')throw Error('Trim requires a line');
 const layer=document.layers.find(layer=>layer.id===target.layerId)!;
 if(!layer.visible||layer.locked)throw Error('The target layer is hidden or locked');
 cadDrawingTrimBoundaries(document,target.id,options.boundaryIds);const exact=createCadDrawingBoundaryPredicates(),planar=createCadPlanarPredicates();
 const vector=sub(target.end,target.start),length=Math.hypot(...vector),length2=length*length,tolerance=1e-9/length;
 const parameters:number[]=[];
 const include=(t:number)=>{if(Number.isFinite(t)&&t>tolerance&&t<1-tolerance)parameters.push(t);};
 const requested=options.boundaryIds?new Set(options.boundaryIds):undefined;
 for(const originalBoundary of document.entities)for(const boundary of cadDrawingPrimitives(originalBoundary)){
  if(boundary.id===target.id||requested&&!requested.has(boundary.id)||!document.layers.find(layer=>layer.id===boundary.layerId)!.visible)continue;
  if (boundary.kind === 'spline') throw Error('Spline intersections or parallel-curve operations are unavailable');
  if (boundary.kind === 'ellipse') throw Error('Elliptic curve intersections are unavailable for this operation');
  if(boundary.kind==='circle'||boundary.kind==='arc'){
   const offset=sub(boundary.center,target.start),t=(offset[0]*vector[0]+offset[1]*vector[1])/length2;
   const closest:Point=[offset[0]-t*vector[0],offset[1]-t*vector[1]],d2=closest[0]**2+closest[1]**2,gap=boundary.radius**2-d2;
   const roundoff=Number.EPSILON*32*Math.max(boundary.radius**2,d2);
   const status=exact.lineCircle(target.start,target.end,boundary.center,boundary.radius);if(status>0&&gap<=roundoff)throw Error('Trim circle intersections are numerically uncertain');
   if(status>=0){const delta=status===0?0:Math.sqrt(gap/length2),onFiniteArc=boundary.kind==='arc'?finiteArcRootMembership(boundary,target.start,target.end,status===0):undefined;for(const side of [-1,1]){const hit=t+side*delta,point:Point=[target.start[0]+hit*vector[0],target.start[1]+hit*vector[1]];if(!onFiniteArc||onFiniteArc(point,side))include(hit);}}
   continue;
  }
  const points=boundary.kind==='line'?[boundary.start,boundary.end]:boundary.points,count=boundary.kind==='polyline'&&boundary.closed?points.length:points.length-1;
  for(let index=0;index<count;index++){
   const a=points[index]!,b=points[(index+1)%points.length]!,edge=sub(b,a),det=cross(vector,edge),sideA=planar.orientation(target.start,target.end,a),sideB=planar.orientation(target.start,target.end,b);
   if(sideA===sideB)continue;
   if(Math.abs(det)<=Number.EPSILON*32*length*Math.hypot(...edge))throw Error('Trim line intersection is numerically uncertain');
   const offset=sub(a,target.start),t=cross(offset,edge)/det,u=cross(offset,vector)/det;
   if(u<0||u>1)throw Error('Trim finite boundary intersection is numerically uncertain');include(t);
  }
 }
 const cuts=parameters.sort((a,b)=>a-b).filter((t,index,array)=>index===0||t-array[index-1]!>tolerance);
 if(!cuts.length)throw Error('No visible boundary intersects the interior of this line');
 const offset=sub(pick,target.start),picked=(offset[0]*vector[0]+offset[1]*vector[1])/length2;
 if(picked<=tolerance||picked>=1-tolerance||cuts.some(t=>Math.abs(t-picked)<=tolerance))throw Error('Click inside a line segment, away from intersections');
 const stops=[0,...cuts,1],index=stops.findIndex((t,i)=>i<stops.length-1&&picked>t&&picked<stops[i+1]!);
 if(index<0)throw Error('The picked segment is outside the line');
 const start=stops[index]!,end=stops[index+1]!,remaining:([number,number])[]=[];
 if(start>tolerance)remaining.push([0,start]);if(end<1-tolerance)remaining.push([end,1]);
 const at=(t:number):Point=>[target.start[0]+vector[0]*t,target.start[1]+vector[1]*t];
 const occupied=new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(dimension=>dimension.id)]);
 const pieces=remaining.map(([a,b],index)=>{
  const id=index===0?target.id:options.allocateId(target.id,index);
  if(index>0&&occupied.has(id))throw Error('Trim identity collides with existing geometry or dimensions');
  occupied.add(id);return{...target,id,start:at(a),end:at(b)};
 });
 // A split creates two independent spans; the old whole-span dimension cannot
 // silently become a dimension on one arbitrarily chosen remainder.
 const retiredDimensionIds=pieces.length===1?[]:document.dimensions.filter(dimension=>dimension.entityId===target.id).map(dimension=>dimension.id),retired=new Set(retiredDimensionIds);
 const next=cadValidateDrawingDocument({...document,entities:document.entities.flatMap(entity=>entity.id===target.id?pieces:[entity]),dimensions:document.dimensions.filter(dimension=>!retired.has(dimension.id))});
 return{document:next,selectedIds:pieces.map(piece=>piece.id),retiredDimensionIds,removedLength:(end-start)*length};
}
