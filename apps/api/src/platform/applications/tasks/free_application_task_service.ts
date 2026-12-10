import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {assertFreeApplicationNativeAction,captureFreeApplicationJob,requireFreeApplicationCaller,requireFreeApplicationJobCaller,resolveFreeApplicationJobAuthority,type FreeApplicationNativeInvocationOptions} from "../jobs/free_application_job_authority.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { PlatformOperationSurface } from "#shared/platform-operations";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { FreeApplicationContext } from "../runtime/free_application_context.js";
import { assertFreeApplicationJobRequest, freeApplicationJobRequestSchema, type FreeApplicationJob, type FreeApplicationJobScope } from "../jobs/free_application_job_contract.js";
import { createFreeApplicationJobQueue } from "../jobs/free_application_job_queue.js";
import { authorizeFreeApplicationTask, authorizeFreeApplicationTaskSources, readFreeApplicationTaskResult,
  resolveFreeApplicationTaskAuthority, type FreeApplicationTaskPublicationPin } from "./free_application_task_authority.js";
import { performFreeApplicationTask } from "./free_application_task_execution.js";
import { FreeApplicationTaskError as TaskError } from "./free_application_task_error.js";
import { canonicalApplicationJson } from "../runtime/free_application_json.js";
import {FREE_APPLICATION_EXECUTE_OPERATION,FREE_APPLICATION_WINDOW_OPERATION} from "./free_application_task_completion_contract.js";
import { FREE_APPLICATION_TASK_OPERATIONS } from "./free_application_task_contract.js";
import { publicFreeApplicationTaskResult } from "./free_application_task_result_projection.js";
import { optionalToolResultSourceAuthority } from "../capabilities/optional_tool_result_source_authority.js";

const services = new WeakMap<PlatformPersistenceService, Map<string, FreeApplicationTaskService>>();
export type FreeApplicationTaskService = ReturnType<typeof createFreeApplicationTaskService>;

export const publicFreeApplicationJob = (job: FreeApplicationJob) => ({ schemaVersion: job.schemaVersion, jobId: job.jobId, title: job.title,
  sources: job.sources, steps: job.steps, metadata: job.metadata, status: job.status, stage: job.stage, currentStepId: job.currentStepId,
  attempts: job.attempts, createdAt: job.createdAt, updatedAt: job.updatedAt, resultRefs: job.resultRefs,
  ...(job.cancellationRequestedAt ? { cancellationRequestedAt: job.cancellationRequestedAt } : {}),
  ...(job.cancellationCompletedAt ? { cancellationCompletedAt: job.cancellationCompletedAt } : {}), ...(job.error ? { error: job.error } : {}) });

/** One domain service/worker per existing persistence receiver and namespace, shared by every transport. */
export function getFreeApplicationTaskService(context: FreeApplicationContext): FreeApplicationTaskService {
  if (!context.persistence) throw new TaskError("durable application tasks are unavailable", 503);
  let scoped = services.get(context.persistence);
  if (!scoped) { scoped = new Map(); services.set(context.persistence, scoped); }
  const namespace = persistenceNamespace(context.persistenceNamespace);
  let service = scoped.get(namespace);
  if (!service) { service = createFreeApplicationTaskService(context, namespace); scoped.set(namespace, service); }
  return service;
}

export function disposeFreeApplicationTaskService(context: FreeApplicationContext): void {
  if (!context.persistence) return;
  const scoped = services.get(context.persistence), namespace = persistenceNamespace(context.persistenceNamespace);
  scoped?.get(namespace)?.dispose(); scoped?.delete(namespace);
  if (!scoped?.size) services.delete(context.persistence);
}

function createFreeApplicationTaskService(context: FreeApplicationContext, namespace: string) {
  const queue = createFreeApplicationJobQueue({ persistence: context.persistence!, namespace,
    authorize:(scope,job)=>resolveFreeApplicationJobAuthority(context,scope,job,true),
    perform: (scope, job, update, signal) => performFreeApplicationTask(context, scope, job, update, signal) });
  const authorize = (scope: FreeApplicationJobScope, pin: FreeApplicationTaskPublicationPin, mode: "read" | "write" = "read", options?:FreeApplicationNativeInvocationOptions) =>
    options?requireFreeApplicationCaller(context,scope,options,mode==="write").then(value=>resolveFreeApplicationTaskAuthority(context,scope,pin,mode,value.access.principal)):
      Promise.reject(new TaskError("application task requires its original request authority",403));
  const find = async (scope: FreeApplicationJobScope, id: string) => {
    const job = await queue.get(scope, id);
    if (!job) throw new TaskError("application task not found", 404);
    return structuredClone(job);
  };
  const admissionBinding = (scope: FreeApplicationJobScope, principal: PlatformObjectSetPrincipal,
    expected?: FreeApplicationJob["operationBinding"], surface: PlatformOperationSurface = expected?.surface ?? "http") => {
    const registry = context.tools!.operations;
    if (!registry) return expected;
    const current = registry.list({ organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId,
      resourceId: scope.applicationResourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE, mode: "use", principal }, surface)
      .find(({ definition }) => definition.apiName === (expected?.operation.apiName ?? FREE_APPLICATION_TASK_OPERATIONS.submit));
    if (!current) throw new TaskError("application task operation is unavailable", 409);
    const { generation: _generation, ...operation } = current.identity;
    if (expected && canonicalApplicationJson(expected.operation) !== canonicalApplicationJson(operation)) throw new TaskError("application task operation changed", 409);
    return { operation, surface };
  };
  async function readResults(scope: FreeApplicationJobScope, pin: FreeApplicationTaskPublicationPin, id: string, stepId?: string, options?:FreeApplicationNativeInvocationOptions) {
    assertFreeApplicationNativeAction(options,FREE_APPLICATION_TASK_OPERATIONS.results,FREE_APPLICATION_TASK_OPERATIONS.readResult,FREE_APPLICATION_EXECUTE_OPERATION,FREE_APPLICATION_WINDOW_OPERATION);
    await authorize(scope, pin,"read",options);
    const job = await find(scope, id);
    const nativeAuthority=job.schemaVersion===2?await requireFreeApplicationJobCaller(context,scope,job,options):await requireFreeApplicationCaller(context,scope,options);
    const consumer=readPlatformModelAccessContext(nativeAuthority.access)!;
    const sourceContext={...context,auth:context.auth&&{...context.auth,resolveObjectSecurityPrincipal:async(actor:string,tenant:{organizationId:string;spaceId:string})=>(await consumer.resolvePrincipal(actor,tenant))??null}};
    if (job.status !== "completed") throw new TaskError("application task is not complete", 409);
    await authorizeFreeApplicationTask(context, scope, job, false,nativeAuthority.access.principal);
    const receipts = stepId === undefined ? job.resultRefs : job.resultRefs.filter((ref) => ref.stepId === stepId);
    if (stepId !== undefined && receipts.length !== 1) throw new TaskError("application task result not found", 404);
    const results = [];
    for (const ref of receipts) {
      const record = structuredClone(await readFreeApplicationTaskResult(context, scope, job, ref.stepId, ref.resultId, ref.sha256));
      await optionalToolResultSourceAuthority(sourceContext, record.tool.name)?.authorize(sourceContext, record, { actor: scope.actor, organizationId: scope.organizationId,
        spaceId: scope.spaceId, projectId: scope.projectId, applicationResourceId: scope.applicationResourceId });
      const fresh = await readFreeApplicationTaskResult(context, scope, job, ref.stepId, ref.resultId, ref.sha256);
      if (canonicalApplicationJson(fresh) !== canonicalApplicationJson(record)) throw new TaskError("task result seal changed", 409);
      results.push({ stepId: ref.stepId, resultId: record.resultId, sha256: record.sha256, result: publicFreeApplicationTaskResult(record.result, record.resultId) });
    }
    await authorize(scope, pin,"read",options);
    if(job.schemaVersion===2)await requireFreeApplicationJobCaller(context,scope,job,options);
    else await authorizeFreeApplicationTask(context,scope,job,false,(await requireFreeApplicationCaller(context,scope,options)).access.principal);
    return { job, results };
  }
  return {
    authorize,
    originalCaller:(scope:FreeApplicationJobScope,job:FreeApplicationJob,options:FreeApplicationNativeInvocationOptions,write=false)=>requireFreeApplicationJobCaller(context,scope,job,options,write),
    startWorker: () => queue.start(),
    async submit(scope: FreeApplicationJobScope, pin: FreeApplicationTaskPublicationPin, value: unknown, options?:FreeApplicationNativeInvocationOptions) {
      const parsed = freeApplicationJobRequestSchema.safeParse(value);
      if (!parsed.success) throw new TaskError("invalid application task request", 400);
      const body = parsed.data; assertFreeApplicationJobRequest(body);
      const { publication, bridge, access, principal, fingerprint } = await authorize(scope, pin, "write",options);
      if(![FREE_APPLICATION_TASK_OPERATIONS.submit,FREE_APPLICATION_EXECUTE_OPERATION].includes(options?.operation.apiName??""))throw new TaskError("application task submit contract is required",409);
      const operationBinding = admissionBinding(scope, principal, options);
      for (const step of body.steps) if (!bridge.tools.includes(step.tool) || context.tools!.describe(step.tool)?.permission !== "read") {
        throw new TaskError("task tool is outside its published read capabilities", 403);
      }
      await authorizeFreeApplicationTaskSources(context, scope, body, bridge.resourceIds, access);
      if ((await authorize(scope, pin, "write",options)).fingerprint !== fingerprint) throw new TaskError("application task publication authority changed", 409);
      const result=await queue.enqueue(scope, { ...body, applicationVersion: publication.version, applicationArtifactSha256: publication.artifact.sha256,
        agentId: bridge.agent!.agentId, agentResourceId: bridge.agent!.resourceId, agentVersion: bridge.agent!.version,
        applicationAuthorityFingerprint: fingerprint,
        ...(operationBinding ? { operationBinding } : {}) },job=>captureFreeApplicationJob(context,scope,job,options!),job=>requireFreeApplicationJobCaller(context,scope,job,options,true));
      await requireFreeApplicationJobCaller(context,scope,result,options,true);
      return result;
    },
    /** A lost admission may be recovered, never replayed or signed from a legacy row. */
    async recoverAdmission(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,value:unknown,options?:FreeApplicationNativeInvocationOptions) {
      assertFreeApplicationNativeAction(options,FREE_APPLICATION_TASK_OPERATIONS.submit,FREE_APPLICATION_EXECUTE_OPERATION);
      const parsed=freeApplicationJobRequestSchema.safeParse(value);if(!parsed.success)throw new TaskError("invalid application task request",400);
      assertFreeApplicationJobRequest(parsed.data);await authorize(scope,pin,"read",options);
      const job=await queue.findByKey(scope,parsed.data.idempotencyKey);if(!job)return null;
      if(job.attempts!==1||job.currentOperationBinding?.operation.apiName!==options!.operation.apiName)throw new TaskError("application task admission attempt changed",409);
      const request={idempotencyKey:job.idempotencyKey,title:job.title,sources:job.sources,steps:job.steps,metadata:job.metadata};
      if(canonicalApplicationJson(request)!==canonicalApplicationJson(parsed.data))throw new TaskError("application task idempotency key was reused with different input",409);
      await requireFreeApplicationJobCaller(context,scope,job,options);
      const fresh=await find(scope,job.jobId);
      if(canonicalApplicationJson(fresh.nativeAdmission)!==canonicalApplicationJson(job.nativeAdmission)||fresh.attempts!==job.attempts)throw new TaskError("application task admission changed during recovery",409);
      await requireFreeApplicationJobCaller(context,scope,fresh,options);return fresh;
    },
    async list(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,options?:FreeApplicationNativeInvocationOptions) {
      if(options)assertFreeApplicationNativeAction(options,FREE_APPLICATION_TASK_OPERATIONS.list);
      await authorize(scope,pin,"read",options);const jobs=await queue.list(scope);await authorize(scope,pin,"read",options);return jobs;
    },
    async get(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,id:string,options?:FreeApplicationNativeInvocationOptions) {
      if(options)assertFreeApplicationNativeAction(options,FREE_APPLICATION_TASK_OPERATIONS.status,FREE_APPLICATION_TASK_OPERATIONS.list,FREE_APPLICATION_TASK_OPERATIONS.submit,FREE_APPLICATION_TASK_OPERATIONS.cancel,FREE_APPLICATION_TASK_OPERATIONS.retry,FREE_APPLICATION_TASK_OPERATIONS.results,FREE_APPLICATION_TASK_OPERATIONS.readResult,FREE_APPLICATION_EXECUTE_OPERATION,FREE_APPLICATION_WINDOW_OPERATION);
      await authorize(scope,pin,"read",options);const job=await find(scope,id);await authorize(scope,pin,"read",options);return job;
    },
    async cancel(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,id:string,options?:FreeApplicationNativeInvocationOptions) {
      if(![FREE_APPLICATION_TASK_OPERATIONS.cancel,FREE_APPLICATION_EXECUTE_OPERATION].includes(options?.operation.apiName??""))throw new TaskError("application task cancel contract is required",409);
      await authorize(scope,pin,"write",options);const job=await find(scope,id);await requireFreeApplicationJobCaller(context,scope,job,options,true);
      const result=await queue.cancel(scope,id,value=>requireFreeApplicationJobCaller(context,scope,value,options,true));
      await requireFreeApplicationJobCaller(context,scope,result,options,true);return result;
    },
    async retry(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,id:string,options?:FreeApplicationNativeInvocationOptions) {
      if(options?.operation.apiName!==FREE_APPLICATION_TASK_OPERATIONS.retry)throw new TaskError("application task retry contract is required",409);
      await authorize(scope,pin,"write",options);const job=await find(scope,id);
      const original=await requireFreeApplicationJobCaller(context,scope,job,options,true);
      const bounded={...options!,access:original.access};
      return queue.retry(scope,id,undefined,value=>captureFreeApplicationJob(context,scope,value,bounded),
        value=>requireFreeApplicationJobCaller(context,scope,value,options,true));
    },
    open:(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,id:string,options?:FreeApplicationNativeInvocationOptions)=>readResults(scope,pin,id,undefined,options),
    readResult:(scope:FreeApplicationJobScope,pin:FreeApplicationTaskPublicationPin,id:string,stepId:string,options?:FreeApplicationNativeInvocationOptions)=>readResults(scope,pin,id,stepId,options),
    async authorizeStoredResult(scope: FreeApplicationJobScope, jobId: string, stepId: string, resultId: string, sha256: string, options?:FreeApplicationNativeInvocationOptions) {
      const authority = await resolveFreeApplicationTaskAuthority(context, scope);
      const current = await readResults(scope, { expectedApplicationVersion: authority.publication.version, expectedArtifactSha256: authority.publication.artifact.sha256 }, jobId, stepId,options);
      const receipt = current.results[0]!;
      if (receipt.resultId !== resultId || receipt.sha256 !== sha256) throw new TaskError("task result is outside its sealed receipt", 404);
      return receipt.result;
    },
    drain: () => queue.drain(),
    dispose: () => queue.dispose()
  };
}

export function startFreeApplicationTaskWorker(context: FreeApplicationContext): void {
  if (context.persistence?.freeApplicationAnalysis && context.persistence.withAdvisoryLock && context.projects && context.tools
    && context.agents && context.auth?.resolveObjectSecurityPrincipal) getFreeApplicationTaskService(context).startWorker();
}
