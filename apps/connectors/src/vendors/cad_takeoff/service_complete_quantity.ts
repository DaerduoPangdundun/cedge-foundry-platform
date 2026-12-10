import {prepareCadDwgProducerScope} from "./bridge_dwg_producer_scope.js";
import {acknowledgedCompleteRows} from "./service_complete_stream.js";
import {createHash} from "node:crypto";
import {resolve,extname,join,relative,isAbsolute} from "node:path";
import {mkdir,mkdtemp,lstat,realpath,rm} from "node:fs/promises";
import {createReadStream,type ReadStream} from "node:fs";
import {finished} from "node:stream/promises";
import type {DataConnectionConnectorPreviewRecordsRequest,DataConnectionConnectorPreviewRecordsResponse} from "#shared/data-connection";
import type {DataConnectionConnectorRuntime} from "../../connector_runtime.js";
import type {CadBridgeDispatch,CadBridgeRequest,CadBridgeSchemaField} from "./bridge_contract.js";
import {cadExecutionRequest,cadExecutionRemainingMs} from "./bridge_execution.js";
import type {CadTakeoffConnectorServiceConfig} from "./service_config.js";
import {cadProducerSceneVersion} from "./service_config.js";
import {cadProjectUnitPolicyIdentity} from "./service_project_units.js";
import {bridgeRequest} from "./service_request.js";
import {assertSourceAllowed,parseObjectRef,objectRefFor} from "./service_sources.js";
import {cadPreviewSnapshot,cadSourcePreviewSnapshot} from "./service_preview_paging.js";
import {createCadPreviewIdentity,assertCadPreviewIdentity} from "./service_preview_cache.js";
import {COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS,type CadPreviewCachePorts} from "./service_preview_projection.js";
import {CAD_TAKEOFF_CONNECTOR_ID,CAD_TAKEOFF_SOURCE_TYPE_ID} from "./service_manifest.js";
import {cadDwgToolchainIdentity} from "./bridge_dwg_toolchain.js";
import {BuildingModelError} from "./modeling/contract.js";

export interface CadCompleteQuantityExportRequest {
  objectRef:string;config?:Record<string,unknown>;sourceSha256:string;
  /** Optional independent caller pins; never inferred from returned metadata. */
  runtimeSha256:string;unitPolicySha256?:string;
  nativeRows?:true;
}
export type CadCompleteQuantityIdentityRequest=Omit<CadCompleteQuantityExportRequest,"runtimeSha256">;
export interface CadCompleteQuantityIdentity {sourceSha256:string;runtimeSha256:string;unitPolicySha256:string;sceneVersion:string;kernelSha256:string}
export interface CadCompleteQuantityExportMetadata {
  kind:"cad.complete-quantity-export.v1";format:"cad.quantity-string-cells.jsonl.v1";
  schema:CadBridgeSchemaField[];rowCount:number;sha256:string;sizeBytes:number;
  sourceSha256:string;runtimeSha256:string;unitPolicySha256:string;sceneVersion:string;
}
export interface CadCompleteQuantityExportOutput {
  metadata:CadCompleteQuantityExportMetadata;
  drawings?:DataConnectionConnectorPreviewRecordsResponse;
  coverage?:DataConnectionConnectorPreviewRecordsResponse;
  chunks:AsyncIterable<Uint8Array>;
  /** Only valid inside consume after stream EOF, immediately before atomic publication. */
  validateBeforePublish():Promise<void>;
}
export type CadCompleteQuantityConsumer<T>=(output:CadCompleteQuantityExportOutput)=>Promise<T>;
export interface CadCompleteQuantityRuntime extends DataConnectionConnectorRuntime {
  readCompleteQuantityIdentity(request:CadCompleteQuantityIdentityRequest):Promise<CadCompleteQuantityIdentity>;
  exportCompleteQuantity<T>(request:CadCompleteQuantityExportRequest,consume:CadCompleteQuantityConsumer<T>):Promise<T>;
}
export function isCadCompleteQuantityRuntime(runtime:DataConnectionConnectorRuntime):runtime is CadCompleteQuantityRuntime {
  return "exportCompleteQuantity"in runtime&&typeof runtime.exportCompleteQuantity==="function"
    &&"readCompleteQuantityIdentity"in runtime&&typeof runtime.readCompleteQuantityIdentity==="function";
}
const validHash=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
const fail=(message:string):never=>{throw new Error(message);};

/** Independent, fresh hash-only preflight: no prepare, native invocation, context or projection. */
export function createCompleteQuantityIdentityReader(config:CadTakeoffConnectorServiceConfig):CadCompleteQuantityRuntime["readCompleteQuantityIdentity"] {
 return createCompleteProjectionIdentityReader(config,"quantity_primitives");
}
/** Hash-only identity shared by explicit complete projections; never prepares native work. */
export function createCompleteProjectionIdentityReader(config:CadTakeoffConnectorServiceConfig,table:"quantity_primitives"|"spaces"|"entities"):CadCompleteQuantityRuntime["readCompleteQuantityIdentity"] {
 const producerProfile=config.ac1018InlineProducer?Object.freeze({...config.ac1018InlineProducer}):undefined;
 return async request=>{
  if(!validHash(request.sourceSha256))fail("CAD complete quantity preflight source pin is invalid");
  const drawing=parseObjectRef(request.objectRef);if(drawing.table!==table)fail(`CAD complete quantity preflight requires ${table}`);
  await assertSourceAllowed(config,drawing.relativePath);
  const execution=cadExecutionRequest(bridgeRequest(config,{operation:"preview",file:drawing.relativePath,table:drawing.table}),config.timeoutMs);
  const unitPolicySha256=cadProjectUnitPolicyIdentity(config.projectUnitPolicy),sceneVersion=cadProducerSceneVersion(config.sceneVersion);
  if(request.unitPolicySha256!==undefined&&request.unitPolicySha256!==unitPolicySha256)fail("CAD complete quantity preflight unit policy changed");
  const input={sourcePath:resolve(config.sourceRoot??"",drawing.relativePath),kernelPath:config.nativeRuntimePath,objectRef:request.objectRef,projectUnitPolicy:config.projectUnitPolicy};
  const first=await cadPreviewSnapshot(input);
  const baseRuntime=extname(drawing.relativePath).toLowerCase()===".dwg"&&config.dwgreadPath
    ?await cadDwgToolchainIdentity(config.dwgreadPath,config.nativeRuntimePath,execution):first.kernelSha256;
  const runtimeSha256=(await prepareCadDwgProducerScope(producerProfile,input.sourcePath,execution,baseRuntime,first.sourceSha256)).runtimeSha256;
  const after=await cadPreviewSnapshot(input);await assertSourceAllowed(config,drawing.relativePath);cadExecutionRemainingMs(execution);
  const finalBaseRuntime=extname(drawing.relativePath).toLowerCase()===".dwg"&&config.dwgreadPath
    ?await cadDwgToolchainIdentity(config.dwgreadPath,config.nativeRuntimePath,execution):after.kernelSha256;
  const finalRuntime=(await prepareCadDwgProducerScope(producerProfile,input.sourcePath,execution,finalBaseRuntime,after.sourceSha256)).runtimeSha256;
  if(first.sourceSha256!==request.sourceSha256||after.sourceSha256!==first.sourceSha256||after.kernelSha256!==first.kernelSha256
    ||finalRuntime!==runtimeSha256||unitPolicySha256!==cadProjectUnitPolicyIdentity(config.projectUnitPolicy)||sceneVersion!==cadProducerSceneVersion(config.sceneVersion))fail("CAD complete quantity preflight source/runtime/unit changed");
  return {sourceSha256:first.sourceSha256,runtimeSha256,unitPolicySha256,sceneVersion,kernelSha256:first.kernelSha256};
 };
}

/** One explicit consumer owns the lifetime; this port has no global state/cache or HTTP authority. */
export function createCompleteQuantityExporter(config:CadTakeoffConnectorServiceConfig,ports:CadPreviewCachePorts,
  readPreparedRecords:(request:DataConnectionConnectorPreviewRecordsRequest)=>Promise<DataConnectionConnectorPreviewRecordsResponse>,
  identity=createCadPreviewIdentity(config),bridge?:CadBridgeDispatch):CadCompleteQuantityRuntime["exportCompleteQuantity"] {
 return async <T>(request:CadCompleteQuantityExportRequest,consume:CadCompleteQuantityConsumer<T>):Promise<T>=>{
  if (!validHash(request.sourceSha256)||!validHash(request.runtimeSha256)
    ||request.unitPolicySha256!==undefined&&!validHash(request.unitPolicySha256)) fail("CAD complete export source/runtime/unit pin is invalid");
  const drawing=parseObjectRef(request.objectRef);
  if(drawing.table!=="quantity_primitives")fail("CAD complete export requires quantity_primitives");
  await assertSourceAllowed(config,drawing.relativePath);
  const execution=cadExecutionRequest(bridgeRequest(config,{operation:"preview",file:drawing.relativePath,table:drawing.table}),config.timeoutMs);
  const policyPin=cadProjectUnitPolicyIdentity(config.projectUnitPolicy), scene=cadProducerSceneVersion(config.sceneVersion);
  if(request.unitPolicySha256!==undefined&&request.unitPolicySha256!==policyPin)fail("CAD complete export unit policy changed");
  const snapshotInput={sourcePath:resolve(config.sourceRoot??"",drawing.relativePath),kernelPath:config.nativeRuntimePath,
    objectRef:request.objectRef,fieldNames:COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS.quantity_primitives.map(([name])=>name),projectUnitPolicy:config.projectUnitPolicy};
  const before=await identity(drawing.relativePath,execution);
  const strong=await cadSourcePreviewSnapshot(config,snapshotInput,before);
  const independent=await createCompleteQuantityIdentityReader(config)(request);
  if(strong.sourceSha256!==request.sourceSha256||before.sourceSha256!==request.sourceSha256
    ||request.runtimeSha256!==independent.runtimeSha256||request.runtimeSha256!==before.runtimeSha256)fail("CAD complete export source or runtime changed");
  if(request.nativeRows&&bridge)return consumeNativeQuantityRows(config,bridge,execution,drawing.relativePath,independent,consume,async()=>{
    const actual=await identity(drawing.relativePath,execution);
    assertCadPreviewIdentity(before,actual);
    const renewed=await createCompleteQuantityIdentityReader(config)(request);
    if(renewed.kernelSha256!==independent.kernelSha256||renewed.runtimeSha256!==independent.runtimeSha256||renewed.unitPolicySha256!==policyPin||renewed.sceneVersion!==scene)
      fail("CAD native quantity source or runtime changed");
    cadExecutionRemainingMs(execution);
  });
  const prepared=await ports.prepareCompleteQuantity(drawing);
  if(prepared.sourceSha256!==before.sourceSha256||prepared.runtimeSha256!==before.runtimeSha256
    ||!validHash(prepared.sha256)||!Number.isSafeInteger(prepared.sizeBytes)||prepared.sizeBytes<0||prepared.sizeBytes>128*1024*1024
    ||!Number.isSafeInteger(prepared.quantityRowCount)||prepared.quantityRowCount<0||prepared.quantityRowCount>200000)fail("CAD complete export inventory receipt is invalid");
  let active=true,started=false,complete=false,abandoned=false,bytes=0,rows=0,actualSha:string|undefined,snapshotPin:string|undefined=strong.snapshotId;
  const metadata:CadCompleteQuantityExportMetadata={kind:"cad.complete-quantity-export.v1",format:"cad.quantity-string-cells.jsonl.v1",
    schema:structuredClone(prepared.schema),rowCount:prepared.quantityRowCount,sha256:prepared.sha256,sizeBytes:prepared.sizeBytes,
    sourceSha256:prepared.sourceSha256,runtimeSha256:prepared.runtimeSha256,unitPolicySha256:policyPin,sceneVersion:scene};
  const current=async()=>{
    if(!active)fail("CAD complete export scope is closed");cadExecutionRemainingMs(execution);
    await assertSourceAllowed(config,drawing.relativePath);
    if(policyPin!==cadProjectUnitPolicyIdentity(config.projectUnitPolicy)||scene!==cadProducerSceneVersion(config.sceneVersion))fail("CAD complete export unit or scene scope changed");
    const actual=await identity(drawing.relativePath,execution);
    assertCadPreviewIdentity(before,actual);
    const independent=await createCompleteQuantityIdentityReader(config)(request);
    if(independent.runtimeSha256!==metadata.runtimeSha256||independent.unitPolicySha256!==metadata.unitPolicySha256)fail("CAD complete export final runtime/unit identity changed");
    const now=await cadSourcePreviewSnapshot(config,snapshotInput,actual);
    if(now.sourceSha256!==strong.sourceSha256||now.kernelSha256!==strong.kernelSha256||now.snapshotId!==strong.snapshotId)fail("CAD complete export final source/runtime snapshot changed");
    cadExecutionRemainingMs(execution);
  };
  const read=async(table:"drawings"|"quantity_coverage"|"quantity_primitives",offset:number,limit:number,pin?:string)=>{
    if(!active)fail("CAD complete export scope is closed");cadExecutionRemainingMs(execution);
    const result=await readPreparedRecords({connectorId:CAD_TAKEOFF_CONNECTOR_ID,sourceTypeId:CAD_TAKEOFF_SOURCE_TYPE_ID,operation:"previewRecords",
      objectRef:objectRefFor(drawing.relativePath,table),config:request.config,fieldNames:COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS[table].map(([name])=>name),
      offset,limit,...(pin?{expectedSnapshotId:pin}:{})});
    const page=result.page;
    if(!result.ok||!page||page.sourceSha256!==before.sourceSha256||result.cadNativeMetadata?.sourceSha256!==before.sourceSha256
      ||result.cadNativeMetadata.kernelSha256!==strong.kernelSha256||page.offset!==offset||page.returnedRows!==result.rows.length
      ||result.fields.length!==COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS[table].length
      ||result.fields.some((field,index)=>field.name!==COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS[table][index]?.[0])
      ||result.rows.length>limit||pin!==undefined&&page.snapshotId!==pin
      ||!Number.isSafeInteger(page.totalRows)||result.rowCount!==page.totalRows||page.totalRows<offset+result.rows.length
      ||page.nextOffset!==null&&(page.nextOffset!==offset+result.rows.length||page.nextOffset>=page.totalRows)
      ||page.nextOffset===null&&offset+result.rows.length!==page.totalRows)fail("CAD complete export prepared page is unavailable or changed");
    return result;
  };
  try {
    const drawings=await read("drawings",0,1),coverage=await read("quantity_coverage",0,1);
    if(drawings.rowCount!==1||coverage.rowCount!==1)fail("CAD complete export metadata is not complete");
    const chunks:AsyncIterable<Uint8Array>={async *[Symbol.asyncIterator](){
      if(!active||started)fail("CAD complete export stream is closed or already consumed");started=true;
      const digest=createHash("sha256"),ids=new Set<string>();let offset=0;
      try {
        const accept=(row:string[],encoded:Uint8Array)=>{
          if(!active)fail("CAD complete export scope is closed");cadExecutionRemainingMs(execution);
          if(row.length!==20||row.some(cell=>typeof cell!=="string")||!row[0]||ids.has(row[0]))fail("CAD complete export row schema or identity is invalid");ids.add(row[0]);
          if(encoded.byteLength>12*1024*1024+1)fail("CAD complete export row exceeds native budget");
          bytes+=encoded.byteLength;rows++;if(bytes>metadata.sizeBytes||bytes>128*1024*1024||rows>metadata.rowCount)fail("CAD complete export stream exceeds declared budget");
          digest.update(encoded);
        };
        const streamed=yield* acknowledgedCompleteRows((emit,signal)=>ports.consumePreparedCompleteQuantity(drawing,async(row,originalLine)=>{
          accept(row,originalLine);await emit(originalLine);
        },signal),execution);
        if(!streamed&&rows)fail("CAD complete stream cannot fall back after emitting bytes");
        // Small completeRows/empty output retains the previous exact paged path.
        // The gzip branch above never reserializes original native JSONL bytes.
        while(!streamed){
          const page=await read("quantity_primitives",offset,200,snapshotPin);const info=page.page;if(!info)throw new Error("CAD quantity page is missing");
          snapshotPin??=info.snapshotId;
          if(info.totalRows!==metadata.rowCount||info.nextOffset!==null&&page.rows.length===0)fail("CAD complete export total or progress changed");
          for(const row of page.rows){
            if(!active)fail("CAD complete export scope is closed");cadExecutionRemainingMs(execution);
            if(row.length!==20||row.some(cell=>typeof cell!=="string")||!row[0]||ids.has(row[0]))fail("CAD complete export row schema or identity is invalid");ids.add(row[0]);
            const encoded=Buffer.from(JSON.stringify(row)+"\n");if(encoded.length>12*1024*1024+1)fail("CAD complete export row exceeds native budget");
            bytes+=encoded.length;rows++;if(bytes>metadata.sizeBytes||bytes>128*1024*1024||rows>metadata.rowCount)fail("CAD complete export stream exceeds declared budget");
            digest.update(encoded);yield encoded;
          }
          if(info.nextOffset===null)break;offset=info.nextOffset;
        }
        actualSha=digest.digest("hex");
        if(rows!==metadata.rowCount||bytes!==metadata.sizeBytes||actualSha!==metadata.sha256)fail("CAD complete export SHA/bytes/row count does not match declaration");
        complete=true;
      }finally{if(!complete)abandoned=true;}
    }};
    const validateBeforePublish=async()=>{
      if(!active||!complete||abandoned||actualSha!==metadata.sha256)fail("CAD complete export has not reached valid EOF");
      // A fresh EOF read rechecks whole encoded SHA/member reader FD/path and full source snapshots.
      const eof=await read("quantity_primitives",metadata.rowCount,1,snapshotPin);
      if(eof.rows.length||eof.page?.nextOffset!==null||eof.page?.totalRows!==metadata.rowCount)fail("CAD complete export EOF changed");
      await current();
    };
    const value=await consume({metadata:structuredClone(metadata),drawings:structuredClone(drawings),coverage:structuredClone(coverage),chunks,validateBeforePublish});
    await validateBeforePublish();return value;
  }finally{active=false;}
 };
}

/** The native extractor owns one bounded scratch artifact. Never expose its path to callers. */
async function consumeNativeQuantityRows<T>(config:CadTakeoffConnectorServiceConfig,bridge:CadBridgeDispatch,execution:CadBridgeRequest,
  file:string,pin:CadCompleteQuantityIdentity,consume:CadCompleteQuantityConsumer<T>,assertCurrent:()=>Promise<void>):Promise<T>{
  await mkdir(config.artifactRoot,{recursive:true});
  const root=await realpath(config.artifactRoot);
  const staging=await mkdtemp(join(root,'_complete_quantity_'));
  let active=true,started=false,complete=false;
  let reader:ReadStream|undefined;
  try{
    const result=await bridge({...execution,operation:'extract',artifactRoot:staging,file,table:undefined,tables:['quantity_primitives'],completeQuantityExport:true,
      ...(extname(file).toLowerCase()==='.dwg'?{dwgCanonicalCacheRoot:root}:{})});
    if(!result.ok && result.error?.code==='cad_quantity_export_limit'){
      throw new BuildingModelError(result.error.code,result.error.message??"Complete CAD quantity evidence exceeds the export limits.",413);
    }
    const artifact=result.artifacts?.[0];
    const schema=COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS.quantity_primitives;
    if(!result.ok||result.sourceSha256!==pin.sourceSha256||result.quantityExportFormat!=='cad.quantity-string-cells.jsonl.v1'||result.artifacts?.length!==1||
      !artifact||artifact.table!=='quantity_primitives'||!Number.isSafeInteger(artifact.rowCount)||artifact.rowCount!<0||artifact.rowCount!>200000||
      !Number.isSafeInteger(artifact.byteSize)||artifact.byteSize<0||artifact.byteSize>512*1024*1024||!validHash(artifact.sha256)||
      !Array.isArray(artifact.schema)||artifact.schema.length!==schema.length||artifact.schema.some((field,index)=>field.name!==schema[index]?.[0]||field.type!==schema[index]?.[1]))
      throw Error('Invalid native complete quantity artifact');
    const filePath=await realpath(artifact.path),member=relative(staging,filePath);
    if(!member||member.startsWith('..')||isAbsolute(member)||filePath!==resolve(artifact.path))throw Error('Native quantity artifact escaped its owned directory');
    const before=await lstat(filePath);
    if(!before.isFile()||before.size!==artifact.byteSize)throw Error('Native quantity artifact size differs');
    const metadata:CadCompleteQuantityExportMetadata={kind:'cad.complete-quantity-export.v1',format:'cad.quantity-string-cells.jsonl.v1',
      schema:structuredClone(artifact.schema),rowCount:artifact.rowCount!,sha256:artifact.sha256,sizeBytes:artifact.byteSize,
      sourceSha256:pin.sourceSha256,runtimeSha256:pin.runtimeSha256,unitPolicySha256:pin.unitPolicySha256,sceneVersion:pin.sceneVersion};
    const chunks=(async function*(){
      if(!active||started)throw Error('Native quantity stream is closed or already consumed');started=true;
      const digest=createHash('sha256');let bytes=0;
      reader=createReadStream(filePath,{signal:execution.signal});
      for await(const chunk of reader){
        if(!active)throw Error('Native quantity stream is closed');cadExecutionRemainingMs(execution);
        bytes+=chunk.byteLength;if(bytes>metadata.sizeBytes)throw Error('Native quantity file grew during delivery');
        digest.update(chunk);yield chunk;
      }
      if(bytes!==metadata.sizeBytes||digest.digest('hex')!==metadata.sha256)throw Error('Native quantity artifact hash differs at EOF');
      complete=true;
    })();
    const validateBeforePublish=async()=>{
      if(!active||!complete)throw Error('Native quantity artifact was not consumed to EOF');
      const current=await lstat(filePath);
      if(current.dev!==before.dev||current.ino!==before.ino||current.size!==before.size||current.mtimeMs!==before.mtimeMs||current.ctimeMs!==before.ctimeMs)
        throw Error('Native quantity artifact changed before publication');
      await assertCurrent();
    };
    await assertCurrent();
    const value=await consume({metadata:structuredClone(metadata),chunks,validateBeforePublish});
    await validateBeforePublish();return value;
  }finally{
    active=false;
    if(reader){const settled=finished(reader,{cleanup:true}).catch(()=>undefined);reader.destroy();await settled;}
    await rm(staging,{recursive:true,force:true});
  }
}
