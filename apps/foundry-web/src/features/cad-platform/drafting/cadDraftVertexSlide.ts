import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftPath,cadDraftLocalPoint,cadDraftValidate} from './cadDraftGeometry';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftVertexIndices,CadDraftVertexTransformError} from './cadDraftVertexSelection';
import {CadDraftTopologyError} from './cadDraftTopology';
export type CadDraftSlideOptions={side:'previous'|'next';even:boolean;clamp:boolean;edgeMode?:boolean;flipped?:boolean};
export function cadDraftSlideRails(component:CadModelComponent,indices:readonly number[],side:CadDraftSlideOptions['side']){
 const path=cadDraftPath(component),count=path?.outline.length??0,valid=cadDraftVertexIndices(indices,count);
 if(component.kind!=='profile_extrusion'||!path||cadDraftValidate(component))throw new CadDraftTopologyError('unsupported');
 if(!valid.length||valid.length!==indices.length)throw new CadDraftTopologyError('vertices');
 const selected=new Set(valid);
 return valid.map(index=>{
  const preferred=(index+(side==='next'?1:count-1))%count,other=(index+(side==='next'?count-1:1))%count;
  const target=!selected.has(preferred)?preferred:!selected.has(other)?other:null;
  if(target===null)throw new CadDraftTopologyError('vertices');
  const start=path.outline[index]!,end=path.outline[target]!,length=Math.hypot(end[0]-start[0],end[1]-start[1]);
  if(length<1e-9)throw new CadDraftTopologyError('edge');
  return {index,target,start,end,length};
 });
}
/** Slide along existing world edges. Even mode uses a world distance, otherwise
 * all selected vertices travel the same fraction of their own rail. */
export function cadDraftVertexSlide(component:CadModelComponent,indices:readonly number[],value:number,options:CadDraftSlideOptions):CadModelComponent{
 if(!Number.isFinite(value))throw new CadDraftTopologyError('coordinate');
 const rails=cadDraftSlideRails(component,indices,options.side),next=structuredClone(component);
 if(next.kind!=='profile_extrusion')throw new CadDraftTopologyError('unsupported');
 for(const rail of rails){
  const raw=options.even?(options.edgeMode&&options.flipped?1-value/rail.length:value/rail.length):value,factor=options.clamp?Math.max(0,Math.min(1,raw)):raw;
  const world:CadSketchPoint=[rail.start[0]+(rail.end[0]-rail.start[0])*factor,rail.start[1]+(rail.end[1]-rail.start[1])*factor];
  const point=cadDraftLocalPoint(component,world);if(!point)throw new CadDraftTopologyError('unsupported');
  next.points[rail.index]=point;
 }
 const invalid=cadDraftValidate(next)??cadSketchValidation(cadDraftPath(next)!.outline,true);
 if(invalid)throw new CadDraftVertexTransformError(invalid,next);
 return next;
}
