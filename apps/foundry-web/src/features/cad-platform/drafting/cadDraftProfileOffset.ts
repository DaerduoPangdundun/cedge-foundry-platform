import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftLocalPoint,cadDraftPath,cadDraftValidate} from './cadDraftGeometry';

export class CadDraftProfileOffsetError extends Error{}
const fail=():never=>{throw new CadDraftProfileOffsetError('Offset collapses, crosses or exceeds the supported closed outline.');};
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
/** Mitered world-distance boundary edit. Retains one closed profile, its height and transform; never invents border faces or holes. */
export function cadDraftProfileOffset(component:CadModelComponent,distance:number):CadProfile{
 if(component.kind!=='profile_extrusion'||cadDraftValidate(component)||!Number.isFinite(distance)||distance===0)fail();
 const source=component as CadProfile,world=cadDraftPath(source)?.outline;if(!world||cadSketchValidation(world,true))fail();
 const points=world!,count=points.length,origin=points[0]!;
 const signed=points.reduce((sum,p,i)=>{const q=points[(i+1)%count]!;return sum+cross([p[0]-origin[0],p[1]-origin[1]],[q[0]-origin[0],q[1]-origin[1]]);},0),orientation=Math.sign(signed);
 if(!orientation)fail();
 const edges=points.map((p,i)=>{const q=points[(i+1)%count]!,length=Math.hypot(q[0]-p[0],q[1]-p[1]);return [(q[0]-p[0])/length,(q[1]-p[1])/length] as Point;});
 const shifted=points.map((p,i):Point=>{
  const before=edges[(i+count-1)%count]!,after=edges[i]!,denominator=1+before[0]*after[0]+before[1]*after[1];
  if(denominator<=1e-12)fail();
  return [p[0]-orientation*distance*(before[1]+after[1])/denominator,p[1]+orientation*distance*(before[0]+after[0])/denominator];
 });
 if(cadSketchValidation(shifted,true))fail();
 for(let i=0;i<count;i++){
  const a=shifted[i]!,b=shifted[(i+1)%count]!,edge=edges[i]!;
  if((b[0]-a[0])*edge[0]+(b[1]-a[1])*edge[1]<=1e-9)fail();
 }
 const next=structuredClone(source);next.points=shifted.map(point=>cadDraftLocalPoint(source,point)??fail());
 if(cadDraftValidate(next))fail();
 return next;
}
