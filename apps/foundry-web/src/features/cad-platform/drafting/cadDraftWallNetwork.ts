import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadTransformMatrix} from '../modeling/cadObjectTransform';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';

/** Cheap eligibility only. Closed faces are computed on explicit preview request. */
export function cadDraftWallNetwork(components:readonly CadModelComponent[]){
 if(components.length<3||components.length>100)return;
 const edges:[CadSketchPoint,CadSketchPoint][]=[],footprints:CadSketchPoint[][]=[];
 let elevation:number|undefined;
 for(const component of components){
  if(component.kind!=='wall'||cadDraftValidate(component))return;
  const matrix=cadTransformMatrix(component.transform).elements;
  const z=(point:CadSketchPoint)=>matrix[2]!*point[0]+matrix[6]!*point[1]+matrix[10]!*component.base+matrix[14]!;
  const base=z(component.start);
  if(matrix[10]!<=0||!Number.isFinite(base)||Math.abs(z(component.end)-base)>1e-8||elevation!==undefined&&Math.abs(base-elevation)>1e-8)return;
  elevation=base;
  const path=cadDraftPath(component);if(!path||path.outline.length!==2||path.footprint.length!==4||cadSketchValidation(path.outline,false)||cadSketchValidation(path.footprint))return;
  edges.push([path.outline[0]!,path.outline[1]!]);footprints.push(path.footprint);
 }
 return {edges,footprints,elevation:elevation!};
}
