import {apiFetch} from '../../../shared/api';
import type {PlatformMcpClient} from '../../../shared/platform-mcp';
import {CAD_TAKEOFF_DOWNLOAD_PATH,CAD_TAKEOFF_KIND,CAD_TAKEOFF_MAX_BYTES,CAD_TAKEOFF_MEDIA_TYPE,
  CAD_SOURCE_COPY_EVIDENCE_KIND,CAD_SOURCE_COPY_EVIDENCE_MAX_BYTES,CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE,type CadSourceCopyEvidenceSelection} from '#shared/agents';

export type CadCompleteQuantitySource={projectId:string;resourceId:string;resourceType:'upload-files';fileId:string;sourceSha256:string;expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
type Artifact={sha256:string;sizeBytes:number;mediaType:typeof CAD_TAKEOFF_MEDIA_TYPE|typeof CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE};
type Build={jobId:string;revision:number;attempt:number;status:string;engineStopConfirmed?:boolean;failureCode?:string;result?:Artifact};
export type CadCompleteQuantityTask=Readonly<{requestKey:string;jobId:string;revision:number;attempt:number;status:string;engineStopConfirmed?:boolean;failureCode?:string}>;
export type CadCompleteQuantityOutcome={status:'admission_unknown';requestKey:string}|{status:'published';requestKey:string;jobId:string;revision:number;artifact:Readonly<Artifact>};
export type CadCompleteQuantityProgress={phase:'queued'|'running'|'preparing_download'}
  |{phase:'downloading'|'verifying';receivedBytes:number;totalBytes:number};
export type CadCompleteQuantityExportOptions={
  client:Pick<PlatformMcpClient,'call'>;source:CadCompleteQuantitySource;requestKey:string;signal:AbortSignal;
  expectedFileName?:string;
  sourceCopyEvidence?:()=>CadSourceCopyEvidenceSelection;
  /** Must include authenticated identity/session epoch, project, resource and selected source. */
  isCurrentScope:()=>boolean;
  onProgress?:(progress:Readonly<CadCompleteQuantityProgress>)=>void;
  onTask?:(task:CadCompleteQuantityTask)=>void;
  /** Synchronous trusted UI sink. Create/download an object URL here and dispose it in the UI owner. */
  publish:(file:Blob,receipt:Extract<CadCompleteQuantityOutcome,{status:'published'}>)=>void;
};
export class CadCompleteQuantityExportError extends Error{
  constructor(message:string,readonly requestKey:string,readonly jobId?:string,readonly revision?:number){super(message);this.name='CadCompleteQuantityExportError';}
}
/** A validated native failure before artifact delivery. Callers may inspect the
 * same pinned job to decide whether an existing read-only path can proceed. */
export class CadCompleteQuantityJobFailure extends CadCompleteQuantityExportError{
  constructor(readonly task:CadCompleteQuantityTask){super('CAD export job failed before artifact delivery.',task.requestKey,task.jobId,task.revision);this.name='CadCompleteQuantityJobFailure';}
}
const DELIVERY_MS=120000,HASH=/^[a-f0-9]{64}$/;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\u0000-\u001f\u007f]/u.test(v);
const positive=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;
function validArtifact(v:unknown,mediaType:Artifact['mediaType']=CAD_TAKEOFF_MEDIA_TYPE):v is Artifact{
  const evidence=mediaType===CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE;
  return record(v)&&typeof v.sha256==='string'&&HASH.test(v.sha256)&&Number.isSafeInteger(v.sizeBytes)&&
    Number(v.sizeBytes)>=(evidence?0:1)&&Number(v.sizeBytes)<=(evidence?CAD_SOURCE_COPY_EVIDENCE_MAX_BYTES:CAD_TAKEOFF_MAX_BYTES)&&v.mediaType===mediaType;
}
const sameArtifact=(a:Artifact,b:Artifact)=>a.sha256===b.sha256&&a.sizeBytes===b.sizeBytes&&a.mediaType===b.mediaType;

/** One action instance admits at most once. Resume only performs authorized get/read; it never resubmits. */
export function createCadMcpCompleteQuantityExport(options:CadCompleteQuantityExportOptions){
  const selected=options.source,expectedFileName=options.expectedFileName;
  const source=Object.freeze({projectId:selected.projectId,resourceId:selected.resourceId,resourceType:selected.resourceType,fileId:selected.fileId,sourceSha256:selected.sourceSha256,expectedCatalogSha256:selected.expectedCatalogSha256,expectedUnitPolicySha256:selected.expectedUnitPolicySha256,expectedEngineRevision:selected.expectedEngineRevision}),requestKey=options.requestKey;
  if(expectedFileName!==undefined&&!id(expectedFileName))throw new Error('An exact CAD file name is required.');
  if(typeof requestKey!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(requestKey))throw new Error('A CAD request key must match [A-Za-z0-9_.:-]{1,128}.');
  if(![source.projectId,source.resourceId,source.fileId,requestKey].every(id)||source.resourceType!=='upload-files'||![source.sourceSha256,source.expectedCatalogSha256,source.expectedUnitPolicySha256,source.expectedEngineRevision].every(v=>HASH.test(v)))throw new Error('An exact CAD source, pins and stable request key are required.');
  let started=false,busy=false,admissionAttempted=false,acceptedJobId:string|undefined,acceptedBuild:Build|undefined,acceptedTask:CadCompleteQuantityTask|undefined;
  const error=(message:string,jobId?:string)=>new CadCompleteQuantityExportError(message,requestKey,jobId,acceptedTask?.revision);
  function check(signal:AbortSignal){signal.throwIfAborted();if(!options.isCurrentScope())throw error('CAD export scope changed.');}
  function progress(value:CadCompleteQuantityProgress,signal:AbortSignal){
    check(signal);
    // A display observer cannot alter an admission or verified-file outcome.
    try{options.onProgress?.(Object.freeze({...value}));}catch{/* Keep the original business outcome. */}
    check(signal);
  }
  function checkBuild(value:unknown,jobId?:string,prior?:Build):Build{
    if(!record(value)||value.action!=='quantity_export'||!id(value.jobId)||jobId!==undefined&&value.jobId!==jobId||!positive(value.revision)||!positive(value.attempt)||!record(value.source))throw error('CAD job identity is invalid.',jobId);
    const s=value.source,e=s.engine;
    if(expectedFileName!==undefined&&s.fileName!==expectedFileName)throw error('CAD job source file name changed.',jobId);
    if(s.projectId!==source.projectId||s.resourceId!==source.resourceId||s.resourceType!==source.resourceType||s.fileId!==source.fileId||s.sourceSha256!==source.sourceSha256||s.catalogSha256!==source.expectedCatalogSha256||s.unitPolicySha256!==source.expectedUnitPolicySha256||!record(e)||e.revision!==source.expectedEngineRevision)throw error('CAD job source or runtime pins changed.',jobId);
    if(prior&&(value.revision<prior.revision||value.attempt!==prior.attempt))throw error('CAD job revision or attempt changed.',jobId);
    if(prior?.status==='completed'&&(value.status!=='completed'||value.revision!==prior.revision||!validArtifact(value.result)||!prior.result||!sameArtifact(value.result,prior.result)))throw error('CAD completed artifact changed.',jobId);
    if(prior?.engineStopConfirmed===true&&['completed','failed','interrupted','canceled'].includes(prior.status)&&value.engineStopConfirmed!==true)throw error('CAD native stop confirmation changed.',jobId);
    if(typeof value.status!=='string'||!['queued','running','cancel_requested','completed','failed','canceled','interrupted'].includes(value.status))throw error('CAD job status is invalid.',jobId);
    if(value.status==='completed'&&!validArtifact(value.result))throw error('CAD result artifact is invalid.',jobId);
    if(value.engineStopConfirmed!==undefined&&typeof value.engineStopConfirmed!=='boolean')throw error('CAD native stop receipt is invalid.',jobId);
    return {jobId:value.jobId,revision:value.revision,attempt:value.attempt,status:value.status,
      ...(typeof value.engineStopConfirmed==='boolean'?{engineStopConfirmed:value.engineStopConfirmed}:{}),
      ...(record(value.failure)&&id(value.failure.code)?{failureCode:value.failure.code}:{}),
      ...(validArtifact(value.result)?{result:Object.freeze({...value.result})}:{})};
  }
  function observe(build:Build){
    acceptedJobId=build.jobId;acceptedBuild=build;
    acceptedTask=Object.freeze({requestKey,jobId:build.jobId,revision:build.revision,attempt:build.attempt,status:build.status,
      ...(build.engineStopConfirmed!==undefined?{engineStopConfirmed:build.engineStopConfirmed}:{}),
      ...(build.failureCode!==undefined?{failureCode:build.failureCode}:{})});
    try{options.onTask?.(acceptedTask);}catch{/* The validated native receipt remains available from task. */}
  }
  const pins={expectedCatalogSha256:source.expectedCatalogSha256,expectedUnitPolicySha256:source.expectedUnitPolicySha256,expectedEngineRevision:source.expectedEngineRevision};
  async function download(build:Build,signal:AbortSignal):Promise<CadCompleteQuantityOutcome>{
    const controller=new AbortController(),forward=()=>controller.abort(signal.reason),deadline=setTimeout(()=>controller.abort(error('CAD result delivery exceeded 120 seconds.',build.jobId)),DELIVERY_MS);
    signal.addEventListener('abort',forward,{once:true});if(signal.aborted)forward();
    const delivery=controller.signal,parts:Uint8Array[]=[];let merged:Uint8Array<ArrayBuffer>|undefined,reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
    const cancelRead=()=>{void reader?.cancel(delivery.reason).catch(()=>{});};delivery.addEventListener('abort',cancelRead,{once:true});
    try{
      progress({phase:'preparing_download'},delivery);
      const query=new URLSearchParams({...source,...pins,jobId:build.jobId,revision:String(build.revision)});
      const selection=options.sourceCopyEvidence?.();
      const mediaType=selection?CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE:CAD_TAKEOFF_MEDIA_TYPE;
      if(selection)query.set('representation',CAD_SOURCE_COPY_EVIDENCE_KIND);
      const response=await apiFetch(CAD_TAKEOFF_DOWNLOAD_PATH+'?'+query,{signal:delivery,redirect:'error',
        headers:{Accept:mediaType,...(selection?{'Content-Type':'application/json'}:{})},
        ...(selection?{method:'POST',body:JSON.stringify(selection)}:{})});
      try{check(delivery);}catch(e){void response.body?.cancel().catch(()=>{});throw e;}
      if(response.status!==200||response.redirected||response.headers.get('content-type')?.split(';')[0].trim()!==mediaType){void response.body?.cancel().catch(()=>{});throw error('CAD result download was refused.',build.jobId);}
      reader=response.body?.getReader();
      const encoded=response.headers.get('x-cad-result-metadata');
      if(!encoded||encoded.length>8192||!/^[A-Za-z0-9_-]+$/.test(encoded))throw error('CAD result metadata is invalid.',build.jobId);
      const decoded=Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      if(decoded.length>6144)throw error('CAD result metadata exceeds its bound.',build.jobId);
      const metadata:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decoded));
      if(!record(metadata)||metadata.kind!==(selection?CAD_SOURCE_COPY_EVIDENCE_KIND:CAD_TAKEOFF_KIND)||metadata.action!=='quantity_export'||metadata.jobId!==build.jobId||metadata.revision!==build.revision||!validArtifact(metadata.artifact,mediaType)||!build.result||(!selection&&!sameArtifact(metadata.artifact,build.result))||!record(metadata.source))throw error('CAD result metadata does not match its completed job.',build.jobId);
      const s=metadata.source;
      if(s.fileId!==source.fileId||s.sourceSha256!==source.sourceSha256||s.catalogSha256!==source.expectedCatalogSha256||s.unitPolicySha256!==source.expectedUnitPolicySha256||s.engineRevision!==source.expectedEngineRevision)throw error('CAD result metadata source changed.',build.jobId);
      const artifact=metadata.artifact;
      let size=0,reported=0;
      progress({phase:'downloading',receivedBytes:0,totalBytes:artifact.sizeBytes},delivery);
      while(reader){check(delivery);const next=await reader.read();check(delivery);if(next.done)break;size+=next.value.byteLength;if(size>artifact.sizeBytes)throw error('CAD result byte limit exceeded.',build.jobId);parts.push(new Uint8Array(next.value));
        if(size-reported>=1024*1024||size===artifact.sizeBytes){reported=size;progress({phase:'downloading',receivedBytes:size,totalBytes:artifact.sizeBytes},delivery);}}
      if(size!==artifact.sizeBytes)throw error('CAD result EOF size does not match.',build.jobId);
      progress({phase:'verifying',receivedBytes:size,totalBytes:artifact.sizeBytes},delivery);
      merged=new Uint8Array(size);let offset=0;for(const part of parts){merged.set(part,offset);offset+=part.length;part.fill(0);}parts.length=0;
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',merged)),b=>b.toString(16).padStart(2,'0')).join('');check(delivery);
      if(digest!==artifact.sha256)throw error('CAD result SHA-256 does not match.',build.jobId);
      const receipt=Object.freeze({status:'published' as const,requestKey,jobId:build.jobId,revision:build.revision,artifact:Object.freeze({...artifact})});
      const file=new Blob([merged],{type:mediaType});check(delivery);options.publish(file,receipt);return receipt;
    }finally{
      clearTimeout(deadline);signal.removeEventListener('abort',forward);delivery.removeEventListener('abort',cancelRead);for(const part of parts)part.fill(0);parts.length=0;merged?.fill(0);
      if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}
    }
  }
  async function run(admit:boolean,knownJobId?:string):Promise<CadCompleteQuantityOutcome>{
    if(busy)throw error('CAD export is already active.',knownJobId);busy=true;
    const controller=new AbortController(),forward=()=>controller.abort(options.signal.reason);options.signal.addEventListener('abort',forward,{once:true});if(options.signal.aborted)forward();
    const scopeTimer=setInterval(()=>{try{if(!options.isCurrentScope())controller.abort(error('CAD export scope changed.',knownJobId));}catch(cause){controller.abort(cause);}},100);
    const signal=controller.signal;
    try{
      check(signal);let build:Build;
      if(admit){
        let response:unknown;
        admissionAttempted=true;
        try{response=await options.client.call('platform.cad.jobs.submit.v1',{...pins,fileId:source.fileId,sourceSha256:source.sourceSha256,action:'quantity_export',idempotencyKey:requestKey},{signal,resourceId:source.resourceId,resourceType:source.resourceType});}
        catch{return {status:'admission_unknown',requestKey};}
        // A malformed admission may follow a committed side effect. Never replay it.
        try{build=checkBuild(record(response)?response.build:undefined);}catch{return {status:'admission_unknown',requestKey};}
      }else{
        if(!id(knownJobId))throw error('A known job id is required.');
        const response=await options.client.call<unknown>('platform.cad.jobs.get.v1',{...pins,jobId:knownJobId},{signal,resourceId:source.resourceId,resourceType:source.resourceType});check(signal);build=checkBuild(record(response)?response.build:undefined,knownJobId);
      }
      observe(build);
      for(;;){
        check(signal);
        if(build.status==='completed')return await download(build,signal);
        if(build.status==='failed'||build.status==='interrupted')throw new CadCompleteQuantityJobFailure(acceptedTask!);
        if(!['queued','running'].includes(build.status))throw error('CAD export job ended without a complete result.',build.jobId);
        progress({phase:build.status as 'queued'|'running'},signal);
        await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(signal.reason);},timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},250);signal.addEventListener('abort',abort,{once:true});});check(signal);
        const response=await options.client.call<unknown>('platform.cad.jobs.get.v1',{...pins,jobId:build.jobId},{signal,resourceId:source.resourceId,resourceType:source.resourceType});check(signal);build=checkBuild(record(response)?response.build:undefined,build.jobId,build);observe(build);
      }
    }finally{clearInterval(scopeTimer);options.signal.removeEventListener('abort',forward);busy=false;}
  }
  /** Cleanup stays on the accepted job's captured resource/source. It has its
   * own signal so closing a view cannot cancel the cleanup request itself. */
  async function refreshTask(signal:AbortSignal):Promise<CadCompleteQuantityTask>{
    signal.throwIfAborted();if(!acceptedJobId)throw error('No known CAD export job can be inspected.');
    const response=await options.client.call<unknown>('platform.cad.jobs.get.v1',{...pins,jobId:acceptedJobId},{signal,resourceId:source.resourceId,resourceType:source.resourceType});
    signal.throwIfAborted();const build=checkBuild(record(response)?response.build:undefined,acceptedJobId,acceptedBuild);observe(build);return acceptedTask!;
  }
  async function cancelKnownTask(signal:AbortSignal):Promise<CadCompleteQuantityTask>{
    const current=await refreshTask(signal);
    if(current.status!=='queued'&&current.status!=='running')return current;
    let response:unknown;
    try{response=await options.client.call<unknown>('platform.cad.jobs.cancel.v1',{...pins,jobId:current.jobId,expectedRevision:current.revision},{signal,resourceId:source.resourceId,resourceType:source.resourceType});}
    catch(error){
      // A fresh revision proves a CAS race or a committed lost response. Reuse
      // that receipt, without inferring the cause from human-readable text.
      const fresh=await refreshTask(signal);if(fresh.revision>current.revision)return fresh;throw error;
    }
    signal.throwIfAborted();const build=checkBuild(record(response)?response.build:undefined,current.jobId,acceptedBuild);observe(build);return acceptedTask!;
  }
  return {requestKey,get admissionAttempted(){return admissionAttempted;},get jobId(){return acceptedJobId;},get task(){return acceptedTask;},refreshTask,cancelKnownTask,start(){if(started)throw error('This action was already submitted; inspect its request key or resume its known job.');started=true;return run(true);},resume(jobId:string){started=true;return run(false,jobId);}};
}
