import {cadHasSourceOpacityFields,cadSourceOpacityError,cadIsSourceOpacityResultShape,type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import {cadValidateViewportBufferMeshes} from '../viewport/cadViewportBufferValidation';
import {CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES,CAD_SOURCE_DISPLAY_TRANSFER_BYTES} from './cadSourceDisplayTransport';

const fail=():never=>{throw Error('Invalid canonical source display transfer.');};
/** Transfer already built typed source output as-is. Never materialize tuples,
 * merge display roles, construct geometry or fall back to the legacy packer. */
export function cadPrepareSourceDisplayTransfer(result:CadSourceDisplayResult,sourceOpacity?:CadSourceOpacityWorkerContext):{result:CadSourceDisplayResult;transfer:ArrayBuffer[]}{
 if(!cadIsSourceOpacityResultShape(result,sourceOpacity)){if(sourceOpacity||cadHasSourceOpacityFields(result))throw cadSourceOpacityError();return fail();}
 const summary=result?.summary;if(!summary||!(result.entities instanceof Map))return fail();
 const counts=[summary.meshes,summary.lineParts,summary.pointParts??0,summary.representedLeaves];
 if(!counts.every(value=>Number.isSafeInteger(value)&&value>=0)||summary.representedLeaves!==counts[0]!+counts[1]!+counts[2]!||result.entities.size!==summary.representedLeaves)return fail();
 const model=result.model;if(model===null){if(summary.representedLeaves!==0)return fail();return {result,transfer:[]};}
 if(!model||!Array.isArray(model.parts)||model.parts.length||!Array.isArray(model.componentMeshes)||model.componentMeshes.length)return fail();
 if(model.bufferMeshes!==undefined&&!Array.isArray(model.bufferMeshes)||model.lineSegments!==undefined&&!Array.isArray(model.lineSegments)||model.pointSets!==undefined&&!Array.isArray(model.pointSets))return fail();
 const meshes=model.bufferMeshes??[],lines=model.lineSegments??[],points=model.pointSets??[];
 if(!Array.isArray(meshes)||!Array.isArray(lines)||!Array.isArray(points)||meshes.length!==summary.meshes||lines.length!==summary.lineParts||points.length!==(summary.pointParts??0))return fail();
 let conservative=0,actual=0;const ids=new Set<string>(),buffers=new Set<ArrayBuffer>();
 const identity=(id:string)=>{if(typeof id!=='string'||!id||ids.has(id)||!result.entities.has(id))return fail();ids.add(id);};
 for(const mesh of meshes){
  identity(mesh.id);
  if(!(mesh.positions instanceof Float32Array)||!(mesh.indices instanceof Uint16Array||mesh.indices instanceof Uint32Array)||!(mesh.normals instanceof Float32Array)||!mesh.positions.length||mesh.positions.length%3||!mesh.indices.length||mesh.indices.length%3||mesh.normals.length!==mesh.positions.length)return fail();
  if(!(mesh.edgeIndices instanceof Uint16Array&&mesh.indices instanceof Uint16Array||mesh.edgeIndices instanceof Uint32Array&&mesh.indices instanceof Uint32Array)||mesh.edgeIndices.length%2||mesh.edgeIndices.length>2*mesh.indices.length)return fail();
  conservative+=mesh.positions.byteLength+mesh.indices.length*4;
  for(const array of [mesh.positions,mesh.indices,mesh.normals,mesh.edgeIndices]){
   const buffer=array.buffer;
   if(!(buffer instanceof ArrayBuffer)||array.byteOffset!==0||array.byteLength!==buffer.byteLength||(buffer as ArrayBuffer&{resizable?:boolean}).resizable===true||buffers.has(buffer))return fail();
   // Ordinary empty outlines are valid; a detached zero-byte buffer is not.
   try{new Uint8Array(buffer);}catch{return fail();}
   buffers.add(buffer);actual+=buffer.byteLength;
  }
 }
 for(const line of lines){identity(line.id);if(!Array.isArray(line.vertices)||!line.vertices.length||line.vertices.length%2)return fail();conservative+=line.vertices.length*12;}
 for(const point of points){identity(point.id);if(!Array.isArray(point.vertices)||!point.vertices.length)return fail();conservative+=point.vertices.length*12;}
 if(!Number.isSafeInteger(conservative)||conservative>CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES||!Number.isSafeInteger(actual)||actual>CAD_SOURCE_DISPLAY_TRANSFER_BYTES)return fail();
 // Deliberate final full scan in the Worker, in addition to materializer gates.
 cadValidateViewportBufferMeshes(model);
 return {result,transfer:[...buffers]};
}
