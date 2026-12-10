import type {PlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadCompleteQuantitySource,CadCompleteQuantityProgress} from './cadMcpCompleteQuantityExport';
import {reviewCadAreaSnapshot,sameCadAreaSource,type CadAreaEvidenceSummary} from './cadAreaSnapshotEvidence';
import {CAD_MCP_LEGACY_RESULT_WINDOW_BYTES,cadMcpResultWindowBytes,fillCadMcpResultWindows} from '../services/cadMcpResultWindows';
const MAX_BYTES=32*1024*1024,HASH=/^[a-f0-9]{64}$/u;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\u0000-\u001f\u007f]/u.test(v);
type Artifact={sha256:string;sizeBytes:number;mediaType:'application/gzip'};
type Build={jobId:string;revision:number;attempt:number;createdAt:string;status:string;source:Record<string,unknown>;result?:Artifact};
export type CadAreaSnapshotReceipt=Readonly<CadAreaEvidenceSummary&{status:'published';requestKey:string;jobId:string;revision:number;artifact:Readonly<Artifact>}>;
export type CadAreaSnapshotOutcome=CadAreaSnapshotReceipt|{status:'admission_unknown';requestKey:string};
export type CadAreaSnapshotOptions={client:Pick<PlatformMcpClient,'call'>&Partial<Pick<PlatformMcpClient,'listTools'>>;source:CadCompleteQuantitySource;requestKey:string;signal:AbortSignal;
 /** Include authenticated session epoch and exact project/resource/file selection. */
 isCurrentScope:()=>boolean;publish:(file:Blob,receipt:CadAreaSnapshotReceipt)=>void;
 onProgress?:(progress:Readonly<CadCompleteQuantityProgress>)=>void};
export class CadAreaSnapshotError extends Error{
 constructor(message:string,readonly requestKey:string,readonly jobId?:string){super(message);this.name='CadAreaSnapshotError';}
}
function artifact(v:unknown):v is Artifact{return object(v)&&Object.keys(v).length===3&&typeof v.sha256==='string'&&HASH.test(v.sha256)&&Number.isSafeInteger(v.sizeBytes)&&Number(v.sizeBytes)>0&&Number(v.sizeBytes)<=MAX_BYTES&&v.mediaType==='application/gzip';}
function sameArtifact(a:Artifact|undefined,b:Artifact|undefined){return !!a&&!!b&&a.sha256===b.sha256&&a.sizeBytes===b.sizeBytes&&a.mediaType===b.mediaType;}
/** Admits once; explicit resume reads a known job and never creates another.
 * Closing this reader stops delivery, without claiming the native job stopped. */
export function createCadMcpAreaSnapshot(options:CadAreaSnapshotOptions){
 const source=Object.freeze({...options.source}),requestKey=options.requestKey;
 if(typeof requestKey!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/u.test(requestKey)||![source.projectId,source.resourceId,source.fileId].every(id)||source.resourceType!=='upload-files'
  ||![source.sourceSha256,source.expectedCatalogSha256,source.expectedUnitPolicySha256,source.expectedEngineRevision].every(v=>typeof v==='string'&&HASH.test(v)))throw Error('Exact area source pins and stable request key are required.');
 let started=false,busy=false,acceptedJobId:string|undefined;
 const error=(message:string)=>new CadAreaSnapshotError(message,requestKey,acceptedJobId);
 const pins={expectedCatalogSha256:source.expectedCatalogSha256,expectedUnitPolicySha256:source.expectedUnitPolicySha256,expectedEngineRevision:source.expectedEngineRevision};
 function check(signal:AbortSignal){signal.throwIfAborted();if(!options.isCurrentScope())throw error('Area download scope changed.');}
 function readBuild(value:unknown,previous?:Build,jobId?:string):Build{
  if(!object(value)||value.action!=='table_snapshot'||!id(value.jobId)||jobId!==undefined&&value.jobId!==jobId||!Number.isSafeInteger(value.revision)||Number(value.revision)<1
   ||!Number.isSafeInteger(value.attempt)||Number(value.attempt)<1||!id(value.createdAt)||!Number.isFinite(Date.parse(value.createdAt))||!object(value.source))throw error('Area job identity changed.');
  const s=value.source,e=s.engine;
  if(!sameCadAreaSource(s,s)||![s.organizationId,s.spaceId,s.fileName].every(id)||!Number.isSafeInteger(s.sizeBytes)||Number(s.sizeBytes)<1||Number(s.sizeBytes)>200*1024*1024
   ||s.projectId!==source.projectId||s.resourceId!==source.resourceId||s.resourceType!==source.resourceType||s.fileId!==source.fileId||s.sourceSha256!==source.sourceSha256
   ||s.catalogSha256!==source.expectedCatalogSha256||s.unitPolicySha256!==source.expectedUnitPolicySha256||!object(e)||!id(e.provider)||e.revision!==source.expectedEngineRevision)throw error('Area job source or authority pins changed.');
  if(previous&&(value.jobId!==previous.jobId||value.attempt!==previous.attempt||value.createdAt!==previous.createdAt||Number(value.revision)<previous.revision||!sameCadAreaSource(s,previous.source)
    ||previous.status==='running'&&value.status==='queued'||previous.status==='completed'&&(value.status!=='completed'||value.revision!==previous.revision||!sameArtifact(value.result as Artifact,previous.result))))throw error('Area job attempt or terminal receipt changed.');
  if(typeof value.status!=='string'||!['queued','running','cancel_requested','canceled','failed','interrupted','completed'].includes(value.status)
   ||value.status==='completed'&&(value.engineStopConfirmed!==true||!artifact(value.result)))throw error('Area job has no confirmed complete artifact.');
  return {jobId:value.jobId,revision:Number(value.revision),attempt:Number(value.attempt),createdAt:value.createdAt,status:value.status,source:structuredClone(s),...(artifact(value.result)?{result:{...value.result}}:{})};
 }
 async function run(admit:boolean,knownJobId?:string):Promise<CadAreaSnapshotOutcome>{
  if(busy)throw error('Area download is already active.');busy=true;
  const controller=new AbortController(),forward=()=>controller.abort(options.signal.reason);options.signal.addEventListener('abort',forward,{once:true});if(options.signal.aborted)forward();
  const deadline=setTimeout(()=>controller.abort(error('Area download exceeded ten minutes.')),600000);
  const timer=setInterval(()=>{try{if(!options.isCurrentScope())controller.abort(error('Area download scope changed.'));}catch(cause){controller.abort(cause);}},125);
  const signal=controller.signal;let merged:Uint8Array<ArrayBuffer>|undefined;
  const requestScope={resourceId:source.resourceId,resourceType:source.resourceType};
  const call=async(name:string,input:Record<string,unknown>,requestSignal=signal)=>{
   check(requestSignal);const result=await options.client.call<unknown>(name,input,{...requestScope,signal:requestSignal});check(requestSignal);return result;
  };
  const get=async(jobId:string,previous?:Build)=>{const value=await call('platform.cad.jobs.get.v1',{...pins,jobId});return readBuild(object(value)?value.build:undefined,previous,jobId);};
  const progress=(value:CadCompleteQuantityProgress)=>{check(signal);try{options.onProgress?.(Object.freeze({...value}));}catch{}check(signal);};
  try{
   check(signal);let build:Build;
   if(admit){
    let value:unknown;
    try{value=await call('platform.cad.jobs.execute.v1',{...pins,fileId:source.fileId,sourceSha256:source.sourceSha256,action:'table_snapshot',table:'building_area_objects',idempotencyKey:requestKey});}
    catch{return {status:'admission_unknown',requestKey};}
    try{if(!object(value)||value.phase!=='admitted')throw error('Unknown area admission.');build=readBuild(value.build);}catch{return {status:'admission_unknown',requestKey};}
   }else{if(!id(knownJobId))throw error('A known area job is required.');build=await get(knownJobId);}
   acceptedJobId=build.jobId;let pollDelay=1000;
   while(build.status!=='completed'){
    if(!['queued','running'].includes(build.status))throw error('Area job ended without a complete artifact.');progress({phase:build.status as 'queued'|'running'});
    await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(wait);reject(signal.reason);},wait=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},pollDelay);signal.addEventListener('abort',abort,{once:true});});
    const previous=build;build=await get(build.jobId,build);
    // Each status read performs fresh original/current source authorization.
    // Back off only while its visible phase is unchanged; completion downloads
    // immediately, scope cancellation remains independently checked every 125ms.
    pollDelay=build.status===previous.status?Math.min(5000,pollDelay*2):1000;
   }
   progress({phase:'preparing_download'});const expected=build.result!;
   let windowBytes=CAD_MCP_LEGACY_RESULT_WINDOW_BYTES;
   if(expected.sizeBytes>windowBytes&&options.client.listTools){
    const tools=await options.client.listTools({...requestScope,signal});check(signal);
    windowBytes=cadMcpResultWindowBytes(tools);
   }
   merged=new Uint8Array(expected.sizeBytes);
   await fillCadMcpResultWindows(merged,windowBytes,{
    signal,
    onProgress:receivedBytes=>progress({phase:'downloading',receivedBytes,totalBytes:expected.sizeBytes}),
    read:async(offset,transferSignal)=>{
     const value=await call('platform.cad.jobs.result.v1',{...pins,jobId:build.jobId,offset,length:windowBytes},transferSignal);
     if(!object(value))throw error('Invalid area byte window.');
     const windowJob=readBuild(value.job,build,build.jobId);
     if(windowJob.revision!==build.revision||!sameArtifact(windowJob.result,expected)||value.encoding!=='base64'||value.offset!==offset||value.totalBytes!==expected.sizeBytes
      ||!Number.isSafeInteger(value.returnedBytes)||Number(value.returnedBytes)<1||Number(value.returnedBytes)>windowBytes||offset+Number(value.returnedBytes)>expected.sizeBytes
      ||typeof value.content!=='string'||value.content.length>4*Math.ceil(windowBytes/3)||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value.content))throw error('Area byte window identity, encoding or offset changed.');
     const raw=atob(value.content);
     if(raw.length!==value.returnedBytes||btoa(raw)!==value.content)throw error('Area byte window length changed.');
     return Uint8Array.from(raw,c=>c.charCodeAt(0));
    },
   });
   const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',merged)),v=>v.toString(16).padStart(2,'0')).join('');check(signal);
   if(sha!==expected.sha256)throw error('Area artifact SHA changed.');progress({phase:'verifying',receivedBytes:expected.sizeBytes,totalBytes:expected.sizeBytes});const summary=await reviewCadAreaSnapshot(merged,build.source,signal);check(signal);
   await get(build.jobId,build);check(signal);
   const receipt:CadAreaSnapshotReceipt=Object.freeze({...summary,status:'published',requestKey,jobId:build.jobId,revision:build.revision,artifact:Object.freeze({...expected})});
   const file=new Blob([merged],{type:'application/gzip'});check(signal);options.publish(file,receipt);return receipt;
  }finally{clearTimeout(deadline);clearInterval(timer);options.signal.removeEventListener('abort',forward);merged?.fill(0);busy=false;}
 }
 return {requestKey,get jobId(){return acceptedJobId;},start(){if(started)throw error('This area action was already submitted; resume its known job.');started=true;return run(true);},resume(jobId:string){started=true;return run(false,jobId);}};
}
