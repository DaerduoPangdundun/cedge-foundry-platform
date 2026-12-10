import {createCadDrawingBoundaryPredicates} from './cadDrawingBoundaryPredicates';
import {cadDrawingTrimBoundaries} from './cadDrawingTrim';
import {cadDrawingPrimitives} from './cadDrawingPrimitives';
import {cadValidateDrawingDocument,cadDrawingValidatePoint,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingNormalizeAngle,cadDrawingArcPoint} from './cadDrawingArc';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadDrawingCircleLocalPoint,cadDrawingLineCircleRoots,cadDrawingCircleCircleRoots,cadDrawingFiniteArcClassifier,type CadDrawingLocalCirclePoint} from './cadDrawingFiniteArc';
import type {CadDrawingTrimResult} from './cadDrawingTrim';
type Point=CadDrawingPoint;
const tau=2*Math.PI;
const subtract=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]];
/** Intersections retain their local construction receipts through finite-sweep
 * classification; a rounded world point cannot enlarge a target or boundary. */
function boundaryAngles(document:CadDrawingDocument,target:Extract<CadDrawingEntity,{kind:'circle'|'arc'}>,requested?:ReadonlySet<string>):number[]{
 const angles:number[]=[],exact=createCadDrawingBoundaryPredicates(),planar=createCadPlanarPredicates(),classifyTarget=target.kind==='arc'?cadDrawingFiniteArcClassifier(target):undefined;
 const add=(point:Point,local:CadDrawingLocalCirclePoint,onOtherSupport:(point:Point)=>boolean,boundaryMember?:()=>boolean)=>{if(classifyTarget&&!classifyTarget(point,local,onOtherSupport))return;if(boundaryMember&&!boundaryMember())return;angles.push(cadDrawingNormalizeAngle(Math.atan2(local[1].value,local[0].value)));};
 for(const originalBoundary of document.entities)for(const boundary of cadDrawingPrimitives(originalBoundary)){
  if(boundary.id===target.id||requested&&!requested.has(boundary.id)||!document.layers.some(layer=>layer.id===boundary.layerId&&layer.visible))continue;
  if (boundary.kind === 'spline') throw Error('Spline intersections or parallel-curve operations are unavailable');
  if (boundary.kind === 'ellipse') throw Error('Elliptic curve intersections are unavailable for this operation');
  if(boundary.kind==='circle'||boundary.kind==='arc'){
   const delta=subtract(boundary.center,target.center),distance=Math.hypot(...delta),r=target.radius,s=boundary.radius;
   const status=exact.circles(target.center,r,boundary.center,s);if(status.outer>0||status.inner<0)continue;if(distance===0)throw Error('Coincident circular trim boundaries are ambiguous');
   const along=((r-s)*(r+s)/distance+distance)/2,height2=(r-along)*(r+along),tangent=status.outer===0||status.inner===0;
   if(!tangent&&height2<=Number.EPSILON*64*Math.max(r*r,along*along))throw Error('Trim circular intersections are numerically uncertain');
   const height=tangent?0:Math.sqrt(height2),x=target.center[0]+along*delta[0]/distance,y=target.center[1]+along*delta[1]/distance;
   const roots=cadDrawingCircleCircleRoots(target,boundary,tangent),classifyBoundary=boundary.kind==='arc'?cadDrawingFiniteArcClassifier(boundary):undefined;
   // Only independently exact stored arc endpoints may replace a rounded
   // quadratic result. No circle cardinal is invented and no nearest-point
   // tolerance is used: both circles and the root branch must certify it.
   const candidates=[...(target.kind==='arc'?[cadDrawingArcPoint(target,0),cadDrawingArcPoint(target,1)]:[]),...(boundary.kind==='arc'?[cadDrawingArcPoint(boundary,0),cadDrawingArcPoint(boundary,1)]:[])].filter(endpoint=>exact.pointCircle(endpoint,target.center,target.radius)===0&&exact.pointCircle(endpoint,boundary.center,boundary.radius)===0);
   for(const side of tangent?[0]:[1,-1]){let point:Point=[x-side*height*delta[1]/distance,y+side*height*delta[0]/distance];const local=roots(side),certified=candidates.filter(endpoint=>planar.orientation(target.center,boundary.center,endpoint)===side);
    if(certified.length){point=certified[0]!;if(certified.some(endpoint=>endpoint[0]!==point[0]||endpoint[1]!==point[1]))throw Error('Circular trim endpoint branch is ambiguous');}
    add(point,local.first,endpoint=>exact.pointCircle(endpoint,boundary.center,boundary.radius)===0,classifyBoundary?()=>classifyBoundary(point,local.second,endpoint=>exact.pointCircle(endpoint,target.center,target.radius)===0):undefined);
   }continue;
  }
  const points=boundary.kind==='line'?[boundary.start,boundary.end]:boundary.points,count=boundary.kind==='polyline'&&boundary.closed?points.length:points.length-1;
  for(let i=0;i<count;i++){
   const a=points[i]!,b=points[(i+1)%points.length]!,edge=subtract(b,a),length2=edge[0]**2+edge[1]**2,offset=subtract(target.center,a),t=(offset[0]*edge[0]+offset[1]*edge[1])/length2;
   const nearest:Point=[offset[0]-t*edge[0],offset[1]-t*edge[1]],distance2=nearest[0]**2+nearest[1]**2,gap=target.radius**2-distance2;
   const status=exact.lineCircle(a,b,target.center,target.radius);if(status<0)continue;if(status>0&&gap<=Number.EPSILON*32*Math.max(target.radius**2,distance2))throw Error('Trim circle intersections are numerically uncertain');
   const step=status===0?0:Math.sqrt(gap/length2),atStart=exact.pointCircle(a,target.center,target.radius)===0,atEnd=exact.pointCircle(b,target.center,target.radius)===0,onOtherSupport=(point:Point)=>planar.orientation(a,b,point)===0,roots=cadDrawingLineCircleRoots(target,a,b,status===0);
   if(atStart)add(a,cadDrawingCircleLocalPoint(target,a),onOtherSupport);if(atEnd)add(b,cadDrawingCircleLocalPoint(target,b),onOtherSupport);
   for(const side of status===0?[0]:[-1,1]){const u=t+side*step,local=roots(side),point:Point=u===0?a:u===1?b:[a[0]+edge[0]*u,a[1]+edge[1]*u];if(u<0||u>1){if(classifyTarget&&!classifyTarget(point,local,onOtherSupport))continue;const error=Number.EPSILON*32*Math.max(1,Math.abs(t),step);if(u<0&&u>=-error&&!atStart||u>1&&u<=1+error&&!atEnd)throw Error('Trim finite boundary endpoint is numerically uncertain');continue;}add(point,local,onOtherSupport);}
  }
 }
 return angles;
}
export function cadDrawingTrimCurve(input:CadDrawingDocument,options:{entityId:string;pick:Point;boundaryIds?:readonly string[];allocateId:(sourceId:string,index:number)=>string}):CadDrawingTrimResult{
 const document=cadValidateDrawingDocument(input),pick=cadDrawingValidatePoint(options.pick),target=document.entities.find(entity=>entity.id===options.entityId);
 if(!target||target.kind!=='circle'&&target.kind!=='arc')throw Error('Curved trim requires a circle or arc');
 if(!document.layers.some(layer=>layer.id===target.layerId&&layer.visible&&!layer.locked))throw Error('The target layer is hidden or locked');
 cadDrawingTrimBoundaries(document,target.id,options.boundaryIds);
 if(Math.hypot(pick[0]-target.center[0],pick[1]-target.center[1])<=1e-9)throw Error('Click on the curved outline, away from its centre');
 const tolerance=Math.max(Number.EPSILON*64,1e-9/target.radius),angle=cadDrawingNormalizeAngle(Math.atan2(pick[1]-target.center[1],pick[0]-target.center[0])),raw=boundaryAngles(document,target,options.boundaryIds?new Set(options.boundaryIds):undefined);
 let spans:{startAngle:number;sweepAngle:number}[],removedAngle:number;
 if(target.kind==='circle'){
  const cuts=raw.sort((a,b)=>a-b).filter((value,index,array)=>index===0||value-array[index-1]!>tolerance);
  if(cuts.length>1&&tau-cuts[cuts.length-1]!+cuts[0]!<=tolerance)cuts.pop();
  if(cuts.length<2)throw Error('A circle needs at least two distinct boundary intersections');
  if(cuts.some(cut=>Math.min(cadDrawingNormalizeAngle(angle-cut),cadDrawingNormalizeAngle(cut-angle))<=tolerance))throw Error('Click between boundary intersections');
  let index=-1;for(let i=0;i<cuts.length;i++)if(cuts[i]!<angle)index=i;if(index<0)index=cuts.length-1;
  const start=cuts[index]!,end=cuts[(index+1)%cuts.length]!;removedAngle=cadDrawingNormalizeAngle(end-start);
  spans=[{startAngle:end,sweepAngle:tau-removedAngle}];
 }else{
  if(!cadDrawingFiniteArcClassifier(target)(pick,cadDrawingCircleLocalPoint(target,pick),()=>true))throw Error('The picked point is outside the arc sweep');
  const sweep=Math.abs(target.sweepAngle),direction=Math.sign(target.sweepAngle),progress=(value:number)=>cadDrawingNormalizeAngle((value-target.startAngle)*direction),picked=progress(angle);
  const cuts=raw.map(progress).filter(value=>value>tolerance&&value<sweep-tolerance).sort((a,b)=>a-b).filter((value,index,array)=>index===0||value-array[index-1]!>tolerance);
  if(!cuts.length)throw Error('No visible boundary intersects the arc interior');
  if(picked<=tolerance||picked>=sweep-tolerance||cuts.some(cut=>Math.abs(cut-picked)<=tolerance))throw Error('Click inside an arc segment, away from intersections');
  const stops=[0,...cuts,sweep],index=stops.findIndex((value,i)=>i<stops.length-1&&picked>value&&picked<stops[i+1]!);
  if(index<0)throw Error('The picked point is outside the arc');
  const start=stops[index]!,end=stops[index+1]!;removedAngle=end-start;spans=[];
  if(start>tolerance)spans.push({startAngle:target.startAngle,sweepAngle:direction*start});
  if(end<sweep-tolerance)spans.push({startAngle:cadDrawingNormalizeAngle(target.startAngle+direction*end),sweepAngle:direction*(sweep-end)});
 }
 const occupied=new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(dimension=>dimension.id)]);
 const pieces:CadDrawingEntity[]=spans.map((span,index)=>{const id=index===0?target.id:options.allocateId(target.id,index);if(index&&occupied.has(id))throw Error('Trim identity collides with existing geometry or dimensions');occupied.add(id);return{id,kind:'arc',layerId:target.layerId,center:[...target.center],radius:target.radius,...(target.name?{name:target.name}:{}),...(target.sourceRef?{sourceRef:target.sourceRef}:{}),...(target.sourceRefs?{sourceRefs:target.sourceRefs}:{}),...span};});
 // Radius and an existing arc's support-circle diameter stay true on the
 // original remainder only. A full-circle diameter is explicitly retired when
 // a circle becomes an open arc; no dimension is duplicated onto new pieces.
 const retiredDimensionIds=document.dimensions.filter(dimension=>dimension.entityId===target.id&&(dimension.kind!=='radius'&&!(target.kind==='arc'&&dimension.kind==='diameter')||!pieces.length)).map(dimension=>dimension.id),retired=new Set(retiredDimensionIds);
 const next=cadValidateDrawingDocument({...document,entities:document.entities.flatMap(entity=>entity.id===target.id?pieces:[entity]),dimensions:document.dimensions.filter(dimension=>!retired.has(dimension.id))});
 return{document:next,selectedIds:pieces.map(piece=>piece.id),retiredDimensionIds,removedLength:target.radius*removedAngle};
}
