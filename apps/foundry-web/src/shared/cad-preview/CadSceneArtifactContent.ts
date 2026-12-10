import {admitSourceOpacity,type SourceOpacityContext,type AdmittedSourceOpacity} from './cadSourceOpacityMetadata';
import {decodeCadSceneBase64} from './cadSceneBase64';
import type { CadPreviewArtifact, CadPreviewScene as Scene } from "./contracts";

export type CadSceneDecodeErrorCode = "metadata" | "transport" | "integrity" | "protocol" | "source_coverage" | "source_display";

/** Stable failure classification; messages remain suitable for existing callers. Cancellation is never wrapped. */
export class CadSceneDecodeError extends Error {
  readonly code: CadSceneDecodeErrorCode;
  constructor(code: CadSceneDecodeErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CadSceneDecodeError";
    this.code = code;
  }
}
function decodeFailure(error: unknown, code: CadSceneDecodeErrorCode, signal?: AbortSignal): never {
  signal?.throwIfAborted();
  if (error instanceof CadSceneDecodeError) throw error;
  throw new CadSceneDecodeError(code, error instanceof Error ? error.message : String(error), {cause:error});
}

/** Stop waiting promptly; a late transport response still has to relinquish its body. */
function sceneStep<T>(pending:Promise<T>,signal?:AbortSignal,discard?:(value:T)=>void):Promise<T>{
  if(!signal)return pending;
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
    pending.then(value=>{signal.removeEventListener('abort',abort);if(signal.aborted){discard?.(value);reject(signal.reason);}else resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}
function discardResponse(response:Response,reason?:unknown){try{void response.body?.cancel(reason).catch(()=>undefined);}catch{/* Preserve the original cancellation even if a transport cleanup throws. */}}

/** Cancellation closes pending reads immediately, even if an upstream cancel hook never settles. */
async function sceneBytes(stream:ReadableStream<Uint8Array>,limit:number,message:string,signal?:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
  const reader=stream.getReader(),chunks:Uint8Array[]=[];let length=0,cancelled=false;
  const cancel=()=>{if(!cancelled){cancelled=true;void reader.cancel(signal?.reason).catch(()=>undefined);}};
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    signal?.throwIfAborted();
    for(;;){
      const next=await reader.read();signal?.throwIfAborted();if(next.done)break;
      length+=next.value.byteLength;if(length>limit)throw new CadSceneDecodeError("integrity",message);chunks.push(next.value);
    }
  }finally{signal?.removeEventListener('abort',cancel);cancel();reader.releaseLock();}
  signal?.throwIfAborted();
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}

/** Both complete and partial displays must match bounded source receipts; display bytes do not establish quantities. */
async function decodeCadSceneArtifactCore(
  preview: CadPreviewArtifact,
  readPayload: (url: string, options?:{signal?:AbortSignal}) => Promise<Response>,
  signal?:AbortSignal,
  opacityContext?:SourceOpacityContext,
): Promise<{scene:Scene;metadata?:AdmittedSourceOpacity;content:ArrayBuffer}> {
  signal?.throwIfAborted();
  const partial = preview.kind === "cad_partial_scene";
  const label = partial ? "Partial CAD scene" : "CAD scene";
  if (!Number.isSafeInteger(preview.compressedBytes) || preview.compressedBytes <= 0 || preview.compressedBytes > 256 * 1024 * 1024
    || !Number.isSafeInteger(preview.uncompressedBytes) || preview.uncompressedBytes <= 0 || preview.uncompressedBytes > 512 * 1024 * 1024
    || ![preview.modelEntityCount, preview.reachableEntityCount, preview.layerCount, preview.blockCount].every(value => Number.isSafeInteger(value) && value >= 0)
    || preview.reachableEntityCount < preview.modelEntityCount || !/^[a-f0-9]{64}$/.test(preview.drawingSourceSha256)
    || preview.payloadSha256 !== undefined && !/^[a-f0-9]{64}$/.test(preview.payloadSha256))
    throw new CadSceneDecodeError("metadata",`${label} has invalid source or size metadata.`);
  let bytes: Uint8Array<ArrayBuffer>;
  if (preview.encoding === "gzip") {
    const response = await sceneStep(signal?readPayload(preview.payloadUrl!,{signal}):readPayload(preview.payloadUrl!),signal,response=>discardResponse(response,signal?.reason));
    if(signal?.aborted){discardResponse(response,signal.reason);signal.throwIfAborted();}
    if (!response.ok) throw new CadSceneDecodeError("transport",`CAD scene request failed (${response.status}).`);
    if (!response.body) throw new CadSceneDecodeError("transport",`${label} payload is missing.`);
    bytes=await sceneBytes(response.body,preview.compressedBytes,`${label} payload size is inconsistent.`,signal);
    if (bytes.byteLength !== preview.compressedBytes) throw new CadSceneDecodeError("integrity",`${label} payload size is inconsistent.`);
  } else {
    if (typeof preview.data !== "string" || preview.data.length > 4 * Math.ceil(preview.compressedBytes / 3)
      || preview.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(preview.data))
      throw new CadSceneDecodeError("integrity",`${label} payload encoding is invalid.`);
    bytes = decodeCadSceneBase64(preview.data);
  }
  const gzipBuffer = bytes.buffer;
  if (bytes.byteLength !== preview.compressedBytes) throw new CadSceneDecodeError("integrity",`${label} payload size is inconsistent.`);
  if (preview.payloadSha256) {
    const digest = await sceneStep(crypto.subtle.digest("SHA-256", gzipBuffer),signal);
    signal?.throwIfAborted();
    const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
    if (sha256 !== preview.payloadSha256) throw new CadSceneDecodeError("integrity",`${label} payload integrity check failed.`);
  }
  signal?.throwIfAborted();
  const decompressed = new Blob([gzipBuffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  const content=await sceneBytes(decompressed,Math.min(preview.uncompressedBytes,512*1024*1024),`${label} exceeds its declared size.`,signal).catch(error=>decodeFailure(error,"integrity",signal));
  signal?.throwIfAborted();
  if (content.byteLength !== preview.uncompressedBytes)
    throw new CadSceneDecodeError("integrity",`${label} decompressed size is inconsistent.`);
  const scene = parseCadSceneSource(preview, content.buffer, signal);
  let metadata:AdmittedSourceOpacity|undefined;
  if (Object.hasOwn(scene,'sourceDisplay')||opacityContext) {
    if(!opacityContext)throw new CadSceneDecodeError('source_display','CAD source display requires explicit capability and trusted proof admission.');
    if(preview.drawingSourceSha256!==opacityContext.sourceSha256)throw new CadSceneDecodeError('source_display','CAD source display is bound to a foreign source.');
    try{metadata=await sceneStep(admitSourceOpacity((scene as Scene&{sourceDisplay?:unknown}).sourceDisplay,opacityContext),signal);signal?.throwIfAborted();}
    catch(cause){signal?.throwIfAborted();throw new CadSceneDecodeError('source_display','CAD source display capability or proof binding is invalid.',{cause});}
  }
  return {scene,metadata,content:content.buffer};
}

function parseCadSceneSource(preview:CadPreviewArtifact,content:ArrayBuffer,signal?:AbortSignal):Scene {
  signal?.throwIfAborted();
  const label = preview.kind === 'cad_partial_scene' ? 'Partial CAD scene' : 'CAD scene';
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(content)); }
  catch (error) { decodeFailure(error,"protocol",signal); }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    throw new CadSceneDecodeError("protocol","Unsupported CAD scene protocol.");
  const scene = parsed as Scene;
  signal?.throwIfAborted();
  if (!["cad-scene.v1", "cad-scene.v2"].includes(scene.version) || !Array.isArray(scene.model) || !Array.isArray(scene.blocks))
    throw new CadSceneDecodeError("protocol","Unsupported CAD scene protocol.");
  const source = scene as Scene & {sha256?: unknown; drawingId?: unknown};
  if (source.sha256 !== preview.drawingSourceSha256
    || source.drawingId !== `cad-drawing:${preview.drawingSourceSha256.slice(0, 32)}`
    || scene.version !== preview.version || !Array.isArray(scene.layers)
    || scene.model.length !== preview.modelEntityCount || scene.layers.length !== preview.layerCount
    || scene.blocks.length !== preview.blockCount
    || scene.model.length + scene.blocks.reduce((count, block) => count + (Array.isArray(block) && Array.isArray(block[3]) ? block[3].length : NaN), 0)
      !== preview.reachableEntityCount)
    throw new CadSceneDecodeError("source_coverage",`${label} does not match its declared source or coverage.`);
  return scene;
}

/** Private worker handoff: the same inline artifact checks run before ownership is transferred. */
export async function readVerifiedCadScene2DContent(preview:CadPreviewArtifact,signal?:AbortSignal):Promise<ArrayBuffer>{
  return (await decodeCadSceneArtifactCore(preview,async()=>{throw Error('Inline scene validation cannot fetch an alternate payload.');},signal)).content;
}

/** The viewport only needs to parse the already verified UTF-8. Retain the source and opacity checks. */
export function parsePreparedCadScene2D(preview:CadPreviewArtifact,content:ArrayBuffer):Scene{
  if(content.byteLength!==preview.uncompressedBytes)throw new CadSceneDecodeError('integrity','CAD scene decompressed size is inconsistent.');
  const scene=parseCadSceneSource(preview,content);
  if(Object.hasOwn(scene,'sourceDisplay'))throw new CadSceneDecodeError('source_display','CAD source display requires explicit capability and trusted proof admission.');
  return scene;
}

/** Default consumers must never interpret required source appearance as neutral geometry. */
export async function decodeCadSceneArtifactContent(preview:CadPreviewArtifact,readPayload:(url:string,options?:{signal?:AbortSignal})=>Promise<Response>,signal?:AbortSignal):Promise<Scene>{return (await decodeCadSceneArtifactCore(preview,readPayload,signal)).scene;}
/** Explicit evidence-bound path; no string allowlist or caller-supplied success callback. */
export async function decodeCadSceneArtifactWithSourceOpacity(preview:CadPreviewArtifact,readPayload:(url:string,options?:{signal?:AbortSignal})=>Promise<Response>,context:SourceOpacityContext,signal?:AbortSignal):Promise<{scene:Scene;metadata:AdmittedSourceOpacity}>{
 signal?.throwIfAborted();let snapshot:SourceOpacityContext;
 try{snapshot={requestedCapabilities:structuredClone(context.requestedCapabilities),sourceSha256:context.sourceSha256,catalogSha256:context.catalogSha256,expectedProofIndexSha256:context.expectedProofIndexSha256,trustedIndexBytes:new Uint8Array(context.trustedIndexBytes)};}catch(cause){throw new CadSceneDecodeError('source_display','CAD source display trusted context is invalid.',{cause});}
 const result=await decodeCadSceneArtifactCore(preview,readPayload,signal,snapshot);if(!result.metadata)throw new CadSceneDecodeError('source_display','CAD source display proof admission is missing.');return {scene:result.scene,metadata:result.metadata};
}
