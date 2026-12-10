import type {CadModelComponent} from '../modeling/cadModelingApi';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftTransformComponent,cadDraftTransformPivot,type CadDraftTransformMode,type CadDraftTransformMotion} from './cadDraftTransform';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {CadDraftTopologyError} from './cadDraftTopology';
/** Median of the existing per-object 2D origins (geometry-box centre / circle
 * centre). Every object contributes once, regardless of its vertex count. */
export function cadDraftBatchPivot(components:readonly CadModelComponent[]):CadSketchPoint{
 if(!components.length||new Set(components.map(item=>item.id)).size!==components.length)throw new CadDraftTopologyError('unsupported');
 const pivots=components.map(component=>{const path=cadDraftPath(component);if(!path)throw new CadDraftTopologyError('unsupported');return cadDraftTransformPivot(path);});
 return pivots.reduce<CadSketchPoint>((sum,point)=>[sum[0]+point[0]/pivots.length,sum[1]+point[1]/pivots.length],[0,0]);
}
/** No partial result is returned: unsupported members or any invalid candidate
 * reject the whole batch before the caller can submit native geometry. */
export function cadDraftBatchTransform(components:readonly CadModelComponent[],mode:CadDraftTransformMode,motion:CadDraftTransformMotion):CadModelComponent[]{
 cadDraftBatchPivot(components);
 return components.map(component=>{
  let candidate:CadModelComponent;try{candidate=cadDraftTransformComponent(component,mode,motion);}catch(cause){throw new CadDraftTopologyError(cause instanceof Error&&cause.message==='unsupported'?'unsupported':'edge');}
  const path=cadDraftPath(candidate);if(!path)throw new CadDraftTopologyError('unsupported');
  const invalid=cadDraftValidate(candidate)??(path.circle?path.footprint.some(point=>point.some(value=>!Number.isFinite(value)||Math.abs(value)>100000))?'bounds':null:cadSketchValidation(path.outline,path.closed));
  if(invalid)throw new CadDraftTopologyError(invalid);
  return candidate;
 });
}
