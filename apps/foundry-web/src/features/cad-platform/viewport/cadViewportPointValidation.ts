import {cadCaptureViewportArrayIdentity,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import type {CadViewportQueryOptions} from './cadViewportQueryWork';
import type {CadViewportModel} from './cadViewportDisplayModel';
import {cadComponentMeshId} from './cadViewportComponentIds';

/** Position buffers only, not a total JS/renderer heap guarantee. Never truncate points. */
export const CAD_VIEWPORT_POINT_BUFFER_BYTES=64*1024*1024;
const coordinate=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&Number.isFinite(Math.fround(value));
/** Pure validation shared by source workers and the viewport; no THREE runtime dependency. */
function* cadValidateViewportPointsSteps(model:CadViewportModel,pinMetadata=false):Generator<number,void,void>{
 let chunk=0;const pins:Array<()=>void>=pinMetadata?[cadCaptureViewportArrayIdentity(()=>[model.pointSets])]:[];
 const points=model.pointSets;if(points===undefined)return;
 if(!Array.isArray(points))throw Error('Invalid CAD display point collection.');
 const declared:Set<string>|undefined=model.parameters?new Set<string>():undefined,ids=new Set<string>();
 for(const component of model.parameters?.components??[]){declared!.add(component.id);if(++chunk%1024===0)yield 1024;}
 for(const meshes of [model.parts,model.componentMeshes])for(const mesh of meshes){ids.add(cadComponentMeshId(mesh.id,declared));if(++chunk%1024===0)yield 1024;}
 for(const mesh of model.bufferMeshes??[]){ids.add(mesh.id);if(++chunk%1024===0)yield 1024;}
 for(const line of model.lineSegments??[]){ids.add(line.id);if(++chunk%1024===0)yield 1024;}
 const bounds=model.geometry.boundsMetres;
 if(points.length&&(!Array.isArray(bounds)||bounds.length!==6||!bounds.every(coordinate)||[0,1,2].some(axis=>bounds[axis]>bounds[axis+3])))throw Error('Invalid CAD point display bounds.');
 let bytes=0;
 for(const part of points){
  if(++chunk%1024===0)yield 1024;
  if(!part||typeof part.id!=='string'||!part.id||ids.has(part.id)||!Array.isArray(part.vertices)||!part.vertices.length||part.color!==undefined&&(!Number.isInteger(part.color)||part.color<0||part.color>0xffffff))throw Error('Invalid or conflicting CAD display point identity/positions.');
  if(pinMetadata){const id=part.id,pin=cadCaptureViewportArrayIdentity(()=>[part.vertices]);pins.push(()=>{if(part.id!==id)throw Error('Invalid or conflicting CAD display point identity/positions.');pin();});}
  ids.add(part.id);bytes+=part.vertices.length*3*Float32Array.BYTES_PER_ELEMENT;
  if(!Number.isSafeInteger(bytes)||bytes>CAD_VIEWPORT_POINT_BUFFER_BYTES)throw Error('CAD point display exceeds its buffer budget.');
  for(const point of part.vertices){if(++chunk%1024===0)yield 1024;if(!Array.isArray(point)||point.length!==3||!point.every(coordinate)||point.some((value,axis)=>value<bounds[axis]||value>bounds[axis+3]))throw Error('Invalid CAD point display coordinates or bounds.');}
 }
 // Atomic metadata seal is O(leaves), never a second value scan.
 for(const pin of pins)pin();
}

export function cadValidateViewportPoints(model:CadViewportModel):void{return cadRunViewportConstruction(cadValidateViewportPointsSteps(model));}
export function cadValidateViewportPointsAsync(model:CadViewportModel,options:CadViewportQueryOptions={}):Promise<void>{return cadRunViewportConstructionAsync(cadValidateViewportPointsSteps(model,true),options);}
