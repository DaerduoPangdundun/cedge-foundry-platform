import {cadIsViewportSurfaceOpacity,cadPinViewportSurfaceOpacity} from './cadViewportSurfaceOpacity';
import {cadCaptureViewportArrayIdentity,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import type {CadViewportQueryOptions} from './cadViewportQueryWork';
import type {CadViewportModel} from './cadViewportDisplayModel';
import {cadComponentMeshId} from './cadViewportComponentIds';
export const CAD_VIEWPORT_BUFFER_MESH_BYTES=64*1024*1024;
/** Additional outline indices only; does not enlarge the source positions/triangles budget. */
export const CAD_VIEWPORT_EDGE_BUFFER_BYTES=2*CAD_VIEWPORT_BUFFER_MESH_BYTES;
const fail=():never=>{throw Error('Invalid CAD display mesh buffers, identity, bounds or budget.');};
/** Reject subviews/shared/resizable/detached storage: transfer ownership is whole-buffer only. */
function owned(value:Float32Array|Uint16Array|Uint32Array,allowEmpty=false){
 const buffer=value.buffer;if(!(buffer instanceof ArrayBuffer)||value.byteOffset!==0||!allowEmpty&&!value.byteLength||value.byteLength!==buffer.byteLength||(buffer as ArrayBuffer&{resizable?:boolean}).resizable===true)return fail();
 try{new Uint8Array(buffer);}catch{return fail();}
}
/** Full O(N) acceptance scan before replacing renderer resources. This is not a total heap cap. */
function* cadValidateViewportBufferMeshesSteps(model:CadViewportModel,pinMetadata=false):Generator<number,void,void>{
 let chunk=0;const pins:Array<()=>void>=pinMetadata?[cadCaptureViewportArrayIdentity(()=>[model.bufferMeshes])]:[];
 const meshes=model.bufferMeshes;if(meshes===undefined)return;if(!Array.isArray(meshes))return fail();
 const declared:Set<string>|undefined=model.parameters?new Set<string>():undefined,ids=new Set<string>(),buffers=new Set<ArrayBufferLike>();
 for(const c of model.parameters?.components??[]){declared!.add(c.id);if(++chunk%1024===0)yield 1024;}
 for(const parts of [model.parts,model.componentMeshes])for(const p of parts){ids.add(cadComponentMeshId(p.id,declared));if(++chunk%1024===0)yield 1024;}
 for(const p of model.lineSegments??[]){ids.add(p.id);if(++chunk%1024===0)yield 1024;}for(const p of model.pointSets??[]){ids.add(p.id);if(++chunk%1024===0)yield 1024;}
 const bounds=model.geometry.boundsMetres;if(meshes.length&&(!Array.isArray(bounds)||bounds.length!==6||!bounds.every(Number.isFinite)||[0,1,2].some(a=>bounds[a]>bounds[a+3])))return fail();
 let bytes=0,edgeBytes=0;
 for(const mesh of meshes){
  if(++chunk%1024===0)yield 1024;
  if(!mesh||typeof mesh.id!=='string'||!mesh.id||ids.has(mesh.id)||!(mesh.positions instanceof Float32Array)||!(mesh.indices instanceof Uint16Array||mesh.indices instanceof Uint32Array)||mesh.positions.length%3||mesh.indices.length%3)return fail();if(!cadIsViewportSurfaceOpacity(mesh.surfaceOpacity))return fail();ids.add(mesh.id);
  for(const array of [mesh.positions,mesh.indices,...(mesh.normals===undefined?[]:[mesh.normals])]){if(!(array instanceof Float32Array||array instanceof Uint16Array||array instanceof Uint32Array))return fail();owned(array);if(buffers.has(array.buffer))return fail();buffers.add(array.buffer);}
  bytes+=mesh.positions.byteLength+mesh.indices.length*4;if(!Number.isSafeInteger(bytes)||bytes>CAD_VIEWPORT_BUFFER_MESH_BYTES)return fail();
  let meshPin:(()=>void)|undefined;if(pinMetadata){const opacity=cadPinViewportSurfaceOpacity(()=>mesh.surfaceOpacity),id=mesh.id,pin=cadCaptureViewportArrayIdentity(()=>[mesh.positions,mesh.indices,mesh.normals,mesh.edgeIndices],true);meshPin=()=>{if(mesh.id!==id)return fail();opacity();pin();};pins.push(meshPin);}
  const count=mesh.positions.length/3;
  for(let i=0;i<mesh.positions.length;i++){if(++chunk%1024===0){yield 1024;meshPin?.();}const v=mesh.positions[i],a=i%3;if(!Number.isFinite(v)||v<Math.fround(bounds[a])||v>Math.fround(bounds[a+3]))return fail();}
  for(const index of mesh.indices){if(++chunk%1024===0){yield 1024;meshPin?.();}if(index>=count||mesh.indices instanceof Uint16Array&&index===65535)return fail();}
  if(mesh.edgeIndices!==undefined){
   const edge=mesh.edgeIndices;
   if(!(edge instanceof Uint16Array||edge instanceof Uint32Array)||edge.constructor!==mesh.indices.constructor||edge.length%2||edge.length>mesh.indices.length*2)return fail();
   owned(edge,true);if(buffers.has(edge.buffer))return fail();buffers.add(edge.buffer);edgeBytes+=edge.byteLength;if(!Number.isSafeInteger(edgeBytes)||edgeBytes>CAD_VIEWPORT_EDGE_BUFFER_BYTES)return fail();
   for(const index of edge){if(++chunk%1024===0){yield 1024;meshPin?.();}if(index>=count||edge instanceof Uint16Array&&index===65535)return fail();}
  }
  if(mesh.normals!==undefined){if(!(mesh.normals instanceof Float32Array)||mesh.normals.length!==mesh.positions.length)return fail();for(const v of mesh.normals){if(++chunk%1024===0){yield 1024;meshPin?.();}if(!Number.isFinite(v))return fail();}}
 }
 // Atomic metadata seal is O(leaves), never a second value scan.
 for(const pin of pins)pin();
}

export function cadValidateViewportBufferMeshes(model:CadViewportModel):void{return cadRunViewportConstruction(cadValidateViewportBufferMeshesSteps(model));}
export function cadValidateViewportBufferMeshesAsync(model:CadViewportModel,options:CadViewportQueryOptions={}):Promise<void>{return cadRunViewportConstructionAsync(cadValidateViewportBufferMeshesSteps(model,true),options);}
