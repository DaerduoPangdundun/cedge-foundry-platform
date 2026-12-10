import type {PlatformOperationContext, PlatformOperationRegistry} from "../operations/platform_operation_registry.js";
import type {NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import {bindPlatformModelAccessContext,capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority} from "../operations/platform_operation_project_authority.js";
import type {CadJobCheckpoint, CadStableOperation} from "./cad_job_model.js";
import {cadSourceAuthority, cadDigest, cadDenied, CadError, type CadSourceServices} from "./cad_source.js";
export interface CadJobAuthorityOptions extends CadSourceServices {
  credentialAuthority: NativeOperationCredentialAuthority;
  operations(): Pick<PlatformOperationRegistry, "assertContract"|"assertTaskContract"> | undefined;
}
export function stableCadOperation(context: PlatformOperationContext): CadStableOperation {
  if (!context.operation) return cadDenied("Native CAD job admission requires its registered operation contract.", 503);
  const {generation: _activation, ...operation} = context.operation; return structuredClone(operation);
}
export function cadJobBoundRequest(job: Pick<CadJobCheckpoint, "source" | "action" | "table" | "allowPartialDisplay" | "operation" | "jobId" | "idempotencyKey"> & Partial<Pick<CadJobCheckpoint,"version"|"attempt"|"submissionOperation">>) {
  return {jobId: job.jobId, idempotencyKey: job.idempotencyKey, source: job.source, action: job.action, ...(job.table ? {table: job.table} : {}),
    ...(job.allowPartialDisplay !== undefined ? {allowPartialDisplay: job.allowPartialDisplay} : {}), operation: job.operation,...(job.version==="cad-job-v2"?{version:job.version,attempt:job.attempt,submissionOperation:job.submissionOperation}:{})};
}
export async function requireCadWrite(options: CadSourceServices, context: PlatformOperationContext) {
  if (!["verified_session","mcp_oauth"].includes(context.access.principal?.source ?? '')) return cadDenied("CAD job controls require an original human credential.");
  await resolvePlatformOperationProjectAuthority(options, context, {mode: "write", requireResource: true, requireActiveResource: true, resourceTypes: ["upload-files"], allowedPrincipalSources: ["verified_session","mcp_oauth"]});
}
/** Rebuild only from the signed original credential reference; never resolve a fresh actor as a delegation substitute. */
async function restoreCadJobContext(options: CadJobAuthorityOptions, job: CadJobCheckpoint, signal?: AbortSignal, write = false) {
  if (job.binding.domain !== "cad" || job.binding.operation !== job.operation.apiName || job.binding.projectId !== job.projectId
    || cadDigest(job.binding.request) !== cadDigest(cadJobBoundRequest(job))) return cadDenied("CAD job request binding is invalid.", 409);
  const consumer = await options.credentialAuthority.resolve(job.admission, job.binding);
  if (cadDigest(consumer.principal) !== cadDigest(intersectPlatformPrincipal(job.admission.ceiling, job.admission.ceiling)))
    return cadDenied("The original CAD job authority was reduced or revoked.");
  const access = bindPlatformModelAccessContext({organizationId: job.organizationId, spaceId: job.spaceId, projectId: job.projectId,
    resourceId: job.resourceId, resourceType: "upload-files", scope: "project" as const, mode: "use" as const, principal: consumer.principal}, consumer);
  const context: PlatformOperationContext = {organizationId: job.organizationId, spaceId: job.spaceId, actor: job.actor, access, surface: job.surface, signal};
  const operations = options.operations(); if (!operations) return cadDenied("CAD operation authority is unavailable.", 503);
  if(job.version==="cad-job-v2") {
    if(!job.submissionOperation)return cadDenied("CAD original submission contract is unavailable.",409);
    if(write){operations.assertContract(job.submissionOperation,access,job.surface);operations.assertContract(job.operation,access,job.surface);}
    else {operations.assertTaskContract(job.submissionOperation,access,job.surface);if(job.operation.apiName!==job.submissionOperation.apiName)operations.assertContract(job.operation,access,job.surface);}
  } else operations.assertContract(job.operation, access, job.surface);
  if (write) await requireCadWrite(options, context);
  return context;
}
function readCadJobSource(options: CadJobAuthorityOptions, job: CadJobCheckpoint, context: PlatformOperationContext) {
  return cadSourceAuthority(options, context, {expectedCatalogSha256: job.source.catalogSha256,
    expectedUnitPolicySha256: job.source.unitPolicySha256, expectedEngineRevision: job.source.engine.revision},
    {fileId: job.source.fileId, sourceSha256: job.source.sourceSha256});
}
async function readAdmittedCadJobSource(options: CadJobAuthorityOptions, job: CadJobCheckpoint, context: PlatformOperationContext) {
  const source=await readCadJobSource(options,job,context);
  if (cadDigest(source.pin) !== cadDigest(job.source)) return cadDenied("CAD job no longer refers to the exact admitted source.", 409);
  return source;
}
export async function resolveCadJobAuthority(options: CadJobAuthorityOptions, job: CadJobCheckpoint, signal?: AbortSignal, write = false) {
  const context=await restoreCadJobContext(options,job,signal,write);
  return {context,source:await readAdmittedCadJobSource(options,job,context)};
}
async function assertCadJobCaller(options: CadJobAuthorityOptions, job: CadJobCheckpoint, context: PlatformOperationContext, write = false, privateResult = false, requirePrimary = false) {
  if (context.actor !== job.actor || context.organizationId !== job.organizationId || context.spaceId !== job.spaceId
    || context.access.projectId !== job.projectId || context.access.resourceId !== job.resourceId || context.access.resourceType !== "upload-files") return cadDenied();
  if(requirePrimary||job.version==="cad-job-v2"&&(write||privateResult)) {
    if(!["verified_session","mcp_oauth"].includes(context.access.principal?.source ?? '')||platformModelAccessHasAdditionalAuthority(context.access))return cadDenied("CAD private task access requires its original primary human credential.");
    const presented=await capturePlatformModelAuthorityCredential(context.access);
    if(!presented||cadDigest(presented.reference)!==cadDigest(job.admission.credential))return cadDenied("CAD task belongs to a different original credential.");
  }
}
export async function requireCadJobCaller(options: CadJobAuthorityOptions, job: CadJobCheckpoint, context: PlatformOperationContext, write = false, privateResult = false, requirePrimary = false) {
  await assertCadJobCaller(options,job,context,write,privateResult,requirePrimary);
  if(job.action==="scene"&&!write){
    const original=await restoreCadJobContext(options,job,context.signal);
    const caller=currentCadJobCallerContext(job,context,original,requirePrimary);
    // The scope and original credential are established. Both independent
    // source reads must finish with their own current authorization checks.
    const [source,callerSource]=await Promise.allSettled([
      readAdmittedCadJobSource(options,job,original),readCadJobSource(options,job,caller),
    ]);
    if(source.status==="rejected")throw source.reason;
    if(callerSource.status==="rejected")throw callerSource.reason;
    return {context:caller,source:source.value,callerSource:callerSource.value};
  }
  const restored=await resolveCadJobAuthority(options,job,context.signal,write);
  context=currentCadJobCallerContext(job,context,restored.context,requirePrimary);
  if (write) await requireCadWrite(options, context);
  const callerSource=await readCadJobSource(options,job,context);
  return {...restored,context,callerSource};
}

function currentCadJobCallerContext(job:CadJobCheckpoint,context:PlatformOperationContext,original:PlatformOperationContext,requirePrimary=false) {
  if(job.version!=="cad-job-v2"&&!requirePrimary)return context;
  if(!context.access.principal)return cadDenied();
  const access={...context.access,principal:intersectPlatformPrincipal(original.access.principal!,context.access.principal)};
  copyPlatformModelAccessContext(context.access,access);
  return {...context,access};
}

/** One transfer owns the source leases; all credential and contract gates remain fresh. */
export function createCadJobCallerCheckpoint(options:CadJobAuthorityOptions,job:CadJobCheckpoint,context:PlatformOperationContext) {
  let current:Awaited<ReturnType<typeof requireCadJobCaller>>|undefined;
  return async()=>{
    if(!current){current=await requireCadJobCaller(options,job,context,false,true,true);return current;}
    await assertCadJobCaller(options,job,context,false,true,true);
    const original=await restoreCadJobContext(options,job,context.signal);
    const caller=currentCadJobCallerContext(job,context,original,true);
    if(cadDigest(caller.access.principal)!==cadDigest(current.context.access.principal)){
      current=await requireCadJobCaller(options,job,context,false,true,true);
      return current;
    }
    try{
      const [originalSourceCheck, callerSourceCheck] = await Promise.allSettled([
        current.source.assertCurrent(),
        current.callerSource.assertCurrent(),
      ]);
      if (originalSourceCheck.status === "rejected") throw originalSourceCheck.reason;
      if (callerSourceCheck.status === "rejected") throw callerSourceCheck.reason;
    }catch(error){
      // Only a source checkpoint's conflict can reopen the pinned leases.
      // Credential, contract, provider and cancellation failures keep their priority.
      if(context.signal?.aborted||!(error instanceof CadError)||error.code!=="cad_source_unavailable"||error.status!==409)throw error;
      current=await requireCadJobCaller(options,job,context,false,true,true);
    }
    return current;
  };
}
