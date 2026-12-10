import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftDistanceToSegment,cadDraftInside,cadDraftLocalPoint,cadDraftPath,cadDraftSupported,cadDraftValidate} from './cadDraftGeometry';

export type CadDraftExtrudeReason='unsupported'|'vertices'|'no_edges'|'non_contiguous'|'full_ring'|'inward'|'bounds'|'edge'|'intersections'|'area';
export class CadDraftExtrudeError extends Error{constructor(readonly reason:CadDraftExtrudeReason){super(reason);}}
export type CadDraftExtrudeResult={candidate:CadProfile;selectedIndices:number[];activeIndex:number};
const EPS=1e-9;
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
const difference=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]];
const area=(points:readonly Point[])=>{const origin=points[0]!;return points.reduce((sum,a,i)=>sum+cross(difference(a,origin),difference(points[(i+1)%points.length]!,origin))/2,0);};
const contained=(point:Point,polygon:Point[])=>polygon.some((a,i)=>cadDraftDistanceToSegment(point,a,polygon[(i+1)%polygon.length]!)<=EPS)||cadDraftInside(point,polygon);

/** Split every original edge at its intersections with the candidate boundary.
 * Inclusion of every resulting interval proves the original boundary is retained,
 * including concave chains where testing vertices alone would miss a cut. Both
 * rings are already validated as simple polygons before this check. */
function retainsRegion(original:Point[],candidate:Point[]){
  for(let i=0;i<original.length;i++){
    const a=original[i]!,b=original[(i+1)%original.length]!,r=difference(b,a),lengthSquared=r[0]**2+r[1]**2,parameters=[0,1];
    for(let j=0;j<candidate.length;j++){
      const c=candidate[j]!,d=candidate[(j+1)%candidate.length]!,s=difference(d,c),q=difference(c,a),denominator=cross(r,s);
      const tolerance=Number.EPSILON*32*(Math.abs(r[0]*s[1])+Math.abs(r[1]*s[0]));
      if(Math.abs(denominator)>tolerance){
        const t=cross(q,s)/denominator,u=cross(q,r)/denominator;
        if(t>=0&&t<=1&&u>=0&&u<=1)parameters.push(t);
      }else if(Math.abs(cross(q,r))<=EPS*Math.sqrt(lengthSquared)){
        for(const p of [c,d]){const v=difference(p,a),t=(v[0]*r[0]+v[1]*r[1])/lengthSquared;if(t>0&&t<1)parameters.push(t);}
      }
    }
    parameters.sort((x,y)=>x-y);
    for(let k=0;k<parameters.length;k++){
      const t=parameters[k]!;
      if(!contained([a[0]+r[0]*t,a[1]+r[1]*t],candidate))return false;
      if(k){const middle=(parameters[k-1]!+t)/2;if(!contained([a[0]+r[0]*middle,a[1]+r[1]*middle],candidate))return false;}
    }
  }
  return true;
}

/** Expand one contiguous, non-full boundary chain. Coordinates remain local and
 * the accepted source object is untouched; submission/history belong to caller. */
function prepare(component:CadModelComponent,indices:readonly number[]){
  if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftExtrudeError('unsupported');
  const count=component.points.length,selected=new Set(indices);
  if(count<3||count>256||indices.some(index=>!Number.isInteger(index)||index<0||index>=count))throw new CadDraftExtrudeError('vertices');
  if(selected.size<2)throw new CadDraftExtrudeError('no_edges');
  if(selected.size===count)throw new CadDraftExtrudeError('full_ring');
  const starts=[...selected].filter(index=>!selected.has((index+count-1)%count));
  if(starts.length!==1)throw new CadDraftExtrudeError('non_contiguous');
  if(count+2>256)throw new CadDraftExtrudeError('vertices');
  const originalInvalid=cadDraftValidate(component);
  if(originalInvalid)throw new CadDraftExtrudeError(originalInvalid==='bounds'||originalInvalid==='vertices'||originalInvalid==='edge'||originalInvalid==='intersections'||originalInvalid==='area'?originalInvalid:'unsupported');
  const world=cadDraftPath(component)!.outline,worldInvalid=cadSketchValidation(world,true);
  if(worldInvalid)throw new CadDraftExtrudeError(worldInvalid);
  const start=starts[0]!,chain:number[]=[];
  for(let i=start;selected.has(i);i=(i+1)%count)chain.push(i);
  if(chain.length!==selected.size)throw new CadDraftExtrudeError('non_contiguous');
  return {component,count,world,start,chain};
}
export function cadDraftExtrudeEligibility(component:CadModelComponent,indices:readonly number[]):CadDraftExtrudeReason|null{
  try{prepare(component,indices);return null;}catch(cause){if(cause instanceof CadDraftExtrudeError)return cause.reason;throw cause;}
}
function prepareEdges(component:CadModelComponent,indices:readonly number[]){
  if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftExtrudeError('unsupported');
  const count=component.points.length,edges=new Set(indices);
  if(count<3||count>256||indices.some(index=>!Number.isInteger(index)||index<0||index>=count))throw new CadDraftExtrudeError('vertices');
  if(!edges.size)throw new CadDraftExtrudeError('no_edges');
  if(edges.size===count)throw new CadDraftExtrudeError('full_ring');
  const starts=[...edges].filter(index=>!edges.has((index+count-1)%count));
  if(starts.length!==1)throw new CadDraftExtrudeError('non_contiguous');
  if(count+2>256)throw new CadDraftExtrudeError('vertices');
  const start=starts[0]!,chain=[start];let index=start;
  while(edges.has(index)){index=(index+1)%count;chain.push(index);}
  if(chain.length!==edges.size+1)throw new CadDraftExtrudeError('non_contiguous');
  const invalid=cadDraftValidate(component);if(invalid)throw new CadDraftExtrudeError(invalid==='bounds'||invalid==='vertices'||invalid==='edge'||invalid==='intersections'||invalid==='area'?invalid:'unsupported');
  const world=cadDraftPath(component)!.outline,worldInvalid=cadSketchValidation(world,true);if(worldInvalid)throw new CadDraftExtrudeError(worldInvalid);
  return {component,count,world,start,chain};
}
export function cadDraftExtrudeEdgesEligibility(component:CadModelComponent,indices:readonly number[]):CadDraftExtrudeReason|null{
  try{prepareEdges(component,indices);return null;}catch(cause){if(cause instanceof CadDraftExtrudeError)return cause.reason;throw cause;}
}
export function cadDraftExtrudeEdges(component:CadModelComponent,indices:readonly number[],deltaWorld:Point):CadDraftExtrudeResult&{selectedEdges:number[];activeEdge:number}{
  const prepared=prepareEdges(component,indices),result=expand(prepared,deltaWorld),selectedEdges=prepared.chain.slice(1).map((_,index)=>index+1);
  return {...result,selectedEdges,activeEdge:selectedEdges[0]!};
}
export function cadDraftExtrude(componentInput:CadModelComponent,indices:readonly number[],deltaWorld:Point):CadDraftExtrudeResult{
  return expand(prepare(componentInput,indices),deltaWorld);
}
function expand({component,count,world,start,chain}:ReturnType<typeof prepare>,deltaWorld:Point):CadDraftExtrudeResult{
  if(deltaWorld.length!==2||!deltaWorld.every(Number.isFinite))throw new CadDraftExtrudeError('bounds');
  if(Math.hypot(...deltaWorld)<=EPS)throw new CadDraftExtrudeError('edge');
  const local=cadDraftLocalPoint(component,[world[0]![0]+deltaWorld[0],world[0]![1]+deltaWorld[1]]);
  if(!local)throw new CadDraftExtrudeError('unsupported');
  const delta=difference(local,component.points[0]!);
  const end=chain.at(-1)!,candidate=structuredClone(component);
  candidate.points=[[...component.points[start]!],...chain.map((index):Point=>[component.points[index]![0]+delta[0],component.points[index]![1]+delta[1]]),[...component.points[end]!]];
  for(let i=(end+1)%count;i!==start;i=(i+1)%count)candidate.points.push([...component.points[i]!]);
  const invalid=cadDraftValidate(candidate);
  if(invalid)throw new CadDraftExtrudeError(invalid==='bounds'||invalid==='vertices'||invalid==='edge'||invalid==='intersections'||invalid==='area'?invalid:'unsupported');
  const nextWorld=cadDraftPath(candidate)!.outline,nextInvalid=cadSketchValidation(nextWorld,true);
  if(nextInvalid)throw new CadDraftExtrudeError(nextInvalid);
  if(Math.abs(area(nextWorld))<=Math.abs(area(world))+EPS*EPS||!retainsRegion(world,nextWorld))throw new CadDraftExtrudeError('inward');
  const selectedIndices=chain.map((_,index)=>index+1);
  return {candidate,selectedIndices,activeIndex:selectedIndices[0]!};
}
