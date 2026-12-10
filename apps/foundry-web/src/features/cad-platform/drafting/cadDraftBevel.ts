import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftLocalPoint,cadDraftPath,cadDraftSupported,cadDraftValidate} from './cadDraftGeometry';

export type CadDraftBevelReason='bevel_distance'|'bevel_overlap'|'bevel_corner'|'unsupported'|'vertices'|'bounds'|'edge'|'intersections'|'area';
export class CadDraftBevelError extends Error{constructor(readonly reason:CadDraftBevelReason){super(reason);}}
export type CadDraftBevelResult={candidate:CadProfile;selectedIndices:number[];activeIndex:number};
const EPS=1e-9;
function geometryReason(reason:string):CadDraftBevelReason{return reason==='bounds'||reason==='vertices'||reason==='edge'||reason==='intersections'||reason==='area'?reason:'unsupported';}
function prepare(component:CadModelComponent,indices:readonly number[],segments:number){
 if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftBevelError('unsupported');
 const count=component.points.length,selected=new Set(indices);
 if(count<3||count>256||!selected.size||indices.some(index=>!Number.isInteger(index)||index<0||index>=count)||!Number.isInteger(segments)||segments<1||segments>32||count+selected.size*segments>256)throw new CadDraftBevelError('vertices');
 const invalid=cadDraftValidate(component);if(invalid)throw new CadDraftBevelError(geometryReason(invalid));
 const world=cadDraftPath(component)!.outline,worldInvalid=cadSketchValidation(world,true);if(worldInvalid)throw new CadDraftBevelError(worldInvalid);
 const corners=new Map<number,{u:Point;v:Point;dot:number}>();
 for(const index of selected){
  const p=world[index]!,a=world[(index+count-1)%count]!,b=world[(index+1)%count]!,before=Math.hypot(a[0]-p[0],a[1]-p[1]),after=Math.hypot(b[0]-p[0],b[1]-p[1]);
  const u:Point=[(a[0]-p[0])/before,(a[1]-p[1])/before],v:Point=[(b[0]-p[0])/after,(b[1]-p[1])/after],dot=u[0]*v[0]+u[1]*v[1];
  if(Math.abs(u[0]*v[1]-u[1]*v[0])<=Number.EPSILON*32)throw new CadDraftBevelError('bevel_corner');
  corners.set(index,{u,v,dot});
 }
 return {component,count,selected,world,corners};
}
/** Eligibility is independent of the live distance; segments defaults to the
 * single-cut budget and may be supplied by a segments control. */
export function cadDraftBevelEligibility(component:CadModelComponent,indices:readonly number[],segments=1):CadDraftBevelReason|null{
 try{prepare(component,indices,segments);return null;}catch(cause){if(cause instanceof CadDraftBevelError)return cause.reason;throw cause;}
}
/** World-distance cuts, with a minor circular arc represented by exactly the
 * requested number of straight segments. No geometry/native submission occurs. */
export function cadDraftBevel(input:CadModelComponent,indices:readonly number[],distanceMetres:number,segments=1):CadDraftBevelResult{
 const {component,count,selected,world,corners}=prepare(input,indices,segments);
 if(!Number.isFinite(distanceMetres)||distanceMetres<=0)throw new CadDraftBevelError('bevel_distance');
 for(let index=0;index<count;index++){
  const a=world[index]!,b=world[(index+1)%count]!,trim=(selected.has(index)?distanceMetres:0)+(selected.has((index+1)%count)?distanceMetres:0);
  if(trim&&Math.hypot(b[0]-a[0],b[1]-a[1])-trim<=EPS)throw new CadDraftBevelError('bevel_overlap');
 }
 const candidate=structuredClone(component),selectedIndices:number[]=[];candidate.points=[];
 for(let index=0;index<count;index++){
  if(!selected.has(index)){candidate.points.push([...component.points[index]!]);continue;}
  const p=world[index]!,{u,v,dot}=corners.get(index)!,distance=distanceMetres;
  const start:Point=[p[0]+u[0]*distance,p[1]+u[1]*distance],end:Point=[p[0]+v[0]*distance,p[1]+v[1]*distance];
  const sweep=Math.atan2(-(u[0]*v[1]-u[1]*v[0]),-dot),halfSine=Math.sin(sweep/2),chord:Point=[end[0]-start[0],end[1]-start[1]];
  // Chord-relative circle interpolation avoids subtracting an enormous centre
  // from its radius when an almost-straight corner has a tiny minor sweep.
  for(let step=0;step<=segments;step++){
   const t=step/segments,along=Math.sin((t-.5)*sweep)/(2*halfSine),across=-Math.sin(t*sweep/2)*Math.sin((1-t)*sweep/2)/halfSine;
   const point:Point=step===0?start:step===segments?end:[(start[0]+end[0])/2+chord[0]*along-chord[1]*across,(start[1]+end[1])/2+chord[1]*along+chord[0]*across];
   const local=cadDraftLocalPoint(component,point);if(!local)throw new CadDraftBevelError('unsupported');
   selectedIndices.push(candidate.points.length);candidate.points.push(local);
  }
 }
 const invalid=cadDraftValidate(candidate);if(invalid)throw new CadDraftBevelError(geometryReason(invalid));
 const worldInvalid=cadSketchValidation(cadDraftPath(candidate)!.outline,true);if(worldInvalid)throw new CadDraftBevelError(worldInvalid);
 return {candidate,selectedIndices,activeIndex:selectedIndices[0]!};
}
