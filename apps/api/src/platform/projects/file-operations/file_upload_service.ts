import {createHash,randomUUID} from "node:crypto";
import type {PlatformProjectResourceFileRecord,PlatformProjectResourceRecord} from "#shared/projects";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import {PlatformProjectFileQuotaError} from "../../../core/persistence/platform_persistence_helpers.js";
import type {PlatformBlobStore} from "../../../core/persistence/platform_blob_store.js";
import { settleMapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import { currentPlatformHttpRequestContext } from "../../../http/platform_http_observability.js";
import {cadTimingSpan} from "../../cad/cad_timing.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {resolveExternalModelCredential} from "../../identity/credentials/platform_external_model_credential.js";
import {capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
import {resolvePlatformOperationProjectAuthority,platformOperationAuthorityDigest,type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {FILE_UPLOAD_CHUNK_BYTES,FILE_UPLOAD_MAX_BYTES,FILE_UPLOAD_TTL_MS,uploadError,validateFileUploadInput,type FileUploadAction,type FileUploadInput,type FileUploadResult,type UploadedFile} from "./file_upload_contract.js";

import {createFileUploadStore,fileUploadProgress,type FileUploadStore,type UploadState,type UploadChunkEntry,type UploadRow,type UploadSnapshot} from "./file_upload_store.js";
import {fileUploadCadSource} from "./file_upload_cad_revision.js";
export interface FileUploadService {ready():boolean;authorize(context:PlatformOperationContext):Promise<void>;call(action:FileUploadAction,input:FileUploadInput,context:PlatformOperationContext):Promise<FileUploadResult>;readReceipt(action:FileUploadAction,input:FileUploadInput,context:PlatformOperationContext):Promise<FileUploadResult>}
export interface FileUploadServiceOptions extends PlatformOperationAuthorityServices {persistence:PlatformPersistenceService;blobs:PlatformBlobStore;namespace:string;now?:()=>number;store?:FileUploadStore}
const hash=(value:unknown)=>typeof value==="string"||Buffer.isBuffer(value)?createHash("sha256").update(value).digest("hex"):platformOperationAuthorityDigest(value);

/** Upload bytes stay in owner-scoped blobs, not tool results. Private allocated resource IDs
 * make uncertain ingest recoverable without creating a second file resource. */
export function createFileUploadService(options:FileUploadServiceOptions):FileUploadService {
 const {persistence,blobs,namespace}=options,now=options.now??Date.now,store=options.store??createFileUploadStore(persistence,namespace);
 const lock=<T>(name:string,task:()=>Promise<T>)=>{if(!persistence.withAdvisoryLock)uploadError("Durable upload locking is unavailable",503);return persistence.withAdvisoryLock!("file-upload:"+namespace+":"+name,task);};
 async function authority(context:PlatformOperationContext,saved?:UploadState){
  context.signal?.throwIfAborted();
  if(context.access.resourceId||context.access.resourceType||platformModelAccessHasAdditionalAuthority(context.access))uploadError("Upload requires its native project credential scope",403);
  const captured=await capturePlatformModelAuthorityCredential(context.access);
  if(!captured||captured.reference.actor!==context.actor||captured.expiresAt&&Date.parse(captured.expiresAt)<=now())uploadError("Original upload credential is unavailable",403);
  const credentialSource=captured.reference.kind==="session"?"verified_session":captured.reference.kind==="mcp_oauth"?"mcp_oauth":"api_key";
  if(captured.principal.source!==credentialSource||context.access.principal?.source!==credentialSource)uploadError("Original upload credential source changed",403);
  if(saved&&(saved.actor!==context.actor||saved.projectId!==context.access.projectId||hash(saved.credential)!==hash(captured.reference)))uploadError("Upload is unavailable",404);
  const auth=options.auth();
  const resolved=auth&&(captured.reference.kind==="mcp_oauth"?await resolveExternalModelCredential(auth,captured.reference):await auth.resolveModelAuthorityCredential?.(captured.reference));
  if(!resolved||options.auth()!==auth||hash(resolved.reference)!==hash(captured.reference)||resolved.principal.id!==context.actor
   ||resolved.principal.source!==credentialSource
   ||resolved.expiresAt&&Date.parse(resolved.expiresAt)<=now())uploadError("Original upload credential was revoked or expired",403);
  const principal=intersectPlatformPrincipal(intersectPlatformPrincipal(captured.principal,resolved.principal),saved?.ceiling??captured.principal);
  const access={...context.access,principal};copyPlatformModelAccessContext(context.access,access);
  const current=await resolvePlatformOperationProjectAuthority(options,{...context,access},{mode:"write",allowedPrincipalSources:["verified_session","api_key","mcp_oauth"]});
  return {...current,credential:captured.reference,ceiling:principal};
 }
 async function owned(context:PlatformOperationContext,id:string,requestedReceipt?:string){
  const stored=await store.readUpload(context,id,requestedReceipt);
  if(!stored)uploadError("Upload is unavailable",404);
  await authority(context,stored!.payload);
  return stored!;
 }
 const response=(state:UploadState,action?:FileUploadAction,index?:number):FileUploadResult=>({...(action?{command:{provider:"platform.files.upload.v1" as const,action,receiptId:state.uploadId+":"+action+(index===undefined?"":":"+index),status:"completed" as const,occurredAt:state.updatedAt}}:{}),upload:fileUploadProgress(state),...(state.file?{file:state.file}:{})});
 const receiptId=(id:string,action:FileUploadAction,input:FileUploadInput)=>id+":"+action+(action==="chunk"?":"+input.index:"");
 async function save(context:PlatformOperationContext,state:UploadState,old:UploadRow<UploadState>|undefined,action:FileUploadAction,input:FileUploadInput,chunks?:readonly UploadChunkEntry[]){
  const result=response(state,action,input.index);
  const receipt=action==="chunk"?undefined:{id:receiptId(state.uploadId,action,input),payload:{requestHash:hash(input),result}};
  await store.saveUpload(context,state,old?.revision??null,async()=>{await authority(context,state);},{receipt,chunks});
  return result;
 }
 function prior(stored:UploadSnapshot,input:FileUploadInput){
  const receipt=stored.receipt;if(!receipt)return null;
  if(receipt.requestHash!==hash(input))uploadError("Upload key or chunk was already used with different content",409);
  return receipt.result;
 }
 async function cleanupTerminalStaging(context: PlatformOperationContext, state: UploadState, renewedCredential = false) {
  if (state.actor !== context.actor || state.projectId !== context.access.projectId) {
   uploadError("Upload staging ownership changed", 409);
  }
  const authorize = async () => { await authority(context, renewedCredential ? undefined : state); };
  let phase = "read_journal";
  let remainingObjects: number | undefined;
  try {
   const current = await store.readUpload(context, state.uploadId);
   if (!current || current.payload.status !== state.status || !["completed", "cancelled", "expired"].includes(state.status)) {
    uploadError("Native upload cleanup journal changed", 409);
   }
   if (current.payload.stagingCleanupPending === false) return;
   await authorize();
   // The terminal upload journal holds only staged refs. Published project files use their own collection.
   const chunks = await store.readChunks(context, state.uploadId, current.revision);
   if (chunks.length !== current.payload.nextChunkIndex) uploadError("Native upload cleanup journal changed", 409);
   const refs = [...new Set(chunks.map(chunk => chunk.blobRef))];
   phase = "delete_objects";
   const deleted = await settleMapWithConcurrency(refs, 4, ref => blobs.delete(ref));
   remainingObjects = deleted.filter(result => result.status === "rejected").length;
   if (remainingObjects) uploadError("Staged objects still require cleanup", 503);
   phase = "confirm_cleanup";
   await store.saveUpload(context, { ...current.payload, stagingCleanupPending: false }, current.revision, authorize);
  } catch {
   const request = currentPlatformHttpRequestContext();
   request?.logger.warn({
    event: "project_file_upload_staging_cleanup_pending", uploadId: state.uploadId, status: state.status, phase,
    remainingObjects, requestId: request.requestId, traceId: request.traceId
   }, "Project file upload staging cleanup is pending");
  }
 }
 async function discardUnjournaledBlobs(context:PlatformOperationContext,uploadId:string,refs:Iterable<string>){
  try{
   const existing=await store.readUpload(context,uploadId);
   const adopted=new Set(existing?(await store.readChunks(context,uploadId,existing.revision)).map(chunk=>chunk.blobRef):[]);
   // Equal chunks may share a blob reference within the same upload.
   for(const ref of new Set(refs))if(!adopted.has(ref))await blobs.delete(ref).catch(()=>false);
  }catch{/* An uncertain CAS outcome keeps the staged bytes available for replay. */}
 }
 async function expireStaging(context:PlatformOperationContext,stored:UploadRow<UploadState>){
  const state=stored.payload;
  if(state.actor!==context.actor || state.projectId!==context.access.projectId){
   uploadError("Upload staging ownership changed",409);
  }
  const current=await authority(context);
  // The upload lock protects this lookup and finalization. The saved credential
  // remains required to read or replay the outcome.
  const file=state.status==="committing"?await readPublished(state,current.projectAccess):null;
  const terminal:UploadState={
   ...state,
   ...(file?{status:"completed",file}:{status:"expired"}),
   updatedAt:new Date(Math.max(now(),Date.parse(state.updatedAt)+1)).toISOString(),
   stagingCleanupPending:state.nextChunkIndex>0,
  };
  await store.saveUpload(context,terminal,stored.revision,async()=>{await authority(context);});
  await cleanupTerminalStaging(context,terminal,true);
  return terminal.status;
 }
 async function checkOpen(context:PlatformOperationContext,stored:UploadRow<UploadState>){
  const state=stored.payload;if(["uploading","committing"].includes(state.status)&&Date.parse(state.expiresAt)<=now()){
   if(await expireStaging(context,stored)==="completed")uploadError("Upload already published; read status or reconcile the same commit",409);
   uploadError("Upload expired; begin a new upload",410);
  }
  if(state.status==="expired"||state.status==="cancelled"){
   await cleanupTerminalStaging(context,state);
   uploadError("Upload is no longer open",410);
  }
 }
 async function beginWithCadBytes(context:PlatformOperationContext,input:FileUploadInput,state:UploadState,content:Buffer){
  const chunks:UploadChunkEntry[]=[];
  try{
   for(let index=0;index<state.chunkCount;index++){
    context.signal?.throwIfAborted();
    const offset=index*state.chunkSizeBytes,bytes=content.subarray(offset,offset+state.chunkSizeBytes),sha256=hash(bytes);
    const blob=await blobs.write({collection:"mcp-upload-"+state.uploadId,fileName:String(index)+".chunk",content:bytes});
    chunks.push({value:{index,sha256,sizeBytes:bytes.length,blobRef:blob.blobRef},occurredAt:state.updatedAt,
     requestHash:hash({uploadId:state.uploadId,index,contentBase64:bytes.toString("base64"),sha256})});
   }
   // The initial receipt and all chunk references become durable in one CAS.
   return await save(context,{...state,nextChunkIndex:state.chunkCount,receivedBytes:content.length},undefined,"begin",input,chunks);
  }catch(error){
   await discardUnjournaledBlobs(context,state.uploadId,chunks.map(entry=>entry.value.blobRef));
   throw error;
  }
 }
 async function begin(input:FileUploadInput,context:PlatformOperationContext){
  const current=await authority(context),projectId=current.project!.projectId;
  const cadSource=fileUploadCadSource(context,input),cadRevision=cadSource?.revision;
  const uploadId="fup_"+hash([context.organizationId,context.spaceId,projectId,context.actor,current.credential,input.idempotencyKey]);
  return lock(hash([context.organizationId,context.spaceId,projectId,context.actor]),async()=>{
   const existing=await store.readUpload(context,uploadId,receiptId(uploadId,"begin",input));if(existing){
    await authority(context,existing.payload);
    if(hash(existing.payload.cadRevision??null)!==hash(cadRevision??null))uploadError("The CAD save key is already bound to a different upload",409);
    await checkOpen(context,existing);const replay=prior(existing,input);if(!replay)uploadError("Upload receipt is unavailable",409);return replay!;
   }
   for(const {payload:terminal} of await store.listStagingCleanupPending(context,projectId,context.actor)){
    await lock(hash([context.organizationId,context.spaceId,terminal.uploadId]),()=>cleanupTerminalStaging(context,terminal,true));
   }
   const pending=await store.listPending(context,projectId,context.actor);
   const cutoff=now();
   const live:UploadState[]=[];
   for(const {payload} of pending){
    if(Date.parse(payload.expiresAt)>cutoff){
     live.push(payload);
     continue;
    }
    const currentUpload=await lock(hash([context.organizationId,context.spaceId,payload.uploadId]),async()=>{
     const fresh=await store.readUpload(context,payload.uploadId);
     if(!fresh || (fresh.payload.status!=="uploading" && fresh.payload.status!=="committing"))return null;
     if(Date.parse(fresh.payload.expiresAt)>cutoff)return fresh.payload;
     await expireStaging(context,fresh);
     return null;
    });
    if(currentUpload)live.push(currentUpload);
   }
   if(live.length>=4||live.reduce((total,item)=>total+item.sizeBytes,0)+input.sizeBytes!>FILE_UPLOAD_MAX_BYTES)uploadError("Outstanding upload quota exceeded",429);
   const chunkSizeBytes=input.preferredChunkSizeBytes??FILE_UPLOAD_CHUNK_BYTES;
   const at=new Date(now()).toISOString(),state:UploadState={uploadId,projectId,actor:context.actor,credential:current.credential,ceiling:current.ceiling,resourceId:"mcp-upload-"+randomUUID(),beginHash:hash(input),createdAt:at,updatedAt:at,
    fileName:input.fileName!,mimeType:input.mimeType!,sizeBytes:input.sizeBytes!,sha256:input.sha256!,chunkSizeBytes,chunkCount:Math.ceil(input.sizeBytes!/chunkSizeBytes),nextChunkIndex:0,receivedBytes:0,expiresAt:new Date(now()+FILE_UPLOAD_TTL_MS).toISOString(),status:"uploading",...(cadRevision?{cadRevision}:{})};
   const content=cadSource?.content;
   if(content){
    await authority(context,state);
    return cadTimingSpan("upload.cad.stage",()=>beginWithCadBytes(context,input,state,content));
   }
   return save(context,state,undefined,"begin",input);
  });
 }
 async function chunk(input:FileUploadInput,context:PlatformOperationContext,stored:UploadSnapshot){
  const state=stored.payload;await checkOpen(context,stored);const replay=prior(stored,input);if(replay)return replay;if(state.status!=="uploading")uploadError("Upload cannot accept more chunks",409);
  if(input.index!==state.nextChunkIndex)uploadError("Chunk index must equal nextChunkIndex",409);
  const bytes=Buffer.from(input.contentBase64!,"base64"),expected=Math.min(state.chunkSizeBytes,state.sizeBytes-state.receivedBytes);
  if(bytes.toString("base64")!==input.contentBase64||bytes.length!==expected||hash(bytes)!==input.sha256)uploadError("Chunk size or SHA-256 does not match",422);
  await authority(context,state);const blob=await blobs.write({collection:"mcp-upload-"+state.uploadId,fileName:String(input.index)+".chunk",content:bytes});
  const next={...state,nextChunkIndex:state.nextChunkIndex+1,receivedBytes:state.receivedBytes+bytes.length,updatedAt:new Date(Math.max(now(),Date.parse(state.updatedAt)+1)).toISOString()};
  const entry={value:{index:input.index!,sha256:input.sha256!,sizeBytes:bytes.length,blobRef:blob.blobRef},requestHash:hash(input),occurredAt:next.updatedAt};
  try{return await save(context,next,stored,"chunk",input,[entry]);}catch(error){
   await discardUnjournaledBlobs(context,state.uploadId,[blob.blobRef]);
   throw error;
  }
 }
 function assertUploadResource(resource:PlatformProjectResourceRecord,state:UploadState){
  const marker=(resource.metadata as {mcpFileUpload?:{uploadId?:string}}|undefined)?.mcpFileUpload;
  if(resource.projectId!==state.projectId||resource.resourceId!==state.resourceId||resource.resourceType!=="upload-files"
    ||resource.status==="archived"||resource.createdBy!==state.actor||marker?.uploadId!==state.uploadId)uploadError("Allocated upload resource has changed",409);
 }
 function publishedFile(file:PlatformProjectResourceFileRecord,state:UploadState):UploadedFile {
  if(file.projectId!==state.projectId||file.resourceId!==state.resourceId||file.fileName!==state.fileName||file.sha256!==state.sha256
    ||file.sizeBytes!==state.sizeBytes||state.file&&file.fileId!==state.file.fileId)uploadError("Published upload integrity mismatch",409);
  return {projectId:file.projectId,resourceId:file.resourceId,fileId:file.fileId,fileName:file.fileName,sizeBytes:file.sizeBytes,sha256:file.sha256};
 }
 function readPublished(state:UploadState,access:Awaited<ReturnType<typeof authority>>["projectAccess"]):Promise<UploadedFile|null>{
  return cadTimingSpan("upload.commit.lookup",async()=>{
   const projects=options.projects()!;let resource;
   try{resource=(await projects.getResource!(state.projectId,state.resourceId,access)).resource;}
   catch(error){if((error as {status?:number}).status!==404)throw error;}
   if(!resource){
    if(state.status==="completed")uploadError("Published upload is unavailable",404);
    return null;
   }
   assertUploadResource(resource,state);
   const files=await projects.listResourceFiles(state.projectId,state.resourceId,{...access,limit:2});
   if(files.items.length!==1)uploadError("Published upload file catalog changed",409);
   return publishedFile(files.items[0]!,state);
  });
 }
 async function verifiedPublished(context:PlatformOperationContext,state:UploadState):Promise<UploadedFile|null>{
  const current=await authority(context,state);
  return readPublished(state,current.projectAccess);
 }
 async function readStagedContent(context:PlatformOperationContext,state:UploadState,revision:number){
  const content=Buffer.allocUnsafe(state.sizeBytes),digest=createHash("sha256");let offset=0;
  const chunks=await store.readChunks(context,state.uploadId,revision);if(chunks.length!==state.chunkCount)uploadError("Stored chunk journal is incomplete",409);
  for(let index=0;index<chunks.length;index++){
   context.signal?.throwIfAborted();const chunk=chunks[index]!;
   if(chunk.index!==index)uploadError("Stored chunk sequence changed",409);
   const bytes=await blobs.read(chunk.blobRef);
   if(bytes.length!==chunk.sizeBytes||hash(bytes)!==chunk.sha256)uploadError("Stored chunk integrity mismatch",422);
   bytes.copy(content,offset);offset+=bytes.length;digest.update(bytes);
  }
  if(offset!==state.sizeBytes||digest.digest("hex")!==state.sha256)uploadError("Completed file SHA-256 or size does not match initiation",422);
  return content;
 }
 async function commit(input:FileUploadInput,context:PlatformOperationContext,stored:UploadSnapshot){
  let state=stored.payload;const replay=prior(stored,input);
  if(replay){
   await verifiedPublished(context,state);
   await cleanupTerminalStaging(context,state);
   return replay;
  }
  let file=state.status==="committing"?await verifiedPublished(context,state):null;if(!file)await checkOpen(context,stored);
  if(state.nextChunkIndex!==state.chunkCount||state.receivedBytes!==state.sizeBytes)uploadError("Upload is incomplete",409);
  if(state.status!=="committing")file??=await verifiedPublished(context,state);
  if(!file){
   const content=await cadTimingSpan("upload.commit.read",()=>readStagedContent(context,state,stored.revision));
   if(state.status!=="committing"){const at=new Date(Math.max(now(),Date.parse(state.updatedAt)+1)).toISOString();state={...state,status:"committing",updatedAt:at};stored=await store.saveUpload(context,state,stored.revision,async()=>{await authority(context,state);});}
   const current=await authority(context,state);
   try{
    const {resource,publishReceipt,activeView}=await cadTimingSpan("upload.commit.publish",()=>options.projects()!.createResource(state.projectId,{...current.projectAccess,resourceId:state.resourceId,name:state.fileName,kind:"file",resourceType:"upload-files",status:"active",section:"datasetPreview",files:[{fileName:state.fileName,mimeType:state.mimeType,content}],metadata:{mcpFileUpload:{version:1,uploadId:state.uploadId,sha256:state.sha256,sizeBytes:state.sizeBytes,...(state.cadRevision?{cadEditable:true}:{})}}}));
    // The project service confirms its active file projection before returning.
    // Replays and uncertain acknowledgements still read the current publication.
    if(activeView?.fileCount===1&&publishReceipt?.transactionId===activeView.transactionId
        &&publishReceipt?.activeView?.viewId===activeView.viewId&&resource.files?.length===1){
     assertUploadResource(resource,state);
     file=publishedFile(resource.files[0]!,state);
    }
   }
   catch(error){
    if(error instanceof PlatformProjectFileQuotaError){
     // The transactional quota check guarantees publication did not occur.
     const updatedAt=new Date(Math.max(now(),Date.parse(state.updatedAt)+1)).toISOString();
     await store.saveUpload(context,{...state,status:"uploading",updatedAt},stored.revision,async()=>{await authority(context,state);});
     throw error;
    }
    file=await verifiedPublished(context,state);if(!file)throw error;
   }
   file??=await verifiedPublished(context,state);if(!file)uploadError("Uploaded file metadata could not be verified; retry commit with the same uploadId",409);
  }
  const completed={...state,status:"completed" as const,file:file!,updatedAt:new Date(Math.max(now(),Date.parse(state.updatedAt)+1)).toISOString(),
   stagingCleanupPending:state.nextChunkIndex>0&&state.stagingCleanupPending!==false};
  const result=await save(context,completed,stored,"commit",input);await cleanupTerminalStaging(context,completed);return result;
 }
 async function invoke(action:FileUploadAction,input:FileUploadInput,context:PlatformOperationContext,readOnly=false):Promise<FileUploadResult>{
  const compactedReceiptHash=readOnly&&action==="chunk"?context.nativeUploadReceiptInputSha256:undefined;
  validateFileUploadInput(action,input,compactedReceiptHash!==undefined);
  if(action==="begin"&&!readOnly)return begin(input,context);
  const current=await authority(context);
  const id=action==="begin"?"fup_"+hash([context.organizationId,context.spaceId,context.access.projectId,context.actor,current.credential,input.idempotencyKey]):input.uploadId!;
  const requestedReceipt=action==="status"?undefined:receiptId(id,action,input);
  // Receipt authorization reads one immutable journal revision and checks the live
  // file when published. It can proceed without entering the mutation queue.
  if(readOnly){
   const stored=await owned(context,id,requestedReceipt),state=stored.payload;
   if(action==="status")return response(state);
   const receipt=stored.receipt;
   if(compactedReceiptHash!==undefined&&(receipt?.requestHash!==compactedReceiptHash||receipt.chunkSha256!==input.sha256)){
    uploadError("Upload receipt fingerprint differs from the native chunk journal",404);
   }
   const result=compactedReceiptHash===undefined?prior(stored,input):receipt?.result;
   if(!result)uploadError("Upload receipt is unavailable",404);
   if(state.status==="completed")await verifiedPublished(context,state);
   return result!;
  }
  const run=()=>lock(hash([context.organizationId,context.spaceId,id]),async()=>{
   const stored=await owned(context,id,requestedReceipt),state=stored.payload;
   if(action==="status"){
    // Status never publishes a file. It can recover an already-visible ordinary ingest
    // after a lost acknowledgement, using the same reserved resource identity.
    if(state.status==="committing"){
     const file=await verifiedPublished(context,state);
     if(file)return response({...state,status:"completed",file});
    }
    if(["uploading","committing"].includes(state.status)&&Date.parse(state.expiresAt)<=now())return response({...state,status:"expired"});
    if(state.status==="completed")await verifiedPublished(context,state);
    return response(state);
   }
   if(action==="chunk")return chunk(input,context,stored);
   if(action==="commit")return commit(input,context,stored);
   const replay=prior(stored,input);
   if(replay){await cleanupTerminalStaging(context,state);return replay;}
   if(state.status!=="uploading")uploadError("Published or committing uploads cannot be cancelled",409);
   const cancelled={...state,status:"cancelled" as const,updatedAt:new Date(Math.max(now(),Date.parse(state.updatedAt)+1)).toISOString(),
    stagingCleanupPending:state.nextChunkIndex>0};
   const result=await save(context,cancelled,stored,"cancel",input);await cleanupTerminalStaging(context,cancelled);return result;
  });
  return action==="commit"?lock("bounded-commit-memory",run):run();
 }
 return {ready:()=>Boolean(store.ready()&&persistence.withAdvisoryLock&&options.projects()?.getResource&&options.auth()?.resolveModelAuthorityCredential),authorize:async context=>{await authority(context);},call:(action,input,context)=>invoke(action,input,context),readReceipt:(action,input,context)=>invoke(action,input,context,true)};
}
