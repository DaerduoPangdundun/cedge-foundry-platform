import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import type {NativeOperationCredentialAuthority,NativeOperationCredentialBinding} from "../../platform/operations/platform_operation_native_credential.js";
import {capturePlatformModelAuthorityCredential,bindPlatformModelAccessContext,copyPlatformModelAccessContext,readPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../../platform/model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {pipelineHash,pipelineError} from "../core/pipeline_execution_authority.js";
import type {PipelineBuildCheckpoint} from "./pipeline_build_model.js";
export function pipelineBuildCredentialBinding(job: Pick<PipelineBuildCheckpoint,"jobId"|"attempt"|"projectId"|"resourceId"|"pin"|"requestDigest"|"operation"|"submissionOperation"|"surface">): NativeOperationCredentialBinding {
  if (!job.operation || !job.submissionOperation || !job.surface) throw pipelineError("Pipeline original operation contract is unavailable.",403);
  return {domain:"pipeline-build",operation:job.operation.apiName,projectId:job.projectId,request:{jobId:job.jobId,attempt:job.attempt,
    resourceId:job.resourceId,resourceType:"data-pipeline",pin:job.pin,requestDigest:job.requestDigest,operation:job.operation,submissionOperation:job.submissionOperation,surface:job.surface}};
}
/** Restore exclusively from the original signed credential. Legacy actor/principal snapshots are not delegation. */
export async function restorePipelineBuildContext(job: PipelineBuildCheckpoint, authority: NativeOperationCredentialAuthority | undefined): Promise<PlatformOperationContext> {
  if (!authority) throw pipelineError("Pipeline original credential authority is unavailable.",503);
  if (job.schemaVersion !== 2 || !job.admission || !job.binding || pipelineHash(job.binding)!==pipelineHash(pipelineBuildCredentialBinding(job))
    || job.admission.actor!==job.actor || job.admission.organizationId!==job.organizationId || job.admission.spaceId!==job.spaceId) throw pipelineError("Pipeline legacy or unproved original authority is unavailable.",403);
  let consumer;
  try {consumer=await authority.resolve(job.admission,job.binding);} catch {throw pipelineError("Pipeline original credential is unavailable or changed.",403);}
  if (consumer.actorId!==job.actor || consumer.organizationId!==job.organizationId || consumer.spaceId!==job.spaceId
    || pipelineHash(consumer.principal)!==pipelineHash(intersectPlatformPrincipal(job.admission.ceiling,job.admission.ceiling))) throw pipelineError("Pipeline original credential authority was reduced.",403);
  const access=bindPlatformModelAccessContext({organizationId:job.organizationId,spaceId:job.spaceId,projectId:job.projectId,
    resourceId:job.resourceId,resourceType:"data-pipeline",scope:"project" as const,mode:"use" as const,principal:consumer.principal},consumer);
  return {actor:job.actor,organizationId:job.organizationId,spaceId:job.spaceId,surface:job.surface,access};
}
/** A caller must retain the same real primary credential, together with any current SDK/source restrictions. */
export async function requirePipelineBuildCaller(job: PipelineBuildCheckpoint, context: PlatformOperationContext, authority: NativeOperationCredentialAuthority | undefined, write=false): Promise<PlatformOperationContext> {
  if (job.actor!==context.actor || job.organizationId!==context.organizationId || job.spaceId!==context.spaceId || job.projectId!==context.access.projectId
    || job.resourceId!==context.access.resourceId || context.access.resourceType!=="data-pipeline" || !context.access.principal || context.access.principal.id!==context.actor) throw pipelineError();
  const consumer=readPlatformModelAccessContext(context.access);
  if (!consumer || write && (context.access.principal.source!=="verified_session" || platformModelAccessHasAdditionalAuthority(context.access))) throw pipelineError("Pipeline controls require the original primary interactive credential.",403);
  let captured;
  try {captured=await capturePlatformModelAuthorityCredential(context.access);} catch {throw pipelineError("Pipeline caller credential is unavailable.",403);}
  if (!captured || !job.admission || pipelineHash(captured.reference)!==pipelineHash(job.admission.credential)) throw pipelineError("Pipeline job belongs to a different original credential.",403);
  const restored=await restorePipelineBuildContext(job,authority);
  const principal=intersectPlatformPrincipal(intersectPlatformPrincipal(restored.access.principal!,captured.principal),context.access.principal);
  const access={...context.access,principal}; copyPlatformModelAccessContext(context.access,access);
  return {...context,access};
}
export async function capturePipelineBuildCredential(job: PipelineBuildCheckpoint, context: PlatformOperationContext, authority: NativeOperationCredentialAuthority | undefined): Promise<PipelineBuildCheckpoint> {
  if (!authority) throw pipelineError("Pipeline original credential authority is unavailable.",503);
  if (context.access.principal?.source!=="verified_session" || platformModelAccessHasAdditionalAuthority(context.access)) throw pipelineError("Pipeline admission requires the original primary interactive credential.",403);
  const binding=pipelineBuildCredentialBinding(job);
  let admission;
  try {admission=await authority.capture(context.access,binding);} catch {throw pipelineError("Pipeline original credential admission is unavailable.",403);}

  const next={...job,schemaVersion:2 as const,binding,admission}; delete next.principal;
  await restorePipelineBuildContext(next,authority);
  return next;
}
