import {cadCaptureViewportArrayIdentity,cadCreateViewportConstructionScope,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import type {CadViewportQueryOptions} from './cadViewportQueryWork';
import * as THREE from 'three';
import type {CadViewportLineSegments,CadViewportModel} from './cadViewportDisplayModel';
import {cadComponentMeshId} from './cadViewportComponentIds';

/** Bound only display buffers; never truncate an accepted source wire to fit. */
export const CAD_VIEWPORT_LINE_BUFFER_BYTES=64*1024*1024;
const coordinate=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Number.isFinite(Math.fround(v));
/** Validate the whole candidate before allocating or replacing any accepted scene resources. */
function* cadValidateViewportLinesSteps(model:CadViewportModel,pinMetadata=false):Generator<number,void,void>{
 let chunk=0;const pins:Array<()=>void>=pinMetadata?[cadCaptureViewportArrayIdentity(()=>[model.lineSegments])]:[];
  const lines=model.lineSegments;
  if(lines===undefined)return;
  if(!Array.isArray(lines))throw Error('Invalid CAD display line collection.');
  const declared:Set<string>|undefined=model.parameters?new Set<string>():undefined,ids=new Set<string>();
  for(const component of model.parameters?.components??[]){declared!.add(component.id);if(++chunk%1024===0)yield 1024;}
  for(const mesh of model.componentMeshes){ids.add(cadComponentMeshId(mesh.id,declared));if(++chunk%1024===0)yield 1024;}
  for(const mesh of model.bufferMeshes??[]){ids.add(mesh.id);if(++chunk%1024===0)yield 1024;}
  const bounds=model.geometry.boundsMetres;
  if(lines.length&&(!Array.isArray(bounds)||bounds.length!==6||!bounds.every(coordinate)||[0,1,2].some(axis=>bounds[axis]>bounds[axis+3])))throw Error('Invalid CAD line display bounds.');
  let bytes=0;
  for(const line of lines){
    if(++chunk%1024===0)yield 1024;
    if(!line||typeof line.id!=='string'||!line.id||ids.has(line.id)||!Array.isArray(line.vertices)||!line.vertices.length||line.vertices.length%2
      ||line.color!==undefined&&(!Number.isInteger(line.color)||line.color<0||line.color>0xffffff))throw Error('Invalid or conflicting CAD display line identity/endpoint pairs.');
    if(pinMetadata){const id=line.id,pin=cadCaptureViewportArrayIdentity(()=>[line.vertices]);pins.push(()=>{if(line.id!==id)throw Error('Invalid or conflicting CAD display line identity/endpoint pairs.');pin();});}
    ids.add(line.id);bytes+=line.vertices.length*3*Float32Array.BYTES_PER_ELEMENT;
    if(!Number.isSafeInteger(bytes)||bytes>CAD_VIEWPORT_LINE_BUFFER_BYTES)throw Error('CAD line display exceeds its buffer budget.');
    for(let i=0;i<line.vertices.length;i++){
      if(++chunk%1024===0)yield 1024;
      const point=line.vertices[i];
      if(!Array.isArray(point)||point.length!==3||!point.every(coordinate)||point.some((value,axis)=>value<bounds[axis]||value>bounds[axis+3]))throw Error('Invalid CAD line display coordinates or bounds.');
      if(i%2&&point.every((value,axis)=>value===line.vertices[i-1][axis]))throw Error('CAD display line endpoints must be distinct.');
    }
  }
 // Atomic metadata seal is O(leaves), never a second value scan.
 for(const pin of pins)pin();
}
/** @internal Shared construction steps, consumed by the collection's owner scope. */
export function* cadCreateViewportLineConstruction(part:CadViewportLineSegments):Generator<number,THREE.LineSegments,void>{
 const scope=cadCreateViewportConstructionScope();
 try{
  const positions=new Float32Array(part.vertices.length*3);
  for(let index=0;index<part.vertices.length;index++){positions.set(part.vertices[index],index*3);if((index+1)%1024===0)yield 1024;}
  const geometry=scope.geometry(new THREE.BufferGeometry());geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const material=scope.material(new THREE.LineBasicMaterial({color:part.color??0x858585,depthTest:true}));
  const line=new THREE.LineSegments(geometry,material);line.userData.componentId=part.id;scope.commit();return line;
 }finally{scope.dispose();}
}
export function cadCreateViewportLine(part:CadViewportLineSegments){return cadRunViewportConstruction(cadCreateViewportLineConstruction(part));}

export function cadValidateViewportLines(model:CadViewportModel):void{return cadRunViewportConstruction(cadValidateViewportLinesSteps(model));}
export function cadValidateViewportLinesAsync(model:CadViewportModel,options:CadViewportQueryOptions={}):Promise<void>{return cadRunViewportConstructionAsync(cadValidateViewportLinesSteps(model,true),options);}
