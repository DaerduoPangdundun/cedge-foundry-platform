import type {CadCompleteResultRequest,CadCompleteQuantityResultMetadata,CadCompleteSceneResultMetadata} from './cad_contract.js';
import {CAD_SCENE_BINARY_DELIVERY,CAD_SCENE_BINARY_MAX_BYTES,CAD_SCENE_IMAGE_OPERATION} from '#shared/agents';
import {isCadQuantityResultMediaType} from './cad_quantity_export_contract.js';
import {validCadSceneReceipt} from './cad_scene_receipt.js';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import type {PlatformBlobStore} from '../../core/persistence/platform_blob_store.js';
import type {PlatformOperationContext} from '../operations/platform_operation_registry.js';
import type {CadJobCheckpoint} from './cad_job_model.js';
import {createCadJobCallerCheckpoint,type CadJobAuthorityOptions} from './cad_job_authority.js';
import {cadDigest,cadStreamNext,verifyCadSourceBytes} from './cad_source.js';
import {cadTimingRoot,cadTimingSpan} from './cad_timing.js';

// HTTP raw delivery uses a bounded 1 MiB verification unit, independent of MCP base64 windows.
const BLOCK=1024*1024,MAX_BYTES=128*1024*1024,MAX_BLOCKS=128;
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
interface TransferInput{
  store:Pick<PlatformBlobStore,'stream'>;
  authority:CadJobAuthorityOptions;
  job:CadJobCheckpoint;
  revision:number;
  context:PlatformOperationContext;
  action:'quantity_export'|'scene';
  readCurrent():Promise<{job:CadJobCheckpoint;revision:number}|null>;
}
async function withVerifiedCadResult<T>(input:TransferInput,consume:(chunks:AsyncIterable<Buffer>)=>Promise<T>){
  const job=structuredClone(input.job),receipt=job.result;
  const minSize=input.action==='scene'?1:0,maxSize=input.action==='scene'?CAD_SCENE_BINARY_MAX_BYTES:MAX_BYTES;
  if(job.action!==input.action||job.status!=='completed'||!job.engineStopConfirmed||!receipt
    ||!Number.isSafeInteger(receipt.sizeBytes)||receipt.sizeBytes<minSize||receipt.sizeBytes>maxSize
    ||!/^[a-f0-9]{64}$/u.test(receipt.sha256))throw Error('Invalid complete result pin');
  const controller=new AbortController();
  if(!input.context.signal)throw Error('Scoped transfer requires caller cancellation/deadline');
  const signal=AbortSignal.any([input.context.signal,controller.signal]);
  const context={...input.context,signal},pin=cadDigest(job);
  const inlineImage=input.action==='scene'&&context.operation?.apiName===CAD_SCENE_IMAGE_OPERATION;
  const sceneDownload=input.action==='scene'&&!inlineImage;
  const requireCurrentCaller=createCadJobCallerCheckpoint(input.authority,job,context);
  let active=true,started=false,complete=false,sticky:unknown;
  const iterators=new Set<AsyncIterator<Buffer>>();
  const metrics={authorityCalls:0,authorityMs:0,fullSourceChecks:0,pass1Bytes:0,pass2Bytes:0,indexEntries:0};
  const alive=()=>{if(!active)throw Error('CAD complete result scope is closed');signal.throwIfAborted();if(sticky)throw sticky;};
  const check=async(fullSource:boolean)=>{
    alive();const began=performance.now();
    try{
      // Exact existing original credential, source, engine, project and unit guards.
      const restored=await cadTimingSpan('result.authority',()=>requireCurrentCaller());
      metrics.authorityCalls++;
      if(fullSource){metrics.fullSourceChecks++;await verifyCadSourceBytes(restored.source,signal);}
      const current=await cadTimingSpan('result.jobCurrent',()=>input.readCurrent());alive();
      if(!current||current.revision!==input.revision||cadDigest(current.job)!==pin)throw Error('CAD result revision changed');
    }finally{metrics.authorityMs+=performance.now()-began;}
  };
  async function* blocks(pass:1|2){
    alive();const iterator=input.store.stream(receipt!.blobRef)[Symbol.asyncIterator]();iterators.add(iterator);
    let size=0,used=0;const pending=Buffer.alloc(BLOCK),whole=createHash('sha256');
    try{
      while(true){
        const next=await cadStreamNext(iterator,signal);alive();if(next.done)break;
        const chunk=next.value;if(!Buffer.isBuffer(chunk))throw Error('CAD blob yielded non-buffer bytes');
        size+=chunk.length;if(size>receipt!.sizeBytes||size>MAX_BYTES)throw Error('CAD result exceeds its pinned size');
        whole.update(chunk);if(pass===1)metrics.pass1Bytes+=chunk.length;else metrics.pass2Bytes+=chunk.length;
        let offset=0;
        while(offset<chunk.length){const count=Math.min(BLOCK-used,chunk.length-offset);chunk.copy(pending,used,offset,offset+count);offset+=count;used+=count;
          if(used===BLOCK){yield Buffer.from(pending);used=0;}
        }
        // Keep even a short last granule provisional until the storage iterator
        // resumes and completes its own EOF/path/metadata validation.
        if(used&&size===receipt!.sizeBytes){yield Buffer.from(pending.subarray(0,used));used=0;}
      }
      // Draining the underlying iterator includes its own fullSHA/path final checks.
      if(size!==receipt!.sizeBytes||whole.digest('hex')!==receipt!.sha256)throw Error('CAD result full EOF/SHA changed');
      if(used)yield Buffer.from(pending.subarray(0,used));
    }finally{
      iterators.delete(iterator);const closing=iterator.return?.();
       if(closing){
         // Observe late close rejection even if cancellation already won the race.
         void closing.catch(()=>undefined);
         await cadStreamNext({next:async()=>({done:true as const,value:await closing})},signal);
       }
    }
  }
  try{
    // Binary scene delivery can authorize the private artifact read up front and
    // defer its full DXF scan until immediately before streaming to the caller.
    await check(!sceneDownload);
    // An inline image can render from one owned scene snapshot after full EOF/SHA
    // validation. The streaming download retains its two-pass and per-block fences.
    const snapshot=inlineImage?[] as Buffer[]:undefined;
    const entries:Array<Readonly<{sizeBytes:number;sha256:string}>>=[];
    await cadTimingSpan('result.blobVerify',async()=>{
      for await(const block of blocks(1)){
        if(snapshot) snapshot.push(block);
        else {
          if(entries.length>=MAX_BLOCKS)throw Error('CAD result block index exceeds its fixed budget');
          entries.push(Object.freeze({sizeBytes:block.length,sha256:sha(block)}));
        }
      }
    });
    const index=Object.freeze(entries);metrics.indexEntries=index.length;
    const blockCount=snapshot?.length??index.length;
    if(blockCount!==Math.ceil(receipt.sizeBytes/BLOCK))throw Error('CAD result block index is incomplete');
    await check(!inlineImage);
    const chunks:AsyncIterable<Buffer>={async *[Symbol.asyncIterator](){
      alive();if(started){sticky??=Error('CAD result can only be consumed once');throw sticky;}started=true;let offset=0;
      try{
        for await(const block of snapshot??blocks(2)){
          if(!snapshot){
            const expected=index[offset];
            if(!expected||block.length!==expected.sizeBytes||sha(block)!==expected.sha256)throw Error('CAD result block differs from its verified index');
            // Revalidate after hashing the owned copy, immediately before delivery.
            await check(false);
          }
          offset++;alive();yield block;
        }
        if(offset!==blockCount)throw Error('CAD result block EOF is incomplete');
        complete=true;
      }catch(error){sticky??=error;throw error;}
    }};
    // The consumer may write provisional bytes, but must not end HTTP/publish yet.
    const consuming=Promise.resolve().then(()=>consume(chunks));
    const result=await cadStreamNext({next:async()=>({done:true,value:await consuming})},signal);
    alive();if(!complete)throw Error('CAD result consumer did not reach complete EOF');
    await check(true);alive();
    // Future owner may res.end/atomically publish ONLY after this promise resolves.
    return {value:result.value as T,metrics};
  }finally{
    active=false;controller.abort(Error('CAD complete result scope closed'));
    for(const iterator of iterators){try{void iterator.return?.().catch(()=>undefined);}catch{/* Preserve the original failure. */}}
  }
}

interface CompletePortOptions {
 store:Pick<PlatformBlobStore,'stream'>;authority:CadJobAuthorityOptions;
 readCurrent(context:PlatformOperationContext,jobId:string):Promise<{job:CadJobCheckpoint;revision:number}|null>;
}
type CompleteMetadata = CadCompleteQuantityResultMetadata | CadCompleteSceneResultMetadata;

/** CAD-owned closure: transports never receive a store, checkpoint, admission or blob reference. */
function createCadCompleteResultPort<Metadata extends CompleteMetadata>(options:CompletePortOptions,action:Metadata['action'],
 project:(job:CadJobCheckpoint,revision:number)=>Metadata) {
 return async function<T>(context:PlatformOperationContext,supplied:CadCompleteResultRequest,
  consume:(metadata:Readonly<Metadata>,chunks:AsyncIterable<Buffer>)=>Promise<T>):Promise<T> {
  return cadTimingRoot('result.execute',async()=>{
  const request=Object.freeze(structuredClone(supplied));
  const keys=['jobId','expectedRevision','fileId','sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision'];
  if(Object.keys(request).length!==keys.length||keys.some(key=>!Object.hasOwn(request,key))
   ||!Number.isSafeInteger(request.expectedRevision)||request.expectedRevision<1
   ||![request.jobId,request.fileId].every(value=>typeof value==='string'&&value.length>0&&value.length<=256)
   ||![request.sourceSha256,request.expectedCatalogSha256,request.expectedUnitPolicySha256,request.expectedEngineRevision].every(value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value)))throw Error('Invalid complete CAD result request');
  const apiName=context.operation?.apiName;
  if(context.surface!=='mcp'||!context.operation||apiName!=='platform.cad.jobs.result.v1'&&
    (action!=='scene'||apiName!==CAD_SCENE_IMAGE_OPERATION))throw Error('Exact MCP result contract required');
  const registry=options.authority.operations();if(!registry)throw Error('Result contract unavailable');
  registry.assertContract(context.operation,context.access,'mcp');
  const current=await options.readCurrent(context,request.jobId);if(!current)throw Error('CAD result unavailable');
  const job=current.job,source=job.source;
  if((job.version!=='cad-job-v1'&&job.version!=='cad-job-v2')||current.revision!==request.expectedRevision||job.action!==action
   ||!job.result||source.fileId!==request.fileId||source.sourceSha256!==request.sourceSha256
   ||source.catalogSha256!==request.expectedCatalogSha256||source.unitPolicySha256!==request.expectedUnitPolicySha256
   ||source.engine.revision!==request.expectedEngineRevision)throw Error('Complete result source or revision changed');
  const metadata=Object.freeze(project(job,current.revision));
  const result=await withVerifiedCadResult({store:options.store,authority:options.authority,job,revision:current.revision,context,action,
   readCurrent:()=>options.readCurrent(context,request.jobId)},chunks=>consume(metadata,chunks));
  registry.assertContract(context.operation,context.access,'mcp');context.signal?.throwIfAborted();return result.value;
  });
 };
}

const freezeSource=(source:CadJobCheckpoint['source'])=>Object.freeze({...structuredClone(source),engine:Object.freeze({...source.engine})});

export function createCadCompleteQuantityResultPort(options:CompletePortOptions) {
 return createCadCompleteResultPort<CadCompleteQuantityResultMetadata>(options,'quantity_export',(job,revision)=>{
  const artifact=job.result!;
  if(!isCadQuantityResultMediaType(artifact.mediaType))throw Error('Complete result format changed');
  return {kind:'cad.complete-quantity-result.v1',jobId:job.jobId,revision,action:'quantity_export',source:freezeSource(job.source),
   artifact:Object.freeze({sha256:artifact.sha256,sizeBytes:artifact.sizeBytes,mediaType:artifact.mediaType})};
 });
}

export function createCadCompleteSceneResultPort(options:CompletePortOptions) {
 return createCadCompleteResultPort<CadCompleteSceneResultMetadata>(options,'scene',(job,revision)=>{
  const artifact=job.result!,scene=artifact.scene;
  if(artifact.mediaType!=='application/gzip'||!validCadSceneReceipt(scene)||!scene.complete&&
    (job.allowPartialDisplay!==true||scene.version!=='cad-scene.v2'||scene.partialReasonCode!=='incomplete_source_geometry'))
   throw Error('CAD result has no admitted scene receipt');
  return {kind:CAD_SCENE_BINARY_DELIVERY,jobId:job.jobId,revision,attempt:job.attempt,action:'scene',source:freezeSource(job.source),
   artifact:Object.freeze({sha256:artifact.sha256,sizeBytes:artifact.sizeBytes,mediaType:'application/gzip',scene:Object.freeze({...scene})})};
 });
}
