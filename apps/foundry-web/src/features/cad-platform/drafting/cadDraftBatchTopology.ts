import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftSupported,cadDraftValidate} from './cadDraftGeometry';

export type CadDraftBatchTopologyAction='subdivide'|'remove';
export type CadDraftBatchTopologyReason='unsupported'|'vertices'|'no_edges'|'bounds'|'edge'|'intersections'|'area';
export class CadDraftBatchTopologyError extends Error {
  constructor(readonly reason:CadDraftBatchTopologyReason){super(reason);}
}
export type CadDraftBatchTopologyResult={candidate:CadProfile;selectedIndices:number[];activeIndex:number};
export type CadDraftEdgeSubdivisionResult=CadDraftBatchTopologyResult&{selectedEdges:number[];activeEdge:number};

/** Explicit edges never round-trip through their vertex union: opposite edges of
 * a quad select all vertices, but must still subdivide only those two original edges. */
export function cadDraftSubdivideEdges(component:CadModelComponent,indices:readonly number[],cuts=1):CadDraftEdgeSubdivisionResult{
  if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftBatchTopologyError('unsupported');
  const count=component.points.length,edges=new Set(indices);
  if(count<3||count>256||indices.some(index=>!Number.isInteger(index)||index<0||index>=count))throw new CadDraftBatchTopologyError('vertices');
  if(!edges.size)throw new CadDraftBatchTopologyError('no_edges');
  if(!Number.isInteger(cuts)||cuts<1||cuts>32||count+edges.size*cuts>256)throw new CadDraftBatchTopologyError('vertices');
  const candidate=structuredClone(component),selectedIndices:number[]=[],selectedEdges:number[]=[];candidate.points=[];
  for(let index=0;index<count;index++){
    const a=component.points[index]!,b=component.points[(index+1)%count]!,start=candidate.points.length;candidate.points.push([...a]);
    if(edges.has(index)){selectedEdges.push(start);for(let cut=1;cut<=cuts;cut++){const t=cut/(cuts+1);selectedIndices.push(candidate.points.length);selectedEdges.push(candidate.points.length);candidate.points.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
  }
  const invalid=cadDraftValidate(candidate);
  if(invalid)throw new CadDraftBatchTopologyError(invalid==='bounds'||invalid==='vertices'||invalid==='edge'||invalid==='intersections'||invalid==='area'?invalid:'unsupported');
  const worldInvalid=cadSketchValidation(cadDraftPath(candidate)!.outline,true);if(worldInvalid)throw new CadDraftBatchTopologyError(worldInvalid);
  return {candidate,selectedIndices,activeIndex:selectedIndices[0]!,selectedEdges,activeEdge:selectedEdges[0]!};
}

/** Indices always refer to the original closed ring. The caller owns confirmation,
 * native submission and history; this helper never mutates the accepted component.
 * Single-vertex following-edge selection is opt-in for the existing editor gesture. */
export function cadDraftBatchTopologyEdit(component:CadModelComponent,indices:readonly number[],action:CadDraftBatchTopologyAction,
  options:{singleVertexFollowingEdge?:boolean;cuts?:number}={}):CadDraftBatchTopologyResult {
  if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftBatchTopologyError('unsupported');
  const count=component.points.length,selected=new Set(indices);
  if(count<3||count>256||selected.size===0||indices.some(index=>!Number.isInteger(index)||index<0||index>=count))throw new CadDraftBatchTopologyError('vertices');
  const candidate=structuredClone(component),selectedIndices:number[]=[];
  if(action==='subdivide'){
    const edges=new Set<number>();
    for(let index=0;index<count;index++)if(selected.has(index)&&selected.has((index+1)%count))edges.add(index);
    if(selected.size===1&&options.singleVertexFollowingEdge)edges.add([...selected][0]!);
    if(edges.size===0)throw new CadDraftBatchTopologyError('no_edges');
    const {candidate,selectedIndices,activeIndex}=cadDraftSubdivideEdges(component,[...edges],options.cuts??1);
    return {candidate,selectedIndices,activeIndex};
  }else if(action==='remove'){
    if(count-selected.size<3)throw new CadDraftBatchTopologyError('vertices');
    candidate.points=component.points.filter((_,index)=>!selected.has(index)).map(point=>[...point]);
    // Focus the first surviving successor after the lowest removed index, wrapping
    // around the ring. This is deterministic regardless of selection click order.
    const first=Math.min(...selected),survivors=component.points.map((_,index)=>index).filter(index=>!selected.has(index));
    const successor=survivors.find(index=>index>first)??survivors[0]!;
    selectedIndices.push(survivors.indexOf(successor));
  }else throw new CadDraftBatchTopologyError('unsupported');
  const invalid=cadDraftValidate(candidate);
  if(invalid){
    const reason:CadDraftBatchTopologyReason=invalid==='bounds'||invalid==='vertices'||invalid==='edge'||invalid==='intersections'||invalid==='area'?invalid:'unsupported';
    throw new CadDraftBatchTopologyError(reason);
  }
  const path=cadDraftPath(candidate);if(!path)throw new CadDraftBatchTopologyError('unsupported');
  const worldInvalid=cadSketchValidation(path.outline,true);if(worldInvalid)throw new CadDraftBatchTopologyError(worldInvalid);
  return {candidate,selectedIndices,activeIndex:selectedIndices[0]!};
}
