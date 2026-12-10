import type {CadModelComponent} from '../modeling/cadModelingApi';
import {cadDraftLocalPoint,cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftTransformMatrix,type CadDraftTransformMode,type CadDraftTransformMotion} from './cadDraftTransform';
import {Vector3} from 'three';
import {CadDraftTopologyError} from './cadDraftTopology';
import {cadDraftSelectionCentre,CadDraftPivotError} from './cadDraftPivot';
/** The rejected candidate is inspection-only; callers still receive an error. */
export class CadDraftVertexTransformError extends CadDraftTopologyError{
 constructor(reason:ConstructorParameters<typeof CadDraftTopologyError>[0],readonly candidate:CadModelComponent){super(reason);}
}
export function cadDraftVertexIndices(values:readonly number[],count:number){return [...new Set(values)].filter(index=>Number.isInteger(index)&&index>=0&&index<count).sort((a,b)=>a-b);}
export function cadDraftMergeVertices(previous:readonly number[],hits:readonly number[],mode:'replace'|'add'|'subtract',count:number){return cadDraftVertexIndices(mode==='replace'?hits:mode==='add'?[...previous,...hits]:previous.filter(index=>!hits.includes(index)),count);}
export function cadDraftVertexBox(points:readonly CadSketchPoint[],a:CadSketchPoint,b:CadSketchPoint){return points.flatMap(([x,y],index)=>x>=Math.min(a[0],b[0])&&x<=Math.max(a[0],b[0])&&y>=Math.min(a[1],b[1])&&y<=Math.max(a[1],b[1])?[index]:[]);}
export function cadDraftVertexPivot(component:CadModelComponent,indices:readonly number[]):CadSketchPoint{
 try{return cadDraftSelectionCentre({components:[component],vertexIndices:indices});}catch(cause){if(cause instanceof CadDraftPivotError)throw new CadDraftTopologyError(cause.reason);throw cause;}
}
/** Transform the selected points in world XY, then invert the unchanged original
 * component matrix. Unselected local coordinates and extrusion are untouched. */
export function cadDraftTransformVertices(component:CadModelComponent,indices:readonly number[],mode:CadDraftTransformMode,motion:CadDraftTransformMotion,options:{allowSingleVertex?:boolean}={}):CadModelComponent{
 cadDraftVertexPivot(component,indices);
 const path=cadDraftPath(component),valid=cadDraftVertexIndices(indices,path?.outline.length??0);
 if(component.kind!=='profile_extrusion'||!path)throw new CadDraftTopologyError('unsupported');
 if(!valid.length||valid.length!==indices.length||mode!=='translate'&&valid.length<2&&!options.allowSingleVertex)throw new CadDraftTopologyError('vertices');
 if(!motion.pivot||motion.pivot.length!==2||!Number.isFinite(motion.pivot[0])||!Number.isFinite(motion.pivot[1])||motion.pivot.some(value=>Math.abs(value)>100000))throw new CadDraftTopologyError('bounds');
 const operation=cadDraftTransformMatrix(mode,motion,true);
 const next=structuredClone(component);
 for(const index of valid){const source=path.outline[index]!,world=new Vector3(source[0],source[1],0).applyMatrix4(operation),point=cadDraftLocalPoint(component,[world.x,world.y]);if(!point)throw new CadDraftTopologyError('unsupported');next.points[index]=point;}
 const invalid=cadDraftValidate(next)??cadSketchValidation(cadDraftPath(next)!.outline,true);if(invalid)throw new CadDraftVertexTransformError(invalid,next);
 return next;
}
