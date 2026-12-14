import {createProjectFile,STREAM_THRESHOLD} from '#shared/project-file-stream';
import {apiFetch,apiSessionSignal} from '../../../shared/api';
import {createPlatformMcpClient,type PlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';

const legacyChunkBytes=32768,preferredChunkBytes=256*1024,maxBytes=200*1024*1024;
function base64(bytes:Uint8Array){const parts:string[]=[];for(let offset=0;offset<bytes.length;offset+=16384)parts.push(String.fromCharCode(...bytes.subarray(offset,offset+16384)));return btoa(parts.join(''));}
type UploadSource=Pick<Blob,'arrayBuffer'|'size'|'type'>&{name:string};
type Progress={uploadId:string;fileName:string;mimeType:string;sizeBytes:number;sha256:string;chunkSizeBytes:number;chunkCount:number;nextChunkIndex:number;receivedBytes:number;expiresAt:string;status:'uploading'|'committing'|'completed'|'cancelled'|'expired'};
type Receipt={command?:unknown;upload:Progress;file?:{projectId:string;resourceId:string;fileId:string;fileName:string;sizeBytes:number;sha256:string}};
export type CadMcpUploadOptions={signal?:AbortSignal;streamLimit?:number;client?:PlatformMcpClient;idempotencyKey?:string;onProgress?:(receivedBytes:number,totalBytes:number)=>void};
export class CadMcpUploadError extends Error{
 constructor(message:string,readonly fileName:string,readonly uploadId:string|undefined,readonly resourceId:string|undefined,readonly commitMayHaveSucceeded:boolean,readonly cause?:unknown){super(message);this.name='CadMcpUploadError';}
}
const hash=async(bytes:Uint8Array<ArrayBuffer>)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),value=>value.toString(16).padStart(2,'0')).join('');

/** Explicit project copies can use one binary create. Client-owned and resumable saves stay on MCP. */
export async function uploadCadMcpFile(projectId:string,file:UploadSource,options:CadMcpUploadOptions={}):Promise<CadProjectDrawing>{
 if(!projectId.trim()||!/^[^/\\:\u0000-\u001f]{1,180}$/u.test(file.name)||file.name.trim()!==file.name||/^\.{1,2}$/.test(file.name))throw new Error('Choose a safe file name and project.');
 if(!Number.isSafeInteger(file.size)||file.size<1||file.size>maxBytes)throw new Error('Drawing files must be between 1 byte and 200 MiB.');
 const limit=options.streamLimit;
 if(limit!==undefined&&(!Number.isSafeInteger(limit)||limit<1||file.size>limit))throw new Error('Project file exceeds the transfer budget.');
 const stream=limit!==undefined&&file.size>=STREAM_THRESHOLD&&!options.client&&options.idempotencyKey===undefined&&file instanceof Blob;
 const signal=stream?AbortSignal.any([apiSessionSignal(),...(options.signal?[options.signal]:[])]):options.signal;
 signal?.throwIfAborted();
 const bytes=new Uint8Array(await file.arrayBuffer());signal?.throwIfAborted();if(bytes.byteLength!==file.size)throw new Error('The selected file changed before upload.');
 const sha256=await hash(bytes),mimeType=file.type||'application/octet-stream',idempotencyKey=options.idempotencyKey??crypto.randomUUID();signal?.throwIfAborted();
 if(stream&&file instanceof Blob){
  try{
   const saved=await createProjectFile({projectId,file,sha256,request:apiFetch,signal});
   options.onProgress?.(file.size,file.size);
   return saved;
  }catch(error){
   // The POST can publish before its response is lost. Never silently start a second upload.
   const detail=error instanceof Error?error.message:'Project upload interrupted.';
   throw new CadMcpUploadError(detail+' Refresh project files before uploading again.',file.name,undefined,undefined,true,error);
  }
 }
 const client=options.client??createPlatformMcpClient(projectId),ownsClient=!options.client;
 let uploadId:string|undefined,commitSent=false,resourceId:string|undefined,negotiatedChunkBytes:number|undefined;
 const call=(action:string,input:Record<string,unknown>,requestSignal=signal)=>client.call<Receipt>(`platform.files.upload.${action}.v1`,input,{signal:requestSignal});
 function progress(result:Receipt):Progress{
  const value=result?.upload,chunkBytes=value?.chunkSizeBytes,total=Math.ceil(file.size/chunkBytes);
  if(![legacyChunkBytes,preferredChunkBytes].includes(chunkBytes)||negotiatedChunkBytes!==undefined&&chunkBytes!==negotiatedChunkBytes)throw new Error('MCP upload chunk size changed or is unsupported.');
  if(!value||typeof value.uploadId!=='string'||!/^fup_[a-f0-9]{64}$/.test(value.uploadId)||uploadId&&value.uploadId!==uploadId||value.fileName!==file.name||value.mimeType!==mimeType||value.sizeBytes!==file.size||value.sha256!==sha256||value.chunkSizeBytes!==chunkBytes||value.chunkCount!==total||!Number.isSafeInteger(value.nextChunkIndex)||value.nextChunkIndex<0||value.nextChunkIndex>total||value.receivedBytes!==Math.min(value.nextChunkIndex*chunkBytes,file.size)||!Number.isFinite(Date.parse(value.expiresAt)))throw new Error('MCP upload progress does not match the selected file.');
  if(!['uploading','committing','completed'].includes(value.status))throw new Error(`MCP upload is ${value.status}.`);
  uploadId=value.uploadId;negotiatedChunkBytes=chunkBytes;if(value.status==='committing'||value.status==='completed')commitSent=true;options.onProgress?.(value.receivedBytes,file.size);return value;
 }
 function verified(result:Receipt):CadProjectDrawing{
  progress(result);const value=result.file;if(value?.projectId===projectId&&typeof value.resourceId==='string'&&value.resourceId)resourceId=value.resourceId;
  if(result.upload.status!=='completed'||!value||value.projectId!==projectId||!value.resourceId||!value.fileId||value.fileName!==file.name||value.sizeBytes!==file.size||value.sha256!==sha256)throw new Error('Uploaded drawing file identity or SHA-256 could not be verified.');
  signal?.throwIfAborted();return {fileId:value.fileId,resourceId:value.resourceId,name:value.fileName,sizeBytes:value.sizeBytes,sha256:value.sha256};
 }
 try{
  let result=await call('begin',{fileName:file.name,mimeType,sizeBytes:file.size,sha256,idempotencyKey,preferredChunkSizeBytes:preferredChunkBytes});let state=progress(result);
  if(state.status==='completed')return verified(result);
  result=await call('status',{uploadId});state=progress(result);if(state.status==='completed')return verified(result);
  while(state.nextChunkIndex<state.chunkCount){
   signal?.throwIfAborted();if(state.status!=='uploading')throw new Error('MCP upload is awaiting commit verification.');
   const index=state.nextChunkIndex,chunkBytes=state.chunkSizeBytes,part=bytes.subarray(index*chunkBytes,Math.min((index+1)*chunkBytes,bytes.length)),contentBase64=base64(part),partSha=await hash(part);
   try{result=await call('chunk',{uploadId,index,contentBase64,sha256:partSha});}
   catch(error){if(signal?.aborted)throw error;const observed=await call('status',{uploadId});const recovered=progress(observed);if(recovered.status==='completed')return verified(observed);if(recovered.nextChunkIndex===index&&recovered.status==='uploading')result=await call('chunk',{uploadId,index,contentBase64,sha256:partSha});else if(recovered.nextChunkIndex===index+1)result=observed;else throw error;}
   const next=progress(result);if(next.nextChunkIndex!==index+1)throw new Error('MCP upload chunk acknowledgement did not advance exactly once.');state=next;
  }
  result=await call('status',{uploadId});state=progress(result);if(state.status==='completed')return verified(result);if(state.receivedBytes!==file.size)throw new Error('MCP upload is incomplete.');
  commitSent=true;
  try{return verified(await call('commit',{uploadId}));}
  catch(error){
   // Recover only by reading status. Never blindly replay a potentially committed write.
   try{const observed=await call('status',{uploadId},AbortSignal.timeout(10000));if(progress(observed).status==='completed')return verified(observed);}catch{/* Preserve the original commit failure and recovery identity. */}
   throw error;
  }
 }catch(error){
  if(uploadId&&!commitSent){try{await call('cancel',{uploadId},AbortSignal.timeout(5000));}catch{/* A disposed/expired session must not trigger another upload. */}}
  if(error instanceof CadMcpUploadError)throw error;
  throw new CadMcpUploadError(commitSent?'The upload commit may have completed. Refresh project files before uploading again.':error instanceof Error?error.message:'MCP file upload failed.',file.name,uploadId,resourceId,commitSent,error);
 }finally{if(ownsClient)await client.dispose();}
}
