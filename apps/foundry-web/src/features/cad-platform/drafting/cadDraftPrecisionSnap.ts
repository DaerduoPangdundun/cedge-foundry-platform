import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftSnapPath} from './cadDraftSnapTargets';

export type CadDraftPrecisionTarget={point:CadSketchPoint;kind:'perpendicular'|'tangent'};
/** Construction points depend on the last accepted drawing point, never the grid or display mesh. */
export function cadDraftPrecisionSnapTargets(paths:readonly CadDraftSnapPath[],pointer:CadSketchPoint,tolerance:number,origin:CadSketchPoint):CadDraftPrecisionTarget[]{
 const valid=(point:CadSketchPoint)=>point.length===2&&point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000);
 if(!valid(pointer)||!valid(origin)||!Number.isFinite(tolerance)||tolerance<0)return [];
 const targets:CadDraftPrecisionTarget[]=[];
 function add(point:CadSketchPoint,kind:CadDraftPrecisionTarget['kind']){
  if(valid(point)&&Math.hypot(point[0]-pointer[0],point[1]-pointer[1])<=tolerance&&Math.hypot(point[0]-origin[0],point[1]-origin[1])>1e-9)targets.push({point,kind});
 }
 for(const path of paths){
  for(const boundary of [path,...(path.openings??[]).map(opening=>({outline:opening.outline,closed:true}))]){
   const count=boundary.closed?boundary.outline.length:boundary.outline.length-1;
   for(let i=0;i<count;i++){
    const a=boundary.outline[i]!,b=boundary.outline[(i+1)%boundary.outline.length]!;
    if(!valid(a)||!valid(b))continue;
    const dx=b[0]-a[0],dy=b[1]-a[1],length2=dx*dx+dy*dy;
    if(!length2)continue;
    const t=((origin[0]-a[0])*dx+(origin[1]-a[1])*dy)/length2;
    // A perpendicular to an extension is not a hit on the actual finite edge.
    if(t>=0&&t<=1)add([a[0]+t*dx,a[1]+t*dy],'perpendicular');
   }
  }
  const circle=path.circle;
  if(!circle||!valid(circle.center)||!Number.isFinite(circle.radius)||circle.radius<=0)continue;
  const dx=origin[0]-circle.center[0],dy=origin[1]-circle.center[1],distance=Math.hypot(dx,dy),r=circle.radius;
  // A circle's normal passes through its centre. Both radial feet are valid,
  // including from an interior origin; the pointer chooses the intended side.
  // At the centre the normal is not unique, so there is no perpendicular target.
  if(distance===0)continue;
  const ux=dx/distance,uy=dy/distance;
  for(const sign of [-1,1])add([circle.center[0]+sign*r*ux,circle.center[1]+sign*r*uy],'perpendicular');
  if(distance<=r)continue;
  const along=r*(r/distance),across=r*Math.sqrt((1-r/distance)*(1+r/distance));
  for(const sign of [-1,1])add([circle.center[0]+along*ux-sign*across*uy,circle.center[1]+along*uy+sign*across*ux],'tangent');
 }
 return targets.sort((a,b)=>Math.hypot(a.point[0]-pointer[0],a.point[1]-pointer[1])-Math.hypot(b.point[0]-pointer[0],b.point[1]-pointer[1]));
}
