import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import type {CadViewportBufferMesh} from '../viewport/cadViewportDisplayModel';
import {cadMeshGeometry} from '../viewport/cadViewportMeshGeometry';
import {cadValidateViewportBufferMeshes} from '../viewport/cadViewportBufferValidation';
import {CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES,CAD_SOURCE_DISPLAY_TRANSFER_BYTES} from './cadSourceDisplayTransport';

const failure=():never=>{throw Error('The source mesh cannot retain its transferable display geometry.');};
/** Only canonical source-builder output: aggregate/component tuples share every
 * part reference. This does not merge arbitrary modeling roles or mutate input. */
export function cadPackSourceDisplay(result:CadSourceDisplayResult):{result:CadSourceDisplayResult;transfer:ArrayBuffer[]}{
 const model=result.model;if(!model)return {result,transfer:[]};
 if(model.bufferMeshes!==undefined||model.parts.length!==model.componentMeshes.length||model.parts.length!==result.summary.meshes||model.parts.some((part,i)=>part!==model.componentMeshes[i]))return failure();
 let conservative=0;const ids=new Set<string>();
 for(const mesh of model.parts){
  if(typeof mesh.id!=='string'||!mesh.id||ids.has(mesh.id)||!mesh.vertices.length||!mesh.triangles.length)return failure();ids.add(mesh.id);
  conservative+=mesh.vertices.length*12+mesh.triangles.length*12;
 }
 for(const line of model.lineSegments??[])conservative+=line.vertices.length*12;
 for(const point of model.pointSets??[])conservative+=point.vertices.length*12;
 if(!Number.isSafeInteger(conservative)||conservative>CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES)return failure();
 for(const mesh of model.parts){
  for(const vertex of mesh.vertices)if(vertex.length!==3||!vertex.every(value=>Number.isFinite(value)&&Number.isFinite(Math.fround(value))))return failure();
  for(const face of mesh.triangles)if(face.length!==3||!face.every(index=>Number.isSafeInteger(index)&&index>=0&&index<mesh.vertices.length))return failure();
 }
 const meshes:CadViewportBufferMesh[]=[],buffers=new Set<ArrayBuffer>();let transferBytes=0;
 for(const mesh of model.parts){
  const geometry=cadMeshGeometry(mesh);
  try{
   const positions=geometry.getAttribute('position').array,indices=geometry.index?.array,normals=geometry.getAttribute('normal').array;
   if(!(positions instanceof Float32Array)||!(indices instanceof Uint16Array||indices instanceof Uint32Array)||!(normals instanceof Float32Array))return failure();
   for(const array of [positions,indices,normals]){
    const buffer=array.buffer;
    if(!(buffer instanceof ArrayBuffer)||array.byteOffset!==0||array.byteLength!==buffer.byteLength||!array.byteLength||(buffer as ArrayBuffer&{resizable?:boolean}).resizable===true||buffers.has(buffer))return failure();
    buffers.add(buffer);transferBytes+=buffer.byteLength;
   }
   if(transferBytes>CAD_SOURCE_DISPLAY_TRANSFER_BYTES)return failure();
   meshes.push({id:mesh.id,positions,indices,normals});
  }finally{geometry.dispose();}
 }
 const packed:CadSourceDisplayResult={...result,model:{...model,parts:[],componentMeshes:[],...(meshes.length?{bufferMeshes:meshes}:{})}};
 cadValidateViewportBufferMeshes(packed.model!);
 return {result:packed,transfer:[...buffers]};
}
