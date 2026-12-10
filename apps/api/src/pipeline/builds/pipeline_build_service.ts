import {platformModelAccessHasAdditionalAuthority} from "../../platform/model-resources/platform_model_access_context.js";
import type {NativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {capturePipelineBuildCredential,requirePipelineBuildCaller} from "./pipeline_build_credential_authority.js";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import type {PipelineExecutionPin} from "../core/pipeline_execution_authority.js";
import type { PipelineDeploymentRecord } from "#shared/pipeline";
import type { PlatformOperationContext } from "../../platform/operations/platform_operation_registry.js";
import type { PlatformExecutionKernelPersistence } from "../../platform/executions/platform_execution_kernel.js";
import { hasPipelineExecutionFence, pipelineError, pipelineHash, resolvePipelineExecutionAuthority, resolvePipelineProjectAuthority, type PipelineDomainServices } from "../core/pipeline_execution_authority.js";
import { PIPELINE_BUILD_PROVIDER, canRetryPipelineBuild, pipelineBuildExecutionId, pipelineBuildSummary, type PipelineBuildCheckpoint, type PipelineBuildRequest, type PipelineBuildSummary } from "./pipeline_build_model.js";
import { PipelineBuildStore, type PipelineBuildView } from "./pipeline_build_store.js";
import { assertPipelineBuildOperation, authorizePipelineBuild, runPipelineBuildOnce } from "./pipeline_build_worker.js";
import { verifyPipelineDatasetResume } from "./pipeline_build_dataset_resume.js";
export interface PipelineBuildServiceOptions {
    credentialAuthority?: NativeOperationCredentialAuthority;
    services: PipelineDomainServices;
    kernel: PlatformExecutionKernelPersistence;
    namespace: string;
    supportedTenants?: Array<{
        organizationId: string;
        spaceId: string;
    }>;
    now?: () => string;
    leaseMs?: number;
}
export interface PipelineTaskNativeBinding {build:PipelineBuildSummary;authorityExpiresAt:string;request:{pin:PipelineExecutionPin;requestDigest:string}}
export interface PipelineRecoveredTaskAdmission {admission:{phase:"admitted";job:PlatformOperationJobRef;build:PipelineBuildSummary};authorityContext:PlatformOperationContext;authorityExpiresAt:string}
export interface PipelineBuildService {
    recoverTaskAdmission(context:PlatformOperationContext,request:PipelineBuildRequest):Promise<PipelineRecoveredTaskAdmission|null>;
    taskBinding(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:PipelineBuildRequest|{pin:PipelineExecutionPin;requestDigest:string}):Promise<PipelineTaskNativeBinding>;
    submit(context: PlatformOperationContext, request: PipelineBuildRequest): Promise<PipelineBuildSummary>;
    get(context: PlatformOperationContext, jobId: string): Promise<PipelineBuildSummary>;
    list(context: PlatformOperationContext): Promise<PipelineBuildSummary[]>;
    result(context: PlatformOperationContext, jobId: string): Promise<{
        job: PipelineBuildSummary;
        deployment: PipelineDeploymentRecord;
    }>;
    cancel(context: PlatformOperationContext, jobId: string, expectedRevision: number): Promise<PipelineBuildSummary>;
    retry(context: PlatformOperationContext, jobId: string, expectedRevision: number): Promise<PipelineBuildSummary>;
    runOnce(tenant: {
        organizationId: string;
        spaceId: string;
    }, workerId?: string): Promise<PipelineBuildSummary | null>;
    drain(tenant: {
        organizationId: string;
        spaceId: string;
    }, workerId?: string, limit?: number): Promise<PipelineBuildSummary[]>;
}
export { PIPELINE_BUILD_PROVIDER };
export type { PipelineBuildSummary, PipelineBuildRequest };
export function createPipelineBuildService(options: PipelineBuildServiceOptions): PipelineBuildService {
    const store = new PipelineBuildStore(options.kernel, options.namespace), services = options.services, now = options.now ?? (() => new Date().toISOString());
    const leaseMs = options.leaseMs ?? 30000;
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 120000)
        throw pipelineError("Pipeline build lease is invalid.", 500);
    const supported = structuredClone(options.supportedTenants ?? []);
    function requireWorker(tenant: {
        organizationId: string;
        spaceId: string;
    }) {
        if (!tenant.organizationId || !tenant.spaceId || !supported.some(scope => scope.organizationId === tenant.organizationId && scope.spaceId === tenant.spaceId))
            throw pipelineError("No Pipeline build worker is configured for this tenant.", 503);
    }
    async function scoped(context: PlatformOperationContext, jobId: string, write = false): Promise<{
        view: PipelineBuildView;
        canWrite: boolean;
        context: PlatformOperationContext;
    }> {
        const view = await store.get(context, jobId);
        if (!view || view.job.actor !== context.actor || view.job.projectId !== context.access.projectId || view.job.resourceId !== context.access.resourceId
            || context.access.resourceType !== "data-pipeline")
            throw pipelineError();
        const caller = await requirePipelineBuildCaller(view.job,context,options.credentialAuthority,write);
        const authority = await resolvePipelineProjectAuthority(services, caller, write);
        await requirePipelineBuildCaller(view.job,context,options.credentialAuthority,write);
        return {
            view, canWrite: authority.canWrite, context: caller
        };
    }
    function nativeJobId(context:PlatformOperationContext,idempotencyKey:string):string {
        if(!/^[A-Za-z0-9_-]{16,160}$/.test(idempotencyKey))throw pipelineError("Pipeline build key is invalid.",400);
        return `pipeline-build-${pipelineHash({namespace:options.namespace,organizationId:context.organizationId,spaceId:context.spaceId,actor:context.actor,projectId:context.access.projectId,resourceId:context.access.resourceId,idempotencyKey})}`;
    }
    function requireRevision(view: PipelineBuildView, revision: number) {
        if (!Number.isSafeInteger(revision) || revision < 1 || view.revision !== revision)
            throw pipelineError("Pipeline build revision conflict.", 409);
    }
    const service: PipelineBuildService = {
        async recoverTaskAdmission(context,request) {
            if(context.access.principal?.source!=="verified_session"||platformModelAccessHasAdditionalAuthority(context.access)
                ||context.operation?.apiName!=="platform.pipeline.build.execute.v1"||!["http","mcp"].includes(context.surface??""))
                throw pipelineError("Pipeline recovery requires its original primary execute credential.",403);
            const jobId=nativeJobId(context,request.idempotencyKey),{idempotencyKey:_key,...pin}=request;
            await resolvePipelineProjectAuthority(services,context);
            const existing=await store.get(context,jobId);
            if(!existing)return null;
            const current=await scoped(context,jobId),job=current.view.job;
            const {generation:_generation,...operation}=context.operation;
            if(job.attempt!==1||pipelineHash(job.operation)!==pipelineHash(operation)||pipelineHash(job.submissionOperation)!==pipelineHash(operation)
                ||pipelineHash(job.pin)!==pipelineHash(pin)||!job.admission)
                throw pipelineError("Pipeline recovery immutable request, attempt or contract changed.",409);
            const registry=services.tools?.()?.operations;
            if(!registry)throw pipelineError("Pipeline recovery registry is unavailable.",503);
            registry.assertTaskContract(operation,current.context.access,context.surface!);
            // Signed native proof validates the historical requestDigest. Re-hashing a new caller's
            // directory principal would both reject valid replay and risk raising the old ceiling.
            await resolvePipelineExecutionAuthority(services,current.context,job.pin);
            const fresh=await scoped(context,jobId);
            if(fresh.view.revision!==current.view.revision||pipelineHash(fresh.view.job)!==pipelineHash(job))
                throw pipelineError("Pipeline changed during admission recovery.",409);
            await resolvePipelineExecutionAuthority(services,fresh.context,job.pin);
            registry.assertTaskContract(operation,fresh.context.access,context.surface!);
            const build=pipelineBuildSummary(job,current.view.revision,fresh.canWrite);
            const reference:PlatformOperationJobRef={provider:build.provider,jobId:build.jobId,status:build.status,attempt:build.attempt,createdAt:build.createdAt,updatedAt:build.updatedAt,
                ...(build.cancellationRequestedAt?{cancellationRequestedAt:build.cancellationRequestedAt}:{}),
                ...(build.cancellationCompletedAt?{cancellationCompletedAt:build.cancellationCompletedAt}:{})};
            return {admission:{phase:"admitted",job:reference,build},authorityContext:fresh.context,authorityExpiresAt:new Date(job.admission.expiresAt).toISOString()};
        },
        async taskBinding(context,reference,request) {
            if(context.operation?.apiName!=="platform.pipeline.build.execute.v1"||reference.provider!==PIPELINE_BUILD_PROVIDER)throw pipelineError("Pipeline Task requires its exact execute operation.",403);
            const {view,canWrite}=await scoped(context,reference.jobId),job=view.job;
            const {generation:_generation,...operation}=context.operation;
            if(reference.attempt!==job.attempt||reference.createdAt!==job.createdAt||pipelineHash(operation)!==pipelineHash(job.submissionOperation)||!job.admission)throw pipelineError("Pipeline Task attempt or original execution contract changed.",409);
            const pin="idempotencyKey" in request?(({idempotencyKey:_key,...pin})=>pin)(request):request.pin;
            if(pipelineHash(pin)!==pipelineHash(job.pin))throw pipelineError("Pipeline Task source request changed.",409);
            if("idempotencyKey" in request) {
                const expected=nativeJobId(context,request.idempotencyKey);
                if(expected!==reference.jobId)throw pipelineError("Pipeline Task admission belongs to another request.",409);
            }else if(request.requestDigest!==job.requestDigest)throw pipelineError("Pipeline Task request binding changed.",409);
            await scoped(context,reference.jobId);
            return {build:pipelineBuildSummary(job,view.revision,canWrite),authorityExpiresAt:new Date(job.admission.expiresAt).toISOString(),request:{pin:structuredClone(job.pin),requestDigest:job.requestDigest}};
        },
        async submit(context, request) {
            requireWorker(context);
            if (!/^[A-Za-z0-9_-]{16,160}$/.test(request.idempotencyKey) || !/^[a-f0-9]{64}$/.test(request.workspaceSha256) || !/^[a-f0-9]{64}$/.test(request.sourceAuthoritySha256))
                throw pipelineError("Pipeline build key or pin is invalid.", 400);
            if (!context.operation || !["http","mcp"].includes(context.surface ?? "") || !["platform.pipeline.build.submit.v1","platform.pipeline.build.execute.v1"].includes(context.operation.apiName)) throw pipelineError("Pipeline admission requires its registered submit contract.",403);
            const { idempotencyKey, ...pin } = structuredClone(request);
            const stableOperation = context.operation ? (({ generation: _generation, ...identity }) => identity)(context.operation) : undefined;
            const requestDigest = pipelineHash({
                pin, principal: context.access.principal, operation: stableOperation
            });
            const jobId = nativeJobId(context,idempotencyKey);
            const existing = await store.get(context, jobId);
            if (existing) {
                const current = await scoped(context, jobId, true);
                if (current.view.job.requestDigest !== requestDigest)
                    throw pipelineError("Pipeline request key already belongs to different immutable inputs or authority.", 409);
                return pipelineBuildSummary(current.view.job, current.view.revision, current.canWrite);
            }
            const current = await resolvePipelineExecutionAuthority(services, context, pin, {
                write: true, requireHead: true
            });
            if (context.access.principal?.source !== "verified_session" || !hasPipelineExecutionFence(current.pipeline))
                throw pipelineError("Native Pipeline pinned execution is unavailable.", 503);
            let job: PipelineBuildCheckpoint = {
                schemaVersion: 2, jobId, actor: context.actor, organizationId: context.organizationId, spaceId: context.spaceId,
                projectId: current.filters.projectId, resourceId: current.filters.resourceId, pin: current.pin, requestDigest,
                ...(stableOperation ? {
                    operation: stableOperation, submissionOperation: stableOperation, surface: context.surface === "http" ? "http" : "mcp"
                } : {}), status: "queued", attempt: 1, phase: "queued", createdAt: now(), updatedAt: now()
            };
            job = await capturePipelineBuildCredential(job,context,options.credentialAuthority);
            await authorizePipelineBuild(services,job,options.credentialAuthority,true,true);
            assertPipelineBuildOperation(services, job, current.authority.access);
            try {
                const saved = await store.save(job, null);
                await scoped(context,saved.job.jobId,true);
                return pipelineBuildSummary(saved.job, saved.revision);
            }
            catch (error) {
                const raced = await store.get(context, jobId);
                if (!raced || raced.job.requestDigest !== requestDigest)
                    throw error;
                const fresh = await scoped(context, jobId, true);
                return pipelineBuildSummary(fresh.view.job, fresh.view.revision);
            }
        },
        async get(context, jobId) { const current = await scoped(context, jobId); return pipelineBuildSummary(current.view.job, current.view.revision, current.canWrite); },
        async list(context) {
            await resolvePipelineProjectAuthority(services, context);
            const views = await store.list(context, {
                actor: context.actor, projectId: context.access.projectId, resourceId: context.access.resourceId
            });
            const summaries: PipelineBuildSummary[] = [];
            for (const view of views) {
                try {summaries.push(await service.get(context,view.job.jobId));}
                catch (error) {if ((error as {status?:number}).status!==403) throw error;}
            }
            return summaries;
        },
        async result(context, jobId) {
            const current = await scoped(context, jobId), job = current.view.job;
            if (job.status !== "completed" || job.result?.status !== "succeeded" || job.result.executionId !== pipelineBuildExecutionId(job))
                throw pipelineError("Pipeline build has no completed native result.", 409);
            const authority = await resolvePipelineExecutionAuthority(services, current.context, job.pin);
            await authorizePipelineBuild(services,job,options.credentialAuthority);
            const outputProofs=new Map<string,string>();
            for (const artifact of job.result.artifacts ?? [])
                if (artifact.datasetResourceId) {
                    const output = (await services.projects()!.getResource!(job.projectId, artifact.datasetResourceId, authority.authority.projectAccess)).resource;
                    if (!output || output.status !== "active" || output.resourceType !== "dataset")
                        throw pipelineError();
                    outputProofs.set(artifact.datasetResourceId,pipelineHash(output));
                }
            // Resource reads can await storage after their original ACL evaluation. Re-read current
            // output evidence inside the native result fence, before the final source/credential checks.
            for (const [resourceId,proof] of outputProofs) {
                const output=(await services.projects()!.getResource!(job.projectId,resourceId,authority.authority.projectAccess)).resource;
                if(!output||output.status!=="active"||output.resourceType!=="dataset"||pipelineHash(output)!==proof)
                    throw pipelineError("Pipeline output Dataset changed during result delivery.",409);
            }
            const fresh = await scoped(context,jobId);
            if (fresh.view.revision !== current.view.revision || pipelineHash(fresh.view.job.result)!==pipelineHash(job.result)) throw pipelineError("Pipeline result changed during read.",409);
            await authorizePipelineBuild(services,job,options.credentialAuthority);
            return {
                job: pipelineBuildSummary(job, current.view.revision, current.canWrite), deployment: structuredClone(job.result)
            };
        },
        async cancel(context, jobId, expectedRevision) {
            const { view } = await scoped(context, jobId, true);
            requireRevision(view, expectedRevision);
            if (!["queued", "running"].includes(view.job.status))
                throw pipelineError("Pipeline build cannot be stopped in its current state.", 409);
            const queued = view.job.status === "queued", changedAt = now(), next: PipelineBuildCheckpoint = {
                ...view.job, status: queued ? "canceled" : "cancel_requested", cancellationRequestedAt: changedAt, updatedAt: changedAt,
                ...(queued ? {
                    cancellationCompletedAt: changedAt, finishedAt: changedAt, phase: "finished"
                } : {})
            };
            const fresh = await scoped(context, jobId, true);
            requireRevision(fresh.view, expectedRevision);
            const saved = await store.save(next, expectedRevision);
            await scoped(context,jobId,true);
            return pipelineBuildSummary(saved.job, saved.revision);
        },
        async retry(context, jobId, expectedRevision) {
            requireWorker(context);
            const { view,context:boundedContext } = await scoped(context, jobId, true);
            requireRevision(view, expectedRevision);
            if (!canRetryPipelineBuild(view.job))
                throw pipelineError("Pipeline build has no verified retry path in its current state.", 409);
            if (!context.operation || context.operation.apiName!=="platform.pipeline.build.retry.v1") throw pipelineError("Pipeline retry requires its registered contract.",403);
            const authority = await resolvePipelineExecutionAuthority(services, boundedContext, view.job.pin, {
                write: true, requireHead: true
            });
            assertPipelineBuildOperation(services, view.job, authority.authority.access);
            if (view.job.datasetResume && !await verifyPipelineDatasetResume(authority, services.projects(), view.job.datasetResume))
                throw pipelineError("Pipeline Dataset resume evidence changed.", 409);
            const {generation:_generation,...operation}=context.operation;
            let next: PipelineBuildCheckpoint = {
                ...view.job, status: "queued", phase: "queued", attempt: view.job.attempt + 1, updatedAt: now(),operation,surface:context.surface==="http"?"http":"mcp"
            };
            next=await capturePipelineBuildCredential(next,boundedContext,options.credentialAuthority);
            await authorizePipelineBuild(services,next,options.credentialAuthority,true,true);
            delete next.finishedAt;
            delete next.errorCode;
            delete next.retryable;
            delete next.result;
            delete next.lease;
            const fresh = await scoped(context, jobId, true);
            requireRevision(fresh.view, expectedRevision);
            const saved = await store.save(next, expectedRevision);
            await scoped(context,jobId,true);
            return pipelineBuildSummary(saved.job, saved.revision);
        },
        async runOnce(tenant, workerId = "pipeline-build-worker") { requireWorker(tenant); return runPipelineBuildOnce(store, services, tenant, options.credentialAuthority, workerId, now, leaseMs); },
        async drain(tenant, workerId, limit = 20) {
            if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
                throw pipelineError("Pipeline worker drain limit is invalid.", 400);
            const results: PipelineBuildSummary[] = [];
            for (let index = 0; index < limit; index++) {
                const result = await service.runOnce(tenant, workerId);
                if (!result)
                    break;
                results.push(result);
            }
            return results;
        }
    };
    return service;
}
