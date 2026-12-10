import type {CadSourceLine} from './cadModelingContracts';
type Point=readonly [number,number];
export type CadSourcePreviewHitShape={line:CadSourceLine;points:readonly Point[];closed:boolean;circle?:{center:Point;radius:number}};
function segmentDistance(point:Point,a:Point,b:Point){
 const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
 if(!length)return Math.hypot(point[0]-a[0],point[1]-a[1]);
 const t=Math.max(0,Math.min(length,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/length));
 return Math.hypot(point[0]-a[0]-dx/length*t,point[1]-a[1]-dy/length*t);
}
/** Circumference/finite-edge hit testing only, in the same source plan units as the preview. */
export function cadSourcePreviewHits(shapes:readonly CadSourcePreviewHitShape[],point:Point,tolerance:number){
 if(!point.every(Number.isFinite)||!Number.isFinite(tolerance)||tolerance<0)return [];
 const hits:Array<{line:CadSourceLine;distance:number;order:number}>=[];
 shapes.forEach((shape,order)=>{
  let distance=Infinity;
  if(shape.circle){const {center,radius}=shape.circle;distance=Math.abs(Math.hypot(point[0]-center[0],point[1]-center[1])-radius);}
  else{
   for(let i=0;i<shape.points.length-1;i++)distance=Math.min(distance,segmentDistance(point,shape.points[i]!,shape.points[i+1]!));
   if(shape.closed&&shape.points.length>2)distance=Math.min(distance,segmentDistance(point,shape.points.at(-1)!,shape.points[0]!));
  }
  if(Number.isFinite(distance)&&distance<=tolerance)hits.push({line:shape.line,distance,order});
 });
 return hits.sort((a,b)=>a.distance-b.distance||b.order-a.order).map(hit=>hit.line);
}
