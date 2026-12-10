import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import type {DataConnectionConnectorPreviewRecordsRequest,DataConnectionConnectorPreviewRecordsResponse} from '#shared/data-connection';
import type {DataConnectionConnectorRuntime} from '../../connector_runtime.js';
import type {CadBridgeSchemaField} from './bridge_contract.js';
import {cadExecutionRemainingMs,cadExecutionRequest} from './bridge_execution.js';
import {acknowledgedCompleteRows} from './service_complete_stream.js';
import {createCompleteProjectionIdentityReader,type CadCompleteQuantityIdentity} from './service_complete_quantity.js';
import {CAD_COMPLETE_AREA_SCHEMA} from './service_preview_gzip_artifact.js';
import {COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS,type CadPreviewCachePorts} from './service_preview_projection.js';
import {cadSourcePreviewSnapshot} from './service_preview_paging.js';
import {cadProducerSceneVersion,type CadTakeoffConnectorServiceConfig} from './service_config.js';
import {cadProjectUnitPolicyIdentity} from './service_project_units.js';
import {createCadPreviewIdentity,assertCadPreviewIdentity} from './service_preview_cache.js';
import {bridgeRequest} from './service_request.js';
import {assertSourceAllowed,parseObjectRef,objectRefFor} from './service_sources.js';
import {CAD_TAKEOFF_CONNECTOR_ID,CAD_TAKEOFF_SOURCE_TYPE_ID} from './service_manifest.js';

export interface CadCompleteAreaIdentityRequest {objectRef:string;config?:Record<string,unknown>;sourceSha256:string;unitPolicySha256?:string}
export interface CadCompleteAreaExportRequest extends CadCompleteAreaIdentityRequest {runtimeSha256:string}
export interface CadCompleteAreaExportMetadata {
 kind:'cad.complete-area-export.v1';format:'cad.area-string-cells.jsonl.v1';schema:CadBridgeSchemaField[];
 rowCount:number;sizeBytes:number;sha256:string;sourceSha256:string;runtimeSha256:string;unitPolicySha256:string;sceneVersion:string;
}
export interface CadCompleteAreaExportOutput {
 metadata:CadCompleteAreaExportMetadata;drawings:DataConnectionConnectorPreviewRecordsResponse;
 areaPreview:DataConnectionConnectorPreviewRecordsResponse;chunks:AsyncIterable<Uint8Array>;
 /** Valid only inside consume, after verified EOF and immediately before publication. */
 validateBeforePublish():Promise<void>;
}
export interface CadCompleteAreaRuntime extends DataConnectionConnectorRuntime {
 readCompleteAreaIdentity(request:CadCompleteAreaIdentityRequest):Promise<CadCompleteQuantityIdentity>;
 exportCompleteArea<T>(request:CadCompleteAreaExportRequest,consume:(output:CadCompleteAreaExportOutput)=>Promise<T>):Promise<T>;
}
export function isCadCompleteAreaRuntime(runtime:DataConnectionConnectorRuntime):runtime is CadCompleteAreaRuntime {
 return 'readCompleteAreaIdentity'in runtime&&typeof runtime.readCompleteAreaIdentity==='function'
  &&'exportCompleteArea'in runtime&&typeof runtime.exportCompleteArea==='function';
}
export const createCompleteAreaIdentityReader=(config:CadTakeoffConnectorServiceConfig)=>createCompleteProjectionIdentityReader(config,'spaces');
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fail=(message:string):never=>{throw new Error('CAD complete area export: '+message);};

/** The consumer owns staging/publication; no HTTP or external principal is trusted here. */
export function createCompleteAreaExporter(config:CadTakeoffConnectorServiceConfig,ports:CadPreviewCachePorts,
 readRecords:(request:DataConnectionConnectorPreviewRecordsRequest)=>Promise<DataConnectionConnectorPreviewRecordsResponse>,
 identity=createCadPreviewIdentity(config)):CadCompleteAreaRuntime['exportCompleteArea'] {
 return async(request,consume)=>{
  if(!sha(request.sourceSha256)||!sha(request.runtimeSha256)||request.unitPolicySha256!==undefined&&!sha(request.unitPolicySha256))fail('invalid source/runtime/unit pin');
  const drawing=parseObjectRef(request.objectRef);if(drawing.table!=='spaces')fail('requires spaces');
  await assertSourceAllowed(config,drawing.relativePath);
  const execution=cadExecutionRequest(bridgeRequest(config,{operation:'preview',file:drawing.relativePath,table:'spaces'}),config.timeoutMs);
  const policyPin=cadProjectUnitPolicyIdentity(config.projectUnitPolicy),scene=cadProducerSceneVersion(config.sceneVersion);
  if(request.unitPolicySha256!==undefined&&request.unitPolicySha256!==policyPin)fail('unit policy changed');
  const snapshotInput={sourcePath:resolve(config.sourceRoot??'',drawing.relativePath),kernelPath:config.nativeRuntimePath,
   objectRef:request.objectRef,fieldNames:CAD_COMPLETE_AREA_SCHEMA.map(([name])=>name),projectUnitPolicy:config.projectUnitPolicy};
  const before=await identity(drawing.relativePath,execution);
  const strong=await cadSourcePreviewSnapshot(config,snapshotInput,before);
  const independent=await createCompleteAreaIdentityReader(config)(request);
  if(strong.sourceSha256!==request.sourceSha256||before.sourceSha256!==request.sourceSha256
   ||before.runtimeSha256!==request.runtimeSha256||independent.runtimeSha256!==request.runtimeSha256)fail('source or runtime changed');
  const prepared=await ports.prepareCompleteArea(drawing);
  if(prepared.sourceSha256!==before.sourceSha256||prepared.runtimeSha256!==before.runtimeSha256
   ||!sha(prepared.sha256)||!Number.isSafeInteger(prepared.sizeBytes)||prepared.sizeBytes<0||prepared.sizeBytes>128*1024*1024
   ||!Number.isSafeInteger(prepared.areaRowCount)||prepared.areaRowCount<0||prepared.areaRowCount>200000
   ||prepared.schema.length!==23||prepared.schema.some((f,i)=>f.name!==CAD_COMPLETE_AREA_SCHEMA[i]![0]||f.type!==CAD_COMPLETE_AREA_SCHEMA[i]![1]))fail('invalid prepared inventory');
  let active=true,started=false,complete=false,abandoned=false,rows=0,bytes=0,actualSha:string|undefined;
  const metadata:CadCompleteAreaExportMetadata={kind:'cad.complete-area-export.v1',format:'cad.area-string-cells.jsonl.v1',schema:structuredClone(prepared.schema),
   rowCount:prepared.areaRowCount,sizeBytes:prepared.sizeBytes,sha256:prepared.sha256,sourceSha256:before.sourceSha256,runtimeSha256:before.runtimeSha256,unitPolicySha256:policyPin,sceneVersion:scene};
  const current=async()=>{
   if(!active)fail('scope closed');cadExecutionRemainingMs(execution);await assertSourceAllowed(config,drawing.relativePath);
   if(policyPin!==cadProjectUnitPolicyIdentity(config.projectUnitPolicy)||scene!==cadProducerSceneVersion(config.sceneVersion))fail('unit or scene changed');
   const actual=await identity(drawing.relativePath,execution);
   assertCadPreviewIdentity(before,actual);
   const fresh=await createCompleteAreaIdentityReader(config)(request),now=await cadSourcePreviewSnapshot(config,snapshotInput,actual);
   if(fresh.runtimeSha256!==metadata.runtimeSha256||fresh.unitPolicySha256!==policyPin||now.snapshotId!==strong.snapshotId
    ||now.sourceSha256!==strong.sourceSha256||now.kernelSha256!==strong.kernelSha256)fail('final source/runtime/unit snapshot changed');
   cadExecutionRemainingMs(execution);
  };
  const read=async(table:'spaces'|'drawings',offset:number,limit:number)=>{
   if(!active)fail('scope closed');cadExecutionRemainingMs(execution);
   const schema=table==='spaces'?CAD_COMPLETE_AREA_SCHEMA:COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS.drawings;
   const r=await readRecords({connectorId:CAD_TAKEOFF_CONNECTOR_ID,sourceTypeId:CAD_TAKEOFF_SOURCE_TYPE_ID,operation:'previewRecords',
    objectRef:objectRefFor(drawing.relativePath,table),config:request.config,offset,limit,fieldNames:schema.map(([name])=>name),...(table==='spaces'?{expectedSnapshotId:strong.snapshotId}:{})});
   const p=r.page;
   if(!r.ok||!p||p.sourceSha256!==before.sourceSha256||r.cadNativeMetadata?.sourceSha256!==before.sourceSha256
    ||r.cadNativeMetadata.kernelSha256!==strong.kernelSha256||p.offset!==offset||p.returnedRows!==r.rows.length||r.rows.length>limit
    ||r.fields.length!==schema.length||r.fields.some((f,i)=>f.name!==schema[i]![0])||r.rows.some(row=>row.length!==schema.length||row.some(c=>typeof c!=='string'))
    ||!Number.isSafeInteger(p.totalRows)||r.rowCount!==p.totalRows||p.totalRows<offset+r.rows.length
    ||p.nextOffset!==(offset+r.rows.length<p.totalRows?offset+r.rows.length:null)
    ||table==='spaces'&&(p.snapshotId!==strong.snapshotId||p.totalRows!==metadata.rowCount))fail('page source/schema/progress changed');
   return r;
  };
  try {
   const drawings=await read('drawings',0,1),areaPreview=await read('spaces',0,Math.min(200,Math.max(1,metadata.rowCount)));
   if(drawings.rowCount!==1)fail('drawing metadata incomplete');
   const chunks:AsyncIterable<Uint8Array>={async *[Symbol.asyncIterator](){
    if(!active||started)fail('stream closed or already consumed');started=true;
    const digest=createHash('sha256'),ids=new Set<string>();
    const accept=(row:string[],line:Uint8Array)=>{
     if(!active)fail('scope closed');cadExecutionRemainingMs(execution);
     if(row.length!==23||row.some(c=>typeof c!=='string')||!row[0]||ids.has(row[0])||row[1]!==`cad-drawing:${metadata.sourceSha256.slice(0,32)}`)fail('row schema or identity changed');
     const evidence=JSON.parse(row[19]!);if(!evidence||evidence.sourceSha256!==metadata.sourceSha256)fail('row source evidence changed');
     ids.add(row[0]);rows++;bytes+=line.byteLength;
     if(line.byteLength>12*1024*1024+1||rows>metadata.rowCount||bytes>metadata.sizeBytes||bytes>128*1024*1024)fail('stream exceeded declared budget');digest.update(line);
    };
    try {
     const streamed=yield* acknowledgedCompleteRows((emit,signal)=>ports.consumePreparedCompleteArea(drawing,async(row,line)=>{accept(row,line);await emit(line);},signal),execution);
     if(!streamed&&rows)fail('cannot fall back after delivery');
     if(!streamed){let offset=0;for(;;){const page=await read('spaces',offset,200);for(const row of page.rows){const line=Buffer.from(JSON.stringify(row)+'\n');accept(row,line);yield line;}if(page.page!.nextOffset===null)break;offset=page.page!.nextOffset;}}
     actualSha=digest.digest('hex');if(rows!==metadata.rowCount||bytes!==metadata.sizeBytes||actualSha!==metadata.sha256)fail('SHA/EOF/row count mismatch');complete=true;
    }finally{if(!complete)abandoned=true;}
   }};
   const validateBeforePublish=async()=>{
    if(!active||!complete||abandoned||actualSha!==metadata.sha256)fail('valid EOF required');
    const eof=await read('spaces',metadata.rowCount,1);if(eof.rows.length||eof.page?.nextOffset!==null)fail('EOF changed');await current();
   };
   const result=await consume({metadata:structuredClone(metadata),drawings:structuredClone(drawings),areaPreview:structuredClone(areaPreview),chunks,validateBeforePublish});
   await validateBeforePublish();return result;
  }finally{active=false;}
 };
}
