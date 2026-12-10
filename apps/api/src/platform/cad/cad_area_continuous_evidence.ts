import type {PlatformBlobStore} from '../../core/persistence/platform_blob_store.js';
import type {CadEnginePort,CadSourcePin} from './cad_contract.js';
import type {CadQuantityExportEngineInput} from './cad_quantity_export_contract.js';
import {CAD_AREA_UNIT_FIELDS,createCadAreaBusinessStream} from './cad_area_business_stream.js';
import {createCadAreaEvidence} from './cad_area_stream.js';
import {cadDenied} from './cad_source.js';
import {cadTimingSpan} from './cad_timing.js';

/** Explicit continuous-mode composition. There is no fallback after preflight,
 * native dispatch, partial data or a failed authority/publication fence. */
export async function createCadContinuousAreaEvidence(input:{engine:CadEnginePort;source:CadSourcePin;content:Buffer;
 projectUnitPolicy:CadQuantityExportEngineInput['projectUnitPolicy'];jobId:string;requestDigest?:string;store:PlatformBlobStore;
 signal:AbortSignal;authorize:()=>Promise<void>;dispatch:()=>Promise<void>;engineComplete:()=>Promise<void>}){
 const port=input.engine.completeArea,signal=input.signal;
 if(!port||!input.store.writeStream)return cadDenied('Continuous CAD area export is unavailable on this provider.',503);
 const selected={fileName:input.source.fileName,content:input.content,projectUnitPolicy:input.projectUnitPolicy,authorize:input.authorize};
 signal.throwIfAborted();await input.authorize();
 const identity=structuredClone(await cadTimingSpan('job.area.preflight',()=>port.preflight(selected,signal)));
 if(identity.sourceSha256!==input.source.sourceSha256||identity.unitPolicySha256!==input.source.unitPolicySha256
  ||![identity.runtimeSha256,identity.kernelSha256].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))
  ||!['cad-scene.v1','cad-scene.v2'].includes(identity.sceneVersion))return cadDenied('CAD area preflight differs from its selected source/unit policy.',409);
 await input.authorize();signal.throwIfAborted();await input.dispatch();
 // Use the default spaces projection, whose native snapshot is also the
 // witness for paged area calculations. The stream still validates columns.
 const queries:Parameters<NonNullable<CadEnginePort['queryBatch']>>[0]['queries']=[{table:'drawings',offset:0,limit:1,fieldNames:[...CAD_AREA_UNIT_FIELDS]},
  {table:'spaces',offset:0,limit:1}];
 let pair;
 if(input.engine.queryBatch&&input.engine.queryResponseOwnership==='independent'&&input.engine.queryAuthorization==='owner_callback_fenced'){
  pair=await input.engine.queryBatch({...selected,queries},signal);
 }else{
  // Shared-object adapters cannot overlap two mutable responses.
  const units=structuredClone(await input.engine.query({...selected,query:queries[0]},signal));
  await input.authorize();signal.throwIfAborted();
  const head=structuredClone(await input.engine.query({...selected,query:queries[1]},signal));pair=[units,head];
 }
 if(!Array.isArray(pair)||pair.length!==2)return cadDenied('CAD area bootstrap requires paired unit and area evidence.',502);
 const [units,head]=pair.map(value=>structuredClone(value));
 await input.authorize();signal.throwIfAborted();
 const result=await cadTimingSpan('job.area.stream',()=>port.consume({...selected,identity},async output=>{
  const reader=createCadAreaBusinessStream({source:input.source,expected:identity,receipt:output.metadata,units:units!,head:head!,content:output.chunks,signal,authorize:input.authorize});
  try{return await createCadAreaEvidence({source:input.source,jobId:input.jobId,requestDigest:input.requestDigest,store:input.store,signal,read:reader.read,
   engineComplete:async()=>{await output.validateBeforePublish();await input.authorize();signal.throwIfAborted();await input.engineComplete();},
   authorize:async()=>{await output.validateBeforePublish();await input.authorize();signal.throwIfAborted();}});
  }finally{await reader.close();}
 },signal));
 await input.authorize();signal.throwIfAborted();return result;
}
