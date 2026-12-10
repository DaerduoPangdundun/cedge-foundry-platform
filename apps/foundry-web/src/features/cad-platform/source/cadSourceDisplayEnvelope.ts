import {cadIsSourceOpacityResultShape,type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import {CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES,CAD_SOURCE_DISPLAY_TRANSFER_BYTES} from './cadSourceDisplayTransport';
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
/** Structural transport bounds only. Worker and public viewport validator own
 * complete coordinate/index scans; this does not prove finite element values. */
function bufferEnvelope(model:Record<string,unknown>,meshes:number):boolean{
 if(!Array.isArray(model.parts)||model.parts.length||!Array.isArray(model.componentMeshes)||model.componentMeshes.length)return false;
 const parts=model.bufferMeshes??[];if(!Array.isArray(parts)||parts.length!==meshes)return false;
 let conservative=0,actual=0;const buffers=new Set<ArrayBuffer>(),ids=new Set<string>();
 for(const part of parts){
  if(!record(part)||typeof part.id!=='string'||!part.id||ids.has(part.id)||!(part.positions instanceof Float32Array)||!(part.normals instanceof Float32Array)||!(part.indices instanceof Uint16Array||part.indices instanceof Uint32Array)||!part.positions.length||part.positions.length%3||part.normals.length!==part.positions.length||!part.indices.length||part.indices.length%3)return false;
  if(!(part.edgeIndices instanceof Uint16Array&&part.indices instanceof Uint16Array||part.edgeIndices instanceof Uint32Array&&part.indices instanceof Uint32Array)||part.edgeIndices.length%2||part.edgeIndices.length>2*part.indices.length)return false;
  ids.add(part.id);
  for(const array of [part.positions,part.indices,part.normals,part.edgeIndices]){
   const buffer=array.buffer;if(!(buffer instanceof ArrayBuffer)||array.byteOffset!==0||array.byteLength!==buffer.byteLength||(buffer as ArrayBuffer&{resizable?:boolean}).resizable===true||buffers.has(buffer))return false;
   try{new Uint8Array(buffer);}catch{return false;}
   buffers.add(buffer);actual+=array.byteLength;
  }
  conservative+=part.positions.byteLength+part.indices.length*4;
 }
 for(const name of ['lineSegments','pointSets']){
  const values=model[name]??[];if(!Array.isArray(values))return false;
  for(const part of values){if(!record(part)||typeof part.id!=='string'||!part.id||ids.has(part.id)||!Array.isArray(part.vertices)||!part.vertices.length||name==='lineSegments'&&part.vertices.length%2)return false;ids.add(part.id);conservative+=part.vertices.length*12;}
 }
 return Number.isSafeInteger(conservative)&&conservative<=CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES&&Number.isSafeInteger(actual)&&actual<=CAD_SOURCE_DISPLAY_TRANSFER_BYTES;
}
/** Envelope only: the owned worker performs the existing full decoder/builder validation.
 * Avoid rewalking large vertices on the UI thread. This envelope grants no source authority.
 */
export function cadIsSourceDisplayResultEnvelope(value:unknown,sourceOpacity?:CadSourceOpacityWorkerContext):value is CadSourceDisplayResult{
 if(!cadIsSourceOpacityResultShape(value,sourceOpacity))return false;
 if(!record(value)||!(value.entities instanceof Map)||!Array.isArray(value.originMetres)||value.originMetres.length!==3||!value.originMetres.every(Number.isFinite)||!record(value.summary))return false;
 const s=value.summary;
 if(s.styleMode!=='neutral'||typeof s.partial!=='boolean'||!record(s.unsupportedTags)||!['representedLeaves','unsupportedLeaves','hiddenLeaves','meshes','lineParts'].every(key=>Number.isSafeInteger(s[key])&&Number(s[key])>=0)||s.pointParts!==undefined&&(!Number.isSafeInteger(s.pointParts)||Number(s.pointParts)<0))return false;
 // A segment has two XYZ Float32 endpoints in the existing source buffer budget.
 if('precisionOmittedSegments' in s&&(!Number.isSafeInteger(s.precisionOmittedSegments)||Number(s.precisionOmittedSegments)<=0
  ||Number(s.precisionOmittedSegments)>Math.floor(CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES/24)||s.partial!==true))return false;
 const sampled='sampledCurveLeaves' in s,tolerance='curveChordToleranceMetres' in s;
 if(sampled!==tolerance||sampled&&(!Number.isSafeInteger(s.sampledCurveLeaves)||Number(s.sampledCurveLeaves)<=0||Number(s.sampledCurveLeaves)>Number(s.representedLeaves)||typeof s.curveChordToleranceMetres!=='number'||!Number.isFinite(s.curveChordToleranceMetres)||s.curveChordToleranceMetres<=0))return false;
 const surface='sampledSurfaceLeaves' in s,boundaryTolerance='surfaceBoundaryChordToleranceMetres' in s;
 if(surface!==boundaryTolerance||surface&&(!Number.isSafeInteger(s.sampledSurfaceLeaves)||Number(s.sampledSurfaceLeaves)<=0||Number(s.sampledSurfaceLeaves)>Number(s.representedLeaves)||Number(s.sampledSurfaceLeaves)>Number(s.meshes)||typeof s.surfaceBoundaryChordToleranceMetres!=='number'||!Number.isFinite(s.surfaceBoundaryChordToleranceMetres)||s.surfaceBoundaryChordToleranceMetres<=0))return false;
 if(value.model===null)return s.representedLeaves===0&&s.meshes===0&&s.lineParts===0&&(s.pointParts??0)===0&&value.entities.size===0;
 const model=value.model;
 if(!record(model)||!bufferEnvelope(model,Number(s.meshes))||!Array.isArray(model.lineSegments)||model.pointSets!==undefined&&!Array.isArray(model.pointSets)||!record(model.geometry)||!Array.isArray(model.geometry.boundsMetres)||model.geometry.boundsMetres.length!==6||!model.geometry.boundsMetres.every(Number.isFinite))return false;
 const points=model.pointSets as unknown[]|undefined,parts=model.bufferMeshes as {id:string}[]|undefined;
 if(s.lineParts!==model.lineSegments.length||(s.pointParts??0)!==(points?.length??0)||s.representedLeaves!==Number(s.meshes)+Number(s.lineParts)+Number(s.pointParts??0)||value.entities.size!==s.representedLeaves)return false;
 const hasEntity=(part:unknown)=>record(part)&&value.entities instanceof Map&&value.entities.has(part.id);
 return (parts??[]).every(hasEntity)&&model.lineSegments.every(hasEntity)&&(points??[]).every(hasEntity);
}

