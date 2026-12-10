import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity} from "#shared/platform-operations";
import type {NotepadAiJobRecord} from "#shared/notepad-ai";
import type {NativeOperationCredentialAdmission,NativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {bindPlatformModelAccessContext,capturePlatformModelAuthorityCredential,readPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../../platform/model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {notepadAuthorityDigest as hash,notepadDocumentError} from "../../notepad/documents/platform_notepad_document_authority.js";
import type {NotepadAiJobAdmission,NotepadAiJobAuthorityScope} from "./platform_notepad_ai_job_authority.js";
export type NotepadAiNativeOrigin={kind:"operation";identity:Omit<PlatformOperationIdentity,"generation">;surface:"http"|"mcp"}
 |{kind:"native_http";action:"submit";version:"1.0.0"};
export interface NotepadAiNativeProof {version:"notepad-ai-admission-v2";origin:NotepadAiNativeOrigin;nativeCredential:NativeOperationCredentialAdmission;originalJobId:string;expectedAttempt:1}
export function notepadAiCredentialBinding(scope:NotepadAiJobAuthorityScope,job:NotepadAiJobRecord,admission:Omit<NotepadAiJobAdmission,"nativeCredential">){
 const origin=admission.origin;
 if(admission.version!=="notepad-ai-admission-v2"||admission.originalJobId!==job.jobId||admission.expectedAttempt!==1||![0,1].includes(job.attempt)||job.maxAttempts!==1
  ||!origin||origin.kind==="operation"&&(!["platform.notepad.ai.jobs.submit.v1","platform.notepad.ai.jobs.retry.v1","platform.notepad.ai.jobs.execute.v1"].includes(origin.identity.apiName)
   ||origin.identity.owner.kind!=="platform"||origin.identity.owner.id!=="notepad"||!["http","mcp"].includes(origin.surface))
  ||origin.kind==="native_http"&&(origin.action!=="submit"||origin.version!=="1.0.0")||!["operation","native_http"].includes(origin.kind))throw notepadDocumentError("Notepad original admission identity is unavailable.");
 return {domain:"notepad-ai",operation:origin.kind==="operation"?origin.identity.apiName:"notepad-ai.native-http.submit.v1",projectId:job.projectId,request:{version:admission.version,
  namespace:scope.namespace,organizationId:scope.organizationId,spaceId:scope.spaceId,jobId:job.jobId,projectId:job.projectId,documentId:job.documentId,
  actor:job.requestedBy,expectedAttempt:1,requestedAt:admission.requestedAt,origin,requestDigest:admission.requestDigest,document:admission.document,references:admission.references,model:admission.model}};
}
export async function resolveNotepadNativeAuthority(credentials:NativeOperationCredentialAuthority|undefined,scope:NotepadAiJobAuthorityScope,job:NotepadAiJobRecord,
 admission:NotepadAiJobAdmission,presented?:PlatformObjectSetAccessRequest,write=false,operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined,purpose:"execute"|"read"|"control"|"retry"=write?"execute":"read"){
 if(!credentials||!admission.nativeCredential)throw notepadDocumentError("The original Notepad credential proof is unavailable.");
 const consumer=await credentials.resolve(admission.nativeCredential,notepadAiCredentialBinding(scope,job,admission));
 const original=await consumer.resolvePrincipal(job.requestedBy,scope);
 if(!original||hash(admission.principal)!==hash(admission.nativeCredential.ceiling))throw notepadDocumentError("Notepad original principal proof changed.");
 let principal=original;
 let presentedConsumer:ReturnType<typeof readPlatformModelAccessContext>;
 if(presented){
  if(presented.principal?.id!==job.requestedBy||presented.projectId!==job.projectId||presented.organizationId!==scope.organizationId||presented.spaceId!==scope.spaceId
   ||write&&(presented.mode!=="use"||platformModelAccessHasAdditionalAuthority(presented)))throw notepadDocumentError();
  const actual=await capturePlatformModelAuthorityCredential(presented);
  if(!actual||hash(actual.reference)!==hash(admission.nativeCredential.credential))throw notepadDocumentError("This Notepad task belongs to a different original credential.");
  presentedConsumer=readPlatformModelAccessContext(presented);if(!presentedConsumer)throw notepadDocumentError();
  const presentedCurrent=await presentedConsumer.resolvePrincipal(job.requestedBy,scope);if(!presentedCurrent)throw notepadDocumentError();
  principal=intersectPlatformPrincipal(intersectPlatformPrincipal(original,presented.principal),presentedCurrent);
 }
 if(admission.origin?.kind==="operation"){
  const registry=operations?.();if(!registry)throw notepadDocumentError("Notepad original operation verifier is unavailable.",503);
  const access=bindPlatformModelAccessContext({organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:job.projectId,mode:write?"use" as const:"read" as const,principal},consumer);
  if(write&&purpose!=="control")registry.assertContract(admission.origin.identity,access,admission.origin.surface);
  else registry.assertResultOriginContract(admission.origin.identity,access,admission.origin.surface);
 }
 return {consumer:{...consumer,principal,...(presentedConsumer?.authorizeModel?{authorizeModel:presentedConsumer.authorizeModel.bind(presentedConsumer)}:{}),resolvePrincipal:async(actor:string,tenant:{organizationId:string;spaceId:string})=>{
  const native=await consumer.resolvePrincipal(actor,tenant);if(!native)return native;
  if(!presentedConsumer)return native;const supplied=await presentedConsumer.resolvePrincipal(actor,tenant);
  return supplied?intersectPlatformPrincipal(native,supplied):null;
 }},principal};
}
