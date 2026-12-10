import { PlatformMcpError, type PlatformMcpToolDefinition } from "../../../shared/platform-mcp";
import type { CadProjectDrawing } from "../modeling/cadModelingContracts";
import type { CadPreviewArtifact } from "../../../shared/cad-preview/contracts";
import type {CadSourceDisplayAvailability} from '../source/cadSourceDisplayContracts';
import {readCadSourceDisplayAdmission} from '../source/cadSourceDisplayAdmission';
import {CadSceneDecodeError} from '../../../shared/cad-preview/CadSceneArtifactContent';
import {prepareCadScene2DInWorker} from './cadSceneValidationWorker';
import {bindPreparedCadScene} from '../../../shared/cad-preview/cadPreparedScene';
import {decodeCadSceneBase64} from '../../../shared/cad-preview/cadSceneBase64';
import {CAD_MCP_LEGACY_RESULT_WINDOW_BYTES,cadMcpResultWindowBytes,fillCadMcpResultWindows} from './cadMcpResultWindows';
import {cadDrawingCacheTail,type CadDrawingSceneCache} from './cadDrawingSceneCache';
import {CAD_SCENE_BINARY_DELIVERY,CAD_SCENE_BINARY_MAX_BYTES,CAD_SCENE_WAIT_OPERATION} from '#shared/agents';
import {readCadMcpSceneDelivery} from './cadMcpSceneDelivery';

export type CadPreviewMcpClient = { call<T=unknown>(name:string,input?:Record<string,unknown>,options?:{signal?:AbortSignal}):Promise<T>;listTools?(options?:{signal?:AbortSignal}):Promise<PlatformMcpToolDefinition[]> };
type Source = { projectId:string;resourceId:string;resourceType:string;fileId:string;fileName:string;sourceSha256:string;catalogSha256:string;unitPolicySha256:string;engine:{revision:string} };
type Receipt = { version:"cad-scene.v1"|"cad-scene.v2";complete:boolean;completenessScope:CadPreviewArtifact["completenessScope"];modelEntityCount:number;reachableEntityCount:number;layerCount:number;blockCount:number;uncompressedBytes:number;partialReasonCode?:"incomplete_source_geometry";partialReasonSha256?:string };
type Build = {jobId:string;status:string;revision:number;attempt:number;action:string;source:Source;engineStopConfirmed:boolean;failure?:{code:string};result?:{sha256:string;sizeBytes:number;mediaType:string;scene?:Receipt}};
type JobReply = {build:Build;sceneDelivery?:unknown};
export type CadPreviewScenePolicy='complete'|'partial-display';
export type CadPreviewTask=Build&{scenePolicy?:CadPreviewScenePolicy;intentId?:string};
export type CadVerifiedDrawingPreview={preview:CadPreviewArtifact;resultId:string};
export type CadPreviewTaskOptions={scenePolicy?:CadPreviewScenePolicy;intentId?:string;resume?:CadPreviewTask;onTask?:(task:CadPreviewTask)=>void;
  onVerified2D?:(value:CadVerifiedDrawingPreview)=>void;sceneCache?:CadDrawingSceneCache};
export class CadPreviewTaskError extends Error{
  readonly job:CadPreviewTask;
  constructor(message:string,job:CadPreviewTask){super(message);this.name='CadPreviewTaskError';this.job=structuredClone(job);}
}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
function fail(message:string):never{throw Error(message);}
function canonical(value:unknown):string{const sorted=(v:unknown):unknown=>Array.isArray(v)?v.map(sorted):record(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,sorted(x)])):v;return JSON.stringify(sorted(value));}
function sceneCacheKey(scenePolicy:CadPreviewScenePolicy,build:Build){
  return JSON.stringify([scenePolicy,build.jobId,build.revision,build.attempt,canonical(build.source),canonical(build.result)]);
}
async function sceneIdempotencyKey(projectId:string,file:CadProjectDrawing,pins:Record<string,string>,scenePolicy:CadPreviewScenePolicy,intentId?:string){
  const bytes=new TextEncoder().encode(canonical({projectId,resourceId:file.resourceId,resourceType:'upload-files',fileId:file.fileId,fileName:file.name,sourceSha256:file.sha256,...pins,action:'scene',allowPartialDisplay:scenePolicy==='partial-display',...(intentId===undefined?{}:{intentId})}));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return 'drawing-preview:'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
const LIMIT=64*1024*1024;
/** Reject an invalid complete-scene receipt before capabilities or payload reads. */
function admitSceneArtifact(build:Build,scenePolicy:CadPreviewScenePolicy){
  const artifact=build.result,receipt=artifact?.scene;
  if(!artifact||!receipt||build.engineStopConfirmed!==true||artifact.mediaType!=="application/gzip"||typeof receipt.complete!=='boolean'||!receipt.complete&&scenePolicy!=='partial-display')fail("The CAD task has no complete native display receipt; artifact EOF is not drawing coverage.");
  if(!Number.isSafeInteger(artifact.sizeBytes)||artifact.sizeBytes<=0||artifact.sizeBytes>LIMIT||typeof artifact.sha256!=='string'||!/^[a-f0-9]{64}$/.test(artifact.sha256))fail("Invalid CAD artifact bounds or digest.");
  if(!["cad-scene.v1","cad-scene.v2"].includes(receipt.version)||!["model_and_reachable_blocks","model_and_all_block_definitions","all_source_entities"].includes(receipt.completenessScope)
    ||![receipt.uncompressedBytes,receipt.modelEntityCount,receipt.reachableEntityCount,receipt.layerCount,receipt.blockCount].every(value=>Number.isSafeInteger(value)&&value>=0)||receipt.uncompressedBytes===0||receipt.uncompressedBytes>512*1024*1024||receipt.reachableEntityCount<receipt.modelEntityCount)fail("Invalid native scene display receipt.");
  if(receipt.complete){if(receipt.partialReasonCode!==undefined||receipt.partialReasonSha256!==undefined)fail('A complete CAD scene cannot carry partial-source reason fields.');}
  else if(receipt.version!=='cad-scene.v2'||receipt.partialReasonCode!=='incomplete_source_geometry'||typeof receipt.partialReasonSha256!=='string'||!/^[a-f0-9]{64}$/.test(receipt.partialReasonSha256))fail('A partial CAD scene requires its exact native incomplete-source reason and digest.');
  return {artifact,receipt};
}
function matchSource(source:Source,projectId:string,file:CadProjectDrawing,pins:{expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string}){
  if(!source||source.projectId!==projectId||source.resourceId!==file.resourceId||source.resourceType!=="upload-files"||source.fileId!==file.fileId||source.fileName!==file.name||source.sourceSha256!==file.sha256
    ||source.catalogSha256!==pins.expectedCatalogSha256||source.unitPolicySha256!==pins.expectedUnitPolicySha256||source.engine?.revision!==pins.expectedEngineRevision)fail("The CAD task source, unit policy or native release changed.");
}
function wait(signal?:AbortSignal){return new Promise<void>((resolve,reject)=>{signal?.throwIfAborted();const done=()=>{signal?.removeEventListener("abort",abort);resolve();},timer=setTimeout(done,700),abort=()=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);reject(signal?.reason??new DOMException("Aborted","AbortError"));};signal?.addEventListener("abort",abort,{once:true});});}
async function readOptionalCapabilities(client:CadPreviewMcpClient,signal?:AbortSignal):Promise<PlatformMcpToolDefinition[]|null>{
  try{return await client.listTools?.({signal})??null;}
  catch(error){
    signal?.throwIfAborted();
    if(error instanceof PlatformMcpError&&error.kind==='rpc'&&record(error.details)&&error.details.code===-32603)return null;
    throw error;
  }
}
function decodeBase64(value:string,maxBytes:number){if(typeof value!=="string"||value.length>4*Math.ceil(maxBytes/3)||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))return fail("Invalid CAD artifact byte encoding.");const bytes=decodeCadSceneBase64(value);if(encodeBase64(bytes)!==value)return fail("Invalid CAD artifact encoding.");return bytes;}
function encodeBase64(bytes:Uint8Array){let value="";for(let offset=0;offset<bytes.length;offset+=32768)value+=String.fromCharCode(...bytes.subarray(offset,offset+32768));return btoa(value);}

/** Uses only canonical MCP CAD operations. Display bytes never establish approved quantities. */
export async function loadCadMcpDrawingPreview(client:CadPreviewMcpClient,projectId:string,file:CadProjectDrawing,signal?:AbortSignal,options?:CadPreviewTaskOptions):Promise<CadVerifiedDrawingPreview&{sourceDisplay:CadSourceDisplayAvailability}>{
  const scenePolicy=options?.scenePolicy===undefined?'complete':options.scenePolicy;
  if(scenePolicy!=='complete'&&scenePolicy!=='partial-display')fail('Invalid CAD scene display policy.');
  const resume=options?.resume?structuredClone(options.resume):undefined,onTask=options?.onTask,sceneCache=options?.sceneCache;
  // Local opaque intent only: the hook owns its lifecycle; never mint or retry here.
  const requestedIntent=options?.intentId;
  const validIntent=(value:unknown):value is string=>typeof value==='string'&&value.length>=16&&value.length<=128&&!/[^A-Za-z0-9_-]/u.test(value);
  if(requestedIntent!==undefined&&!validIntent(requestedIntent)||resume?.intentId!==undefined&&!validIntent(resume.intentId))fail('Invalid CAD preview intent ID.');
  if(resume&&requestedIntent!==undefined&&requestedIntent!==resume.intentId)fail('The original CAD task intent differs from this request.');
  const intentId=resume?resume.intentId:requestedIntent;
  if(resume&&(resume.scenePolicy===undefined?'complete':resume.scenePolicy)!==scenePolicy)fail('The original CAD task display policy differs from this explicit request.');
  const taskReceipt=(build:Build):CadPreviewTask=>({...structuredClone(build),scenePolicy,...(intentId===undefined?{}:{intentId})});
  const originalBuild=resume?structuredClone(resume):undefined;if(originalBuild){delete originalBuild.scenePolicy;delete originalBuild.intentId;}
  signal?.throwIfAborted();
  // A completed, cached scene can reopen through one fresh result proof. The
  // result call checks the original credential, current source pins and job
  // revision, and verifies the artifact through EOF before releasing its window.
  const completedResume=originalBuild?.status==='completed'&&originalBuild.engineStopConfirmed&&originalBuild.result&&
    sceneCache?.get(sceneCacheKey(scenePolicy,originalBuild))?originalBuild:undefined;
  let authority:Pick<Source,'catalogSha256'|'unitPolicySha256'|'engine'>;
  if(completedResume)authority=completedResume.source;
  else{
    const catalog=await client.call<typeof authority&{value:{files:{fileId:string;sha256:string}[];truncated?:boolean}}>("platform.cad.files.list.v1",{limit:100},{signal});
    const listed=catalog.value?.files?.find(item=>item.fileId===file.fileId);
    if(listed?listed.sha256!==file.sha256:catalog.value?.truncated!==true)fail("The selected drawing or its SHA is absent from the current authorized CAD catalog.");
    authority=catalog;
  }
  const pins={expectedCatalogSha256:authority.catalogSha256,expectedUnitPolicySha256:authority.unitPolicySha256,expectedEngineRevision:authority.engine?.revision};
  if(!Object.values(pins).every(value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)))fail("The CAD catalog did not provide verified source, unit and engine pins.");
  let admitted:JobReply;
  if(resume){matchSource(resume.source,projectId,file,pins);if(resume.action!=='scene'||typeof resume.jobId!=='string'||!resume.jobId||resume.jobId.length>256)fail('Invalid original CAD task receipt.');}
  const idempotencyKey=resume?undefined:await sceneIdempotencyKey(projectId,file,pins,scenePolicy,intentId);signal?.throwIfAborted();
  if(completedResume)admitted={build:completedResume};
  else{
    try{admitted=resume?await client.call('platform.cad.jobs.get.v1',{...pins,jobId:resume.jobId},{signal}):await client.call("platform.cad.jobs.submit.v1",{...pins,fileId:file.fileId,sourceSha256:file.sha256,action:"scene",allowPartialDisplay:scenePolicy==='partial-display',idempotencyKey},{signal});}
    catch(error){if(!resume&&/403|forbidden|write|permission|denied/i.test(error instanceof Error?error.message:String(error)))throw Error("Current drawing parsing requires project write permission. No legacy preview fallback was used.");throw error;}
  }
  let build=admitted.build;const jobId=build?.jobId;if(!jobId||resume&&jobId!==resume.jobId)fail("The CAD parser did not return its native task receipt.");
  let previous=originalBuild;
  let tools:PlatformMcpToolDefinition[]|null|undefined;
  const started=Date.now();
  for(;;){
    matchSource(build.source,projectId,file,pins);
    if(build.jobId!==jobId||build.action!=="scene")fail("The CAD task identity changed.");
    if(resume&&canonical(build.source)!==canonical(resume.source))fail('The original CAD task source context changed.');
    if(!Number.isSafeInteger(build.revision)||build.revision<0||!Number.isSafeInteger(build.attempt)||build.attempt<1||typeof build.engineStopConfirmed!=='boolean'
      ||previous&&(build.revision<previous.revision||build.attempt!==previous.attempt||build.revision===previous.revision&&canonical(build)!==canonical(previous)))fail('Invalid CAD task revision, attempt or stop receipt.');
    previous=structuredClone(build);
    if(!completedResume)onTask?.(taskReceipt(build));
    signal?.throwIfAborted();
    if(build.status==="completed")break;
    if(!["queued","running","cancel_requested"].includes(build.status))throw new CadPreviewTaskError(`The native drawing task did not complete (${build.failure?.code??build.status}).`,taskReceipt(build));
    if(Date.now()-started>10*60*1000)throw new CadPreviewTaskError("The native drawing task is still pending; its completion was not assumed.",taskReceipt(build));
    if(tools===undefined)tools=await readOptionalCapabilities(client,signal);
    signal?.throwIfAborted();
    const waitAdvertised=tools?.some(tool=>tool.name===CAD_SCENE_WAIT_OPERATION);
    if(!waitAdvertised)await wait(signal);
    admitted=await client.call<JobReply>(waitAdvertised?CAD_SCENE_WAIT_OPERATION:"platform.cad.jobs.get.v1",{...pins,jobId},{signal});
    build=admitted.build;
  }
  const completed=structuredClone(build),{artifact,receipt}=admitSceneArtifact(completed,scenePolicy);
  let readLength=CAD_MCP_LEGACY_RESULT_WINDOW_BYTES,unitInspectionAdvertised=false;
  if(tools===undefined)tools=await readOptionalCapabilities(client,signal);
  signal?.throwIfAborted();
  if(tools){
    readLength=cadMcpResultWindowBytes(tools);
    if(receipt.version==='cad-scene.v2'){
      const unitInspections=tools.filter(tool=>record(tool)&&tool.name==='platform.cad.units.inspect.v1');
      if(unitInspections.length>1)fail('Ambiguous MCP CAD source-unit inspection capability.');
      unitInspectionAdvertised=unitInspections.length===1;
    }
  }
  const completedSource=canonical(completed.source),artifactReceipt=canonical(artifact);
  const readWindow=async(offset:number,transferSignal?:AbortSignal)=>{
    const window = await client.call<{job:Build;content:string;encoding:string;offset:number;returnedBytes:number;totalBytes:number}>(
      "platform.cad.jobs.result.v1", {...pins, jobId, offset, length:readLength}, {signal:transferSignal},
    );
    transferSignal?.throwIfAborted();
    matchSource(window.job.source,projectId,file,pins);
    if(window.job.jobId!==jobId||window.job.status!=="completed"||window.job.revision!==completed.revision||window.job.attempt!==completed.attempt||window.job.action!==completed.action||window.job.engineStopConfirmed!==true
      ||canonical(window.job.source)!==completedSource||canonical(window.job.result)!==artifactReceipt||window.encoding!=="base64"||window.offset!==offset||window.totalBytes!==artifact.sizeBytes)fail("The CAD artifact receipt or byte window changed.");
    const chunk = decodeBase64(window.content, readLength);
    if(chunk.length!==window.returnedBytes||!Number.isSafeInteger(window.returnedBytes))fail("The CAD artifact byte window is incomplete.");
    return chunk;
  };
  const cacheKey=sceneCache ? sceneCacheKey(scenePolicy,completed) : undefined;
  const cached=cacheKey ? sceneCache?.get(cacheKey) : undefined;
  let data:string,cacheTail:Uint8Array|undefined;
  if(cached){
    // Even a tiny EOF window requires the original credential and verifies
    // the entire stored artifact on the server. A cached receipt alone never grants access.
    const suffix=cached.tail.subarray(Math.max(0,cached.tail.length-readLength));
    const probe=await readWindow(artifact.sizeBytes-suffix.length,signal);
    if(probe.length!==suffix.length||probe.some((byte,index)=>byte!==suffix[index]))fail('The cached CAD artifact no longer matches the verified result.');
    data=cached.data;
    cacheTail=cached.tail;
  }else{
    let bytes:Uint8Array<ArrayBuffer>;
    if(admitted.sceneDelivery===CAD_SCENE_BINARY_DELIVERY&&artifact.sizeBytes<=CAD_SCENE_BINARY_MAX_BYTES){
      bytes=await readCadMcpSceneDelivery({...pins,projectId,resourceId:file.resourceId,fileId:file.fileId,sourceSha256:file.sha256,
        jobId,revision:completed.revision,attempt:completed.attempt,artifact:{...artifact,scene:receipt}},signal);
    }else{
      bytes=new Uint8Array(artifact.sizeBytes);
      await fillCadMcpResultWindows(bytes,readLength,{signal,largePreview:true,read:readWindow});
    }
    data=encodeBase64(bytes);
    if(cacheKey)cacheTail=cadDrawingCacheTail(data,bytes);
  }
  const preparedPreview=cached?.preparedPreview;
  const preview=preparedPreview??({...(receipt.complete?{kind:"cad_scene",complete:true}:{kind:"cad_partial_scene",complete:false,partialReasonCode:receipt.partialReasonCode!,partialReasonSha256:receipt.partialReasonSha256!}),displayOnly:true,quantityEligible:false,version:receipt.version,encoding:"gzip+base64",data,payloadSha256:artifact.sha256,drawingId:file.fileId,drawingSourceSha256:file.sha256,fileName:file.name,relativePath:file.name,compressedBytes:artifact.sizeBytes,uncompressedBytes:receipt.uncompressedBytes,modelEntityCount:receipt.modelEntityCount,reachableEntityCount:receipt.reachableEntityCount,layerCount:receipt.layerCount,blockCount:receipt.blockCount,completenessScope:receipt.completenessScope} satisfies CadPreviewArtifact&{displayOnly:true;quantityEligible:false});
  if(!preparedPreview){
    let preparedContent:ArrayBuffer|undefined;
    try{preparedContent=await prepareCadScene2DInWorker(preview,signal);}
    catch(error){
      signal?.throwIfAborted();
      // Preserve the existing service diagnostic for mismatched scene coverage.
      if(error instanceof CadSceneDecodeError&&error.code==='source_coverage')throw new Error('The drawing scene does not match its exact native source or coverage receipt.',{cause:error});
      throw error;
    }
    signal?.throwIfAborted();
    if(preparedContent)bindPreparedCadScene(preview,preparedContent);
  }
  signal?.throwIfAborted();
  if(completedResume)onTask?.(taskReceipt(completed));
  signal?.throwIfAborted();
  const verified={resultId:jobId,preview};
  let sourceDisplay:CadSourceDisplayAvailability;
  if(receipt.version!=='cad-scene.v2')sourceDisplay={kind:'unavailable',reason:'legacy_scene'};
  else if(!unitInspectionAdvertised)sourceDisplay={kind:'unavailable',reason:'inspection_unavailable'};
  else{
    // Raw drawing coordinates are sufficient for a verified, read-only 2D frame.
    // The returned result still requires the exact unit inspection and source binding.
    options?.onVerified2D?.(verified);
    signal?.throwIfAborted();
    const inspection=await client.call('platform.cad.units.inspect.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256},{signal});
    signal?.throwIfAborted();
    sourceDisplay=readCadSourceDisplayAdmission(inspection,{projectId,file,pins,jobId,payloadSha256:artifact.sha256,jobSource:completed.source});
  }
  signal?.throwIfAborted();
  if(cacheTail && cacheKey && !preparedPreview)sceneCache?.remember(cacheKey,data,cacheTail,preview);
  return {...verified,sourceDisplay};
}
