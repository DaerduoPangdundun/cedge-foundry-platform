import type {PlatformOperationContext,PlatformOperationRegistry} from "../operations/platform_operation_registry.js";
import type {NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import {bindPlatformModelAccessContext,capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import {mediaError} from "./platform_media_authority.js";
import {MEDIA_SUBMIT_OPERATION,MEDIA_EXECUTE_OPERATION,type MediaJobRecord} from "./platform_media_contract.js";
export function mediaCredentialBinding(record: Pick<MediaJobRecord,"executionId"|"projectId"|"body">) {
  if (!record.projectId) return mediaError();
  const v2=record.body.version===2;
  return {domain:"media",operation:v2?record.body.operation.apiName:MEDIA_SUBMIT_OPERATION,projectId:record.projectId,request:{jobId:record.executionId,speech:record.body.request,operation:record.body.operation,surface:record.body.surface,
    ...(v2?{version:2,attempt:record.body.attempt,submissionOperation:record.body.submissionOperation}:{})}};
}
export async function mediaWorkerContext(record: MediaJobRecord, credentials: NativeOperationCredentialAuthority,
  operations: Pick<PlatformOperationRegistry,"assertContract"|"assertTaskContract">|undefined, mode:"read"|"write"="write"): Promise<PlatformOperationContext> {
  const modelAccess=await credentials.resolve(record.body.admission,mediaCredentialBinding(record));
  const principal=await modelAccess.resolvePrincipal(modelAccess.actorId,modelAccess);
  if (!principal) return mediaError();
  const access=bindPlatformModelAccessContext({organizationId:modelAccess.organizationId,spaceId:modelAccess.spaceId,
    projectId:record.projectId,mode:"use" as const,principal},modelAccess);
  if(!operations||!["http","mcp"].includes(record.body.surface)||(record.body.version===1?record.body.operation?.apiName!==MEDIA_SUBMIT_OPERATION:record.body.operation?.apiName!==MEDIA_EXECUTE_OPERATION||record.body.submissionOperation?.apiName!==MEDIA_EXECUTE_OPERATION||hash(record.body.submissionOperation)!==hash(record.body.operation)||record.body.attempt!==1||record.currentAttempt!==1))return mediaError("The admitted media operation contract is unavailable.",503);
  if(record.body.version===2&&mode==="read")operations.assertTaskContract(record.body.operation,access,record.body.surface);
  else operations.assertContract(record.body.operation,access,record.body.surface);
  return {organizationId:modelAccess.organizationId,spaceId:modelAccess.spaceId,actor:modelAccess.actorId,access,surface:record.body.surface};
}

/** V1 retains its current-actor policy. V2 private task data/control requires the exact primary credential. */
export async function requireMediaJobCaller(record:MediaJobRecord,context:PlatformOperationContext,credentials:NativeOperationCredentialAuthority,operations:Pick<PlatformOperationRegistry,"assertContract"|"assertTaskContract">|undefined,privateAccess=false) {
  if(record.body.actor!==context.actor||record.organizationId!==context.organizationId||record.spaceId!==context.spaceId||record.projectId!==context.access.projectId||context.access.resourceId||context.access.resourceType)return mediaError();
  if(record.body.version===2&&privateAccess) {
    if(context.access.principal?.source!=="verified_session"||platformModelAccessHasAdditionalAuthority(context.access))return mediaError("Media private tasks require their original primary session.");
    const captured=await capturePlatformModelAuthorityCredential(context.access);
    if(!captured||hash(captured.reference)!==hash(record.body.admission.credential))return mediaError("Media task belongs to a different original credential.");
  }
  const original=await mediaWorkerContext(record,credentials,operations,"read");
  if(record.body.version===1)return {original,context};
  if(!context.access.principal||!original.access.principal)return mediaError();
  const access={...context.access,principal:intersectPlatformPrincipal(original.access.principal,context.access.principal)};copyPlatformModelAccessContext(context.access,access);
  return {original,context:{...context,access}};
}
export function mediaTaskImmutableFingerprint(record:MediaJobRecord) {
  return hash({namespace:record.namespace,organizationId:record.organizationId,spaceId:record.spaceId,projectId:record.projectId,executionId:record.executionId,kindId:record.kindId,createdAt:record.createdAt,attempt:record.currentAttempt,
    version:record.body.version,actor:record.body.actor,request:record.body.request,requestSha256:record.body.requestSha256,admission:record.body.admission,operation:record.body.operation,submissionOperation:record.body.submissionOperation,surface:record.body.surface,nativeAttempt:record.body.attempt});
}
