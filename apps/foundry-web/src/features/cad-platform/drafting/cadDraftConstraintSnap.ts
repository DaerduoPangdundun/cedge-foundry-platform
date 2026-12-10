import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftSnapPath,CadDraftSnapTarget} from './cadDraftSnapTargets';

/** Intersect the active infinite drawing constraint with finite source edges.
 * Circles remain analytic; display tessellation never supplies snap positions. */
export function cadDraftConstraintSnapTargets(paths:readonly CadDraftSnapPath[],pointer:CadSketchPoint,tolerance:number,origin:CadSketchPoint,direction:CadSketchPoint):CadDraftSnapTarget[]{
 const finite=(point:CadSketchPoint)=>point.every(Number.isFinite);
 if(![pointer,origin,direction].every(finite)||!Number.isFinite(tolerance)||tolerance<0)return [];
 const length=Math.hypot(...direction);if(!Number.isFinite(length)||length===0)return [];
 const x=direction[0]/length,y=direction[1]/length,targets:CadDraftSnapTarget[]=[],seen=new Set<string>();
 const add=(point:CadSketchPoint)=>{
  if(!finite(point)||point.some(value=>Math.abs(value)>100000)||Math.hypot(point[0]-pointer[0],point[1]-pointer[1])>tolerance)return;
  const key=point.join(',');if(seen.has(key))return;seen.add(key);targets.push({point,kind:'edge'});
 };
 for(const path of paths){
  const circle=path.circle;
  if(circle&&finite(circle.center)&&Number.isFinite(circle.radius)&&circle.radius>0){
   const dx=circle.center[0]-origin[0],dy=circle.center[1]-origin[1];
   const along=dx*x+dy*y,perpendicular=dx*y-dy*x;
   const radius2=circle.radius**2,distance2=perpendicular**2,gap=radius2-distance2;
   if(gap>=-Number.EPSILON*32*Math.max(radius2,distance2)){
    const delta=Math.sqrt(Math.max(0,gap));
    for(const t of [along-delta,along+delta])add([origin[0]+x*t,origin[1]+y*t]);
   }
  }
  for(const outline of [{points:path.outline,closed:path.closed},...(path.openings??[]).map(opening=>({points:opening.outline,closed:true}))]){
   for(let index=0;index<outline.points.length-(outline.closed?0:1);index++){
    const a=outline.points[index]!,b=outline.points[(index+1)%outline.points.length]!;
    if(!finite(a)||!finite(b))continue;
    const sx=b[0]-a[0],sy=b[1]-a[1],det=x*sy-y*sx;
    if(Math.abs(det)<=Number.EPSILON*32*Math.hypot(sx,sy))continue;
    const dx=a[0]-origin[0],dy=a[1]-origin[1],u=(dx*y-dy*x)/det;
    if(u<0||u>1)continue;
    const t=(dx*sy-dy*sx)/det;
    add([origin[0]+x*t,origin[1]+y*t]);
   }
  }
 }
 return targets.sort((a,b)=>Math.hypot(a.point[0]-pointer[0],a.point[1]-pointer[1])-Math.hypot(b.point[0]-pointer[0],b.point[1]-pointer[1]));
}
