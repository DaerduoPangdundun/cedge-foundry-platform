import {createHash} from "node:crypto";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity,PlatformOperationSurface} from "#shared/platform-operations";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import type {FreeApplicationJob,FreeApplicationJobScope} from "./free_application_job_contract.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";
import {FreeApplicationTaskError as TaskError} from "../tasks/free_application_task_error.js";
import {bindPlatformModelAccessContext,capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority,readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {authorizeFreeApplicationTask,resolveFreeApplicationTaskAuthority} from "../tasks/free_application_task_authority.js";
import {FREE_APPLICATION_EXECUTE_OPERATION,FREE_APPLICATION_WINDOW_OPERATION} from "../tasks/free_application_task_completion_contract.js";
import {FREE_APPLICATION_TASK_OPERATIONS} from "../tasks/free_application_task_contract.js";

export interface FreeApplicationNativeInvocationOptions {
  access:PlatformObjectSetAccessRequest;
  operation:Omit<PlatformOperationIdentity,"generation">;
  surface:PlatformOperationSurface;
}
export function assertFreeApplicationNativeAction(options:FreeApplicationNativeInvocationOptions|undefined,...names:string[]) {
  if(!options||!names.includes(options.operation.apiName))throw new TaskError("application task operation does not authorize this action",403);
}
export const freeApplicationJobDigest=(value:unknown)=>createHash("sha256").update(canonicalApplicationJson(value)).digest("hex");
/** Every actual step input, fixed publication and attempt is part of the signed native request. */
export function freeApplicationCredentialBinding(scope:FreeApplicationJobScope,job:FreeApplicationJob) {
  return {domain:"free-application",operation:job.currentOperationBinding?.operation.apiName??"",projectId:scope.projectId,request:{
    scope,jobId:job.jobId,attempt:job.attempts,createdAt:job.createdAt,requestDigest:job.requestDigest,
    idempotencyKey:job.idempotencyKey,title:job.title,sources:job.sources,steps:job.steps,metadata:job.metadata,
    applicationVersion:job.applicationVersion,applicationArtifactSha256:job.applicationArtifactSha256,
    agentId:job.agentId,agentResourceId:job.agentResourceId,agentVersion:job.agentVersion,
    applicationAuthorityFingerprint:job.applicationAuthorityFingerprint,submission:job.operationBinding,current:job.currentOperationBinding}};
}
const authority=(context:FreeApplicationContext)=>{const value=context.getOriginalCredentialAuthority?.();if(!value)throw new TaskError("application original credential authority is unavailable",503);return value;};
export async function requireFreeApplicationCaller(context:FreeApplicationContext,scope:FreeApplicationJobScope,options?:FreeApplicationNativeInvocationOptions,write=false) {
  const access=options?.access,consumer=access&&readPlatformModelAccessContext(access);
  if(!options||!access?.principal||!consumer||consumer.actorId!==scope.actor||access.principal.id!==scope.actor
    ||access.organizationId!==scope.organizationId||access.spaceId!==scope.spaceId||access.projectId!==scope.projectId
    ||access.resourceId!==scope.applicationResourceId||access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)throw new TaskError("application task requires its original request authority",403);
  if(write&&(!["verified_session","api_key"].includes(access.principal.source??"")||platformModelAccessHasAdditionalAuthority(access)))throw new TaskError("application task writes require an original primary credential",403);
  if(![...Object.values(FREE_APPLICATION_TASK_OPERATIONS),FREE_APPLICATION_EXECUTE_OPERATION,FREE_APPLICATION_WINDOW_OPERATION].includes(options.operation.apiName))throw new TaskError("application task operation is invalid",409);
  const fresh=await consumer.resolvePrincipal(scope.actor,{organizationId:scope.organizationId,spaceId:scope.spaceId});
  if(!fresh)throw new TaskError("application task original credential was revoked",403);
  const bounded={...access,mode:write?"use" as const:"read" as const,principal:intersectPlatformPrincipal(fresh,access.principal)};copyPlatformModelAccessContext(access,bounded);
  if(!context.tools?.operations)throw new TaskError("application task operation is unavailable",503);
  if(write)context.tools.operations.assertContract(options.operation,bounded,options.surface);
  else context.tools.operations.assertResultOriginContract(options.operation,bounded,options.surface);
  const current=await resolveFreeApplicationTaskAuthority(context,scope,undefined,write?"write":"read",bounded.principal);
  return {access:bounded,authority:current};
}
export async function captureFreeApplicationJob(context:FreeApplicationContext,scope:FreeApplicationJobScope,job:FreeApplicationJob,options:FreeApplicationNativeInvocationOptions) {
  const caller=await requireFreeApplicationCaller(context,scope,options,true);
  job.schemaVersion=2;job.currentOperationBinding={operation:structuredClone(options.operation),surface:options.surface};
  job.nativeAdmission=await authority(context).capture(caller.access,freeApplicationCredentialBinding(scope,job));
  await resolveFreeApplicationJobAuthority(context,scope,job,true);
  return job;
}
/** Worker authority is reconstructed exclusively from the signed canonical credential, never from actorId. */
export async function resolveFreeApplicationJobAuthority(context:FreeApplicationContext,scope:FreeApplicationJobScope,job:FreeApplicationJob,write=false) {
  if(job.schemaVersion!==2||!job.nativeAdmission||!job.operationBinding||!job.currentOperationBinding||job.attempts<1)throw new TaskError("legacy application task has no original credential proof",409);
  if(![FREE_APPLICATION_TASK_OPERATIONS.submit,FREE_APPLICATION_EXECUTE_OPERATION].includes(job.operationBinding.operation.apiName)
    ||![FREE_APPLICATION_TASK_OPERATIONS.submit,FREE_APPLICATION_TASK_OPERATIONS.retry,FREE_APPLICATION_EXECUTE_OPERATION].includes(job.currentOperationBinding.operation.apiName))throw new TaskError("application task admission operation is invalid",409);
  const consumer=await authority(context).resolve(job.nativeAdmission,freeApplicationCredentialBinding(scope,job));
  if(consumer.actorId!==scope.actor||consumer.organizationId!==scope.organizationId||consumer.spaceId!==scope.spaceId)throw new TaskError("application task original scope changed",403);
  const access=bindPlatformModelAccessContext({organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:scope.projectId,
    resourceId:scope.applicationResourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,mode:write?"use" as const:"read" as const,principal:consumer.principal},consumer);
  const current=await authorizeFreeApplicationTask(context,scope,job,true,consumer.principal,write);
  const operations=context.tools?.operations;if(!operations)throw new TaskError("application task operation is unavailable",503);
  if(write){operations.assertContract(job.operationBinding.operation,access,job.operationBinding.surface);
    operations.assertContract(job.currentOperationBinding.operation,access,job.currentOperationBinding.surface);}
  else {operations.assertResultOriginContract(job.operationBinding.operation,access,job.operationBinding.surface);
    operations.assertResultOriginContract(job.currentOperationBinding.operation,access,job.currentOperationBinding.surface);}
  // Refresh after publication/source IO; revocation during that IO must prevent dispatch/commit/delivery.
  const after=await authority(context).resolve(job.nativeAdmission,freeApplicationCredentialBinding(scope,job));
  if(freeApplicationJobDigest(after.principal)!==freeApplicationJobDigest(consumer.principal))throw new TaskError("application task authority changed during source validation",403);
  return {...current,objectAccess:access};
}
export async function requireFreeApplicationJobCaller(context:FreeApplicationContext,scope:FreeApplicationJobScope,job:FreeApplicationJob,options?:FreeApplicationNativeInvocationOptions,write=false) {
  const caller=await requireFreeApplicationCaller(context,scope,options,write);
  if(job.schemaVersion!==2||!job.nativeAdmission)throw new TaskError("legacy task private authority is unavailable",409);
  if(write&&platformModelAccessHasAdditionalAuthority(caller.access))throw new TaskError("delegated application task writes are unsupported",403);
  const presented=await capturePlatformModelAuthorityCredential(caller.access);
  if(!presented||freeApplicationJobDigest(presented.reference)!==freeApplicationJobDigest(job.nativeAdmission.credential))throw new TaskError("application task belongs to a different original credential",403);
  const restored=await resolveFreeApplicationJobAuthority(context,scope,job,write);
  const access={...caller.access,principal:intersectPlatformPrincipal(restored.principal,caller.access.principal)};copyPlatformModelAccessContext(caller.access,access);
  await authorizeFreeApplicationTask(context,scope,job,true,access.principal,write);
  const fresh=await readPlatformModelAccessContext(access)!.resolvePrincipal(scope.actor,{organizationId:scope.organizationId,spaceId:scope.spaceId});
  if(!fresh||freeApplicationJobDigest(intersectPlatformPrincipal(fresh,access.principal))!==freeApplicationJobDigest(access.principal))throw new TaskError("application task original authority changed during access",403);
  return {...restored,access};
}
