import {createHash} from "node:crypto";
import type {NotepadAiJobRecord} from "#shared/notepad-ai";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {NativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import {copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../../platform/model-resources/platform_model_access_context.js";
import {notepadAuthorityDigest as hash,notepadDocumentError} from "../../notepad/documents/platform_notepad_document_authority.js";
import {readNotepadAiJobAdmission, type authorizeManagedNotepadAiJob, type NotepadAiJobAdmission} from "./platform_notepad_ai_job_authority.js";
import {resolveNotepadNativeAuthority} from "./platform_notepad_ai_native_authority.js";
import {managedNotepadAiJobId,publicNotepadAiJob} from "./platform_notepad_ai_job_identity.js";
import type {NotepadAiJobServiceAuthority,NotepadAiJobSubmitInput} from "./platform_notepad_ai_job_service.js";

export const NOTEPAD_EXECUTE_OPERATION="platform.notepad.ai.jobs.execute.v1";
export const NOTEPAD_RESULT_WINDOW_OPERATION="platform.notepad.ai.jobs.result.read-window.v1";
export const NOTEPAD_RESULT_WINDOW_BYTES=192*1024;
export interface NotepadAiTaskPin {documentId:string;documentVersion:string;documentSha256:string;requestSha256:string;modelId:string;modelRevision:string}
type Managed={job:NotepadAiJobRecord;proof:NonNullable<Awaited<ReturnType<typeof authorizeManagedNotepadAiJob>>>};
interface Ports {managed(authority:NotepadAiJobServiceAuthority,jobId:string):Promise<Managed>;
 submit(authority:NotepadAiJobServiceAuthority,input:NotepadAiJobSubmitInput):Promise<NotepadAiJobRecord>;
 result(authority:NotepadAiJobServiceAuthority,jobId:string):Promise<Record<string,unknown>>}
interface Options {persistence:PlatformPersistenceService;credentials?:NativeOperationCredentialAuthority;operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined}
const fail=(message="Notepad original task authority or request changed."):never=>{throw notepadDocumentError(message,409);};
const pin=(proof:NotepadAiJobAdmission):NotepadAiTaskPin=>({documentId:proof.document.documentId,documentVersion:proof.document.version,documentSha256:proof.document.sha256,
 requestSha256:proof.requestDigest,modelId:proof.model.modelId,modelRevision:proof.model.revision});
/** Queue attempt zero reserves signed attempt one; neither another attempt nor another native job is adopted. */
export function notepadTaskJob(job:NotepadAiJobRecord,admission:NotepadAiJobAdmission):PlatformOperationJobRef {
 if(admission.expectedAttempt!==1||job.maxAttempts!==1||![0,1].includes(job.attempt))return fail();
 const value={...publicNotepadAiJob(job),attempt:1};
 if(value.status==="failed"&&admission.phase!=="admitted")value.status="interrupted";
 return value;
}
function checkOriginal(authority:NotepadAiJobServiceAuthority,proof:NotepadAiJobAdmission,requireExecute=true){
 if(authority.principal.source!=="verified_session"||!authority.access||platformModelAccessHasAdditionalAuthority(authority.access)
  ||proof.version!=="notepad-ai-admission-v2"||!proof.nativeCredential||proof.origin?.kind!=="operation"
  ||proof.origin.identity.apiName!==NOTEPAD_EXECUTE_OPERATION||proof.origin.identity.owner.kind!=="platform"||proof.origin.identity.owner.id!=="notepad")return fail();
 if(requireExecute&&(authority.origin?.kind!=="operation"||authority.origin.identity.apiName!==NOTEPAD_EXECUTE_OPERATION
  ||hash(authority.origin.identity)!==hash(proof.origin.identity)))return fail();
}
function checkInput(authority:NotepadAiJobServiceAuthority,job:NotepadAiJobRecord,proof:NotepadAiJobAdmission,input:NotepadAiJobSubmitInput){
 const request=job.request;
 if(managedNotepadAiJobId(authority,input.idempotencyKey)!==job.jobId||hash(input.pin)!==hash(proof.document)
  ||request.instruction!==input.instruction||request.intent!==input.intent||request.locale!==(input.locale??"zh-CN")
  ||hash(request.selection.nodeIds)!==hash(input.nodeIds??[])||hash(proof.references.map(item=>item.resourceId).sort())!==hash([...(input.referenceResourceIds??[])].sort())
  ||input.modelId!==undefined&&input.modelId!==proof.model.modelId)return fail();
}

/** Native source reads and original credential validation; no separate worker, result cache or provider replay. */
export function createNotepadAiTaskPorts(options:Options,ports:Ports){
 async function taskBinding(authority:NotepadAiJobServiceAuthority,reference:PlatformOperationJobRef,input:NotepadAiJobSubmitInput|NotepadAiTaskPin){
  const current=await ports.managed(authority,reference.jobId),proof=current.proof.admission;checkOriginal(authority,proof);
  const job=notepadTaskJob(current.job,proof);
  if(reference.provider!==job.provider||reference.attempt!==job.attempt||reference.createdAt!==job.createdAt)return fail();
  if("idempotencyKey"in input)checkInput(authority,current.job,proof,input);else if(hash(input)!==hash(pin(proof)))return fail();
  return {job,request:pin(proof),authorityExpiresAt:new Date(proof.nativeCredential!.expiresAt).toISOString()};
 }
 async function recoverTaskAdmission(authority:NotepadAiJobServiceAuthority,input:NotepadAiJobSubmitInput){
  if(!authority.access||authority.access.mode!=="use"||authority.origin?.kind!=="operation"||authority.origin.identity.apiName!==NOTEPAD_EXECUTE_OPERATION)return fail();
  const jobId=managedNotepadAiJobId(authority,input.idempotencyKey);
  const stored=await readNotepadAiJobAdmission(options.persistence,authority.scope,jobId);
  let record=await options.persistence.notepadAiJobs?.getJob(authority.scope,jobId);
  if(!stored&&!record)return null;
  if(!stored)return fail("The native job has no original Tasks admission proof.");
  checkOriginal(authority,stored.body);
  // A crash between native proof and queue insertion may finish the same original admission, never re-sign it.
  if(!record)record=await ports.submit(authority,input);
  checkInput(authority,record,stored.body,input);
  const managed=await ports.managed(authority,jobId),proof=managed.proof.admission;
  const original=await resolveNotepadNativeAuthority(options.credentials,authority.scope,managed.job,proof,authority.access,false,options.operations);
  const access={...authority.access,mode:"use" as const,principal:original.principal};copyPlatformModelAccessContext(authority.access,access);
  const job=notepadTaskJob(managed.job,proof);await taskBinding({...authority,access,principal:original.principal},job,input);
  return {admission:{phase:"admitted" as const,job},access};
 }
 async function resultWindow(authority:NotepadAiJobServiceAuthority,jobId:string,window:{offset?:number;limit?:number;resultSha256?:string}={}){
  const current=await ports.managed(authority,jobId);checkOriginal(authority,current.proof.admission,false);
  const offset=window.offset??0,limit=window.limit??NOTEPAD_RESULT_WINDOW_BYTES;
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>NOTEPAD_RESULT_WINDOW_BYTES)return fail("Invalid writing proposal byte window.");
  const result=await ports.result(authority,jobId),bytes=Buffer.from(JSON.stringify(result),"utf8");
  const sha256=createHash("sha256").update(bytes).digest("hex");
  if(window.resultSha256!==undefined&&window.resultSha256!==sha256||offset>bytes.length)return fail("Writing proposal digest or offset changed.");
  const slice=bytes.subarray(offset,Math.min(offset+limit,bytes.length)),nextOffset=offset+slice.length,eof=nextOffset===bytes.length;
  const final=await ports.managed(authority,jobId);checkOriginal(authority,final.proof.admission,false);
  const again=await ports.result(authority,jobId);
  if(hash(again)!==hash(result)||hash(pin(final.proof.admission))!==hash(pin(current.proof.admission))||final.job.proposalId!==current.job.proposalId)return fail();
  return {kind:"writing_proposal_json_window" as const,job:notepadTaskJob(final.job,final.proof.admission),document:final.proof.admission.document,
   requiresReview:true as const,sha256,encoding:"utf-8" as const,offset,returnedBytes:slice.length,totalBytes:bytes.length,contentBase64:slice.toString("base64"),eof,nextOffset:eof?null:nextOffset,
   continuation:eof?null:{operation:NOTEPAD_RESULT_WINDOW_OPERATION,arguments:{documentId:authority.documentId,jobId,resultSha256:sha256,offset:nextOffset,limit:NOTEPAD_RESULT_WINDOW_BYTES}}};
 }
 return {taskBinding,recoverTaskAdmission,resultWindow};
}
