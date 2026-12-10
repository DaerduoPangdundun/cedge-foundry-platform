import {createHash} from 'node:crypto';
import {cadSceneCompletenessScope,type CadSceneCompletenessScope} from '#shared/agents';
import {validCadSceneReceipt} from '../cad_scene_receipt.js';

export type BinaryCadSceneArtifact = {
  version:string;encoding:'gzip';payloadBytes:Buffer;drawingId:string;drawingSourceSha256:string;
  fileName:string;relativePath:string;modelEntityCount:number;reachableEntityCount:number;
  layerCount:number;blockCount:number;compressedBytes:number;uncompressedBytes:number;
  completenessScope:CadSceneCompletenessScope;
} & ({kind:'cad_scene';complete:true}|{
  kind:'cad_partial_scene';complete:false;displayOnly:true;quantityEligible:false;
  partialReasonCode:'incomplete_source_geometry';partialReasonSha256:string;
});
export class CadSceneResponseError extends Error {
  constructor(readonly category:'metadata'|'source'|'integrity'|'http'|'coverage',message:string,options?:ErrorOptions,readonly httpStatus?:number){super(message,options);this.name='CadSceneResponseError';}
}
// The connector emits this receipt only after its source-scoped native extraction
// returns and the indexed first chunk passes the source and payload checks.
class CadIncompleteSceneReceiptError extends CadSceneResponseError {
  constructor(){super('coverage','Complete CAD preview is unavailable because source coverage is incomplete.',undefined,422);}
}
export function isCadIncompleteSceneReceipt(error:unknown):boolean {
  return error instanceof CadIncompleteSceneReceiptError;
}
function hasIncompleteSceneReceipt(response:Response,text:string,sourceSha256:string):boolean {
  if(response.status!==422||response.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return false;
  let value:unknown;
  try{value=JSON.parse(text);}catch{return false;}
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const receipt=value as Record<string,unknown>;
  const {ok,error,sourceSha256:source,sceneComplete,quantityEligible,sceneCompletenessScope,partialReasonCode,partialReasonSha256}=receipt;
  return ok===false&&error==='cad_scene_incomplete'&&/^[a-f0-9]{64}$/.test(sourceSha256)&&source===sourceSha256
    &&sceneComplete===false&&quantityEligible===false&&typeof sceneCompletenessScope==='string'&&!!cadSceneCompletenessScope(sceneCompletenessScope)
    &&partialReasonCode==='incomplete_source_geometry'&&typeof partialReasonSha256==='string'&&/^[a-f0-9]{64}$/.test(partialReasonSha256);
}
/** Relinquish this HTTP body without treating cancellation as native completion. */
export function discardCadSceneResponse(response:Response){try{void response.body?.cancel().catch(()=>undefined);}catch{/* Preserve the original failure. */}}

/** This reader never waits for a transport's possibly unresponsive cancel hook. */
async function boundedBytes(response:Response,limit:number,label:string,signal?:AbortSignal):Promise<Buffer>{
 signal?.throwIfAborted();
 const declared=response.headers.get('content-length')?.trim();
 if(declared&&/^\d+$/.test(declared)&&Number(declared)>limit)throw new CadSceneResponseError('integrity',`${label} response exceeded ${limit} bytes.`);
 if(!response.body)return Buffer.alloc(0);
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0,rejectAbort:((reason:unknown)=>void)|undefined;
 const aborted=new Promise<never>((_,reject)=>{rejectAbort=reject;});
 const cancel=()=>{try{void reader.cancel().catch(()=>undefined);}catch{/* Preserve the original failure. */}};
 const abort=()=>{rejectAbort?.(signal!.reason);cancel();};
 signal?.addEventListener('abort',abort,{once:true});
 try{
  signal?.throwIfAborted();
  while(true){
   const chunk=await Promise.race([reader.read(),aborted]);signal?.throwIfAborted();
   if(chunk.done)break;
   total+=chunk.value.byteLength;
   if(total>limit)throw new CadSceneResponseError('integrity',`${label} response exceeded ${limit} bytes.`);
   chunks.push(chunk.value);
  }
  return Buffer.concat(chunks,total);
 }finally{signal?.removeEventListener('abort',abort);cancel();reader.releaseLock();}
}

/** Validates response bytes and explicit source-bound receipts. HTTP status alone carries no settlement evidence. */
export async function readCadSceneResponse(response:Response,input:{fileName:string;expectedSourceSha256:string;allowPartialDisplay?:boolean;signal?:AbortSignal}):Promise<BinaryCadSceneArtifact>{
 const {signal}=input;
 try{
  signal?.throwIfAborted();
  if(!response.ok){
   const message=new TextDecoder().decode(await boundedBytes(response,64*1024,'CAD scene error',signal));
   if(input.allowPartialDisplay!==true&&hasIncompleteSceneReceipt(response,message,input.expectedSourceSha256))
    throw new CadIncompleteSceneReceiptError();
   throw new CadSceneResponseError('http',`CAD scene request failed (HTTP ${response.status}): ${message||'unknown connector error'}`,undefined,response.status);
  }
  const sourceSha256=response.headers.get('x-cad-source-sha256')??'';
  if(!/^[a-f0-9]{64}$/.test(sourceSha256)||sourceSha256!==input.expectedSourceSha256)throw new CadSceneResponseError('source','CAD scene source identity verification failed');
  const completenessScope=cadSceneCompletenessScope(response.headers.get('x-cad-scene-completeness-scope')??'model_and_reachable_blocks');
  if(!completenessScope)throw new CadSceneResponseError('metadata','CAD scene completeness scope is unavailable or inconsistent');
  const completeHeader=response.headers.get('x-cad-scene-complete');
  if(completeHeader!==null&&completeHeader!=='true'&&completeHeader!=='false')throw new CadSceneResponseError('metadata','CAD scene completeness declaration is inconsistent');
  const complete=completeHeader!=='false',partialReasonCode=response.headers.get('x-cad-partial-reason-code'),partialReasonSha256=response.headers.get('x-cad-partial-reason-sha256');
  if(!complete&&(input.allowPartialDisplay!==true||partialReasonCode!=='incomplete_source_geometry'||!/^[a-f0-9]{64}$/.test(partialReasonSha256??'')||response.headers.get('x-cad-scene-completeness-scope')===null))
   throw new CadSceneResponseError('metadata','Partial CAD scene requires explicit display policy and native source coverage evidence');
  const integer=(name:string)=>{const value=response.headers.get(name);return value!==null&&/^\d+$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):NaN;};
  const version=response.headers.get('x-cad-scene-version')??'cad-scene.v1',drawingId=response.headers.get('x-cad-drawing-id')??`cad-drawing:${sourceSha256.slice(0,32)}`;
  const receipt={version,complete,completenessScope,modelEntityCount:integer('x-cad-model-entity-count'),reachableEntityCount:integer('x-cad-reachable-entity-count'),layerCount:integer('x-cad-layer-count'),blockCount:integer('x-cad-block-count'),uncompressedBytes:integer('x-cad-uncompressed-bytes'),...(partialReasonCode!==null?{partialReasonCode}:{}),...(partialReasonSha256!==null?{partialReasonSha256}:{})};
  if(!validCadSceneReceipt(receipt)||drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||!complete&&(response.headers.get('x-cad-scene-version')===null||response.headers.get('x-cad-drawing-id')===null||receipt.modelEntityCount<1||receipt.layerCount<1))
   throw new CadSceneResponseError('metadata',complete?'Native CAD scene display receipt is invalid.':'Partial CAD scene protocol, identity or coverage counts are inconsistent');
  const payloadBytes=await boundedBytes(response,256*1024*1024,'CAD scene',signal);
  if(!payloadBytes.length||response.headers.get('x-content-sha256')!==createHash('sha256').update(payloadBytes).digest('hex')||payloadBytes[0]!==0x1f||payloadBytes[1]!==0x8b)
   throw new CadSceneResponseError('integrity','CAD scene binary artifact failed integrity verification');
  signal?.throwIfAborted();
  const qualification=complete?{kind:'cad_scene',complete:true} as const:{kind:'cad_partial_scene',complete:false,displayOnly:true,quantityEligible:false,partialReasonCode:'incomplete_source_geometry',partialReasonSha256:partialReasonSha256!} as const;
  return {...receipt,...qualification,encoding:'gzip',payloadBytes,drawingId,drawingSourceSha256:sourceSha256,fileName:input.fileName,relativePath:input.fileName,compressedBytes:payloadBytes.length};
 }catch(error){discardCadSceneResponse(response);signal?.throwIfAborted();throw error;}
}
