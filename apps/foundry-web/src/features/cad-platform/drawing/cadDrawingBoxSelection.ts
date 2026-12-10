import {cadDrawingSplineBoxIntersects} from './cadDrawingSplineSelection';
import {cadDrawingEllipseBoxIntersects} from './cadDrawingEllipseSelection';
import {cadRegionIntersectsBox} from './cadDrawingRegion';
import {cadDrawingTextQuad} from './cadDrawingText';
import {cadDrawingTextQuadDistance} from './cadDrawingTextSelection';
import {cadDrawingPathStrokeGeometry,cadDrawingPathStrokeDistance} from './cadDrawingPathStroke';
import {cadDrawingPrimitives} from './cadDrawingPrimitives';
import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcContainsAngle,cadDrawingArcPoint} from './cadDrawingArc';
type Point=CadDrawingPoint;
/** Wire geometry crossing a closed selection rectangle, without sampled circles or bbox false positives. */
export function cadDrawingBoxIntersects(entity:CadDrawingEntity,a:Point,b:Point):boolean{
 if(![...a,...b].every(Number.isFinite))return false;
 const min:Point=[Math.min(a[0],b[0]),Math.min(a[1],b[1])],max:Point=[Math.max(a[0],b[0]),Math.max(a[1],b[1])];
 if(entity.kind==='spline')return cadDrawingSplineBoxIntersects(entity,a,b);
 if(entity.kind==='ellipse')return cadDrawingEllipseBoxIntersects(entity,a,b);
 if(entity.kind==='point')return entity.position[0]>=min[0]&&entity.position[0]<=max[0]&&entity.position[1]>=min[1]&&entity.position[1]<=max[1];
 if(entity.kind==='region')return cadRegionIntersectsBox(entity,min,max);
 if(entity.kind==='text'){
  const quad=cadDrawingTextQuad(entity),corners:Point[]=[min,[min[0],max[1]],max,[max[0],min[1]]];
  return corners.some(point=>cadDrawingTextQuadDistance(quad,point)===0)||cadDrawingBoxIntersects({id:entity.id,layerId:entity.layerId,kind:'polyline',points:quad,closed:true},a,b);
 }
 if(entity.kind==='path'&&(entity.constantWidth??0)>0){
  const stroke=cadDrawingPathStrokeGeometry(entity),corners:Point[]=[min,[min[0],max[1]],max,[max[0],min[1]]];
  if(corners.some(point=>cadDrawingPathStrokeDistance(stroke,point)===0))return true;
  return stroke.boundaries.some(boundary=>cadDrawingBoxIntersects({...boundary,id:entity.id,layerId:entity.layerId},a,b));
 }
 if(entity.kind==='path'){for(const primitive of cadDrawingPrimitives(entity))if(cadDrawingBoxIntersects(primitive,a,b))return true;return false;}
 if(entity.kind==='arc'){
  const epsilon=Number.EPSILON*64*Math.max(...min.map(Math.abs),...max.map(Math.abs),...entity.center.map(Math.abs),entity.radius);
  const inside=(p:Point)=>p[0]>=min[0]-epsilon&&p[0]<=max[0]+epsilon&&p[1]>=min[1]-epsilon&&p[1]<=max[1]+epsilon;
  if(inside(cadDrawingArcPoint(entity,0))||inside(cadDrawingArcPoint(entity,1)))return true;
  for(const axis of [0,1] as const)for(const edge of [min[axis],max[axis]]){
   const delta=edge-entity.center[axis],remaining=entity.radius**2-delta**2;if(remaining < -Number.EPSILON*64*Math.max(entity.radius**2,delta**2))continue;
   for(const sign of [-1,1]){const p:Point=axis===0?[edge,entity.center[1]+sign*Math.sqrt(Math.max(0,remaining))]:[entity.center[0]+sign*Math.sqrt(Math.max(0,remaining)),edge];const angleTolerance=Number.EPSILON*32*Math.max(entity.radius,...entity.center.map(Math.abs),...p.map(Math.abs))/entity.radius;if(inside(p)&&cadDrawingArcContainsAngle(entity,Math.atan2(p[1]-entity.center[1],p[0]-entity.center[0]),angleTolerance))return true;}
  }
  return false;
 }
 if(entity.kind==='circle'){
  const [x,y]=entity.center;
  const dx=Math.max(min[0]-x,0,x-max[0]),dy=Math.max(min[1]-y,0,y-max[1]);
  const nearest=dx*dx+dy*dy,farthest=Math.max((min[0]-x)**2,(max[0]-x)**2)+Math.max((min[1]-y)**2,(max[1]-y)**2),r2=entity.radius**2;
  return nearest<=r2+Number.EPSILON*32*Math.max(r2,nearest)&&farthest>=r2-Number.EPSILON*32*Math.max(r2,farthest);
 }
 const segment=(start:Point,end:Point)=>{
  let enter=0,exit=1;
  for(const axis of [0,1] as const){
   const direction=end[axis]-start[axis];
   if(direction===0){if(start[axis]<min[axis]||start[axis]>max[axis])return false;continue;}
   const low=(min[axis]-start[axis])/direction,high=(max[axis]-start[axis])/direction;
   enter=Math.max(enter,Math.min(low,high));exit=Math.min(exit,Math.max(low,high));
   if(enter>exit)return false;
  }
  return true;
 };
 if(entity.kind==='line')return segment(entity.start,entity.end);
 for(let i=0;i<entity.points.length-(entity.closed?0:1);i++)if(segment(entity.points[i]!,entity.points[(i+1)%entity.points.length]!))return true;
 return false;
}
