import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {NativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {restorePipelineBuildContext} from "./pipeline_build_credential_authority.js";
import { randomUUID } from "node:crypto";
import type { PipelineDeploymentRecord } from "#shared/pipeline";
import { pipelineError, pipelineHash, hasPipelineExecutionFence, resolvePipelineExecutionAuthority, type PipelineDomainServices } from "../core/pipeline_execution_authority.js";
import {
    PIPELINE_BUILD_DATASET_RESUME_REQUIRED, pipelineBuildExecutionId, pipelineBuildSummary,
    type PipelineBuildCheckpoint, type PipelineBuildDatasetResume, type PipelineBuildSummary
} from "./pipeline_build_model.js";
import { PipelineBuildStore, type PipelineBuildView } from "./pipeline_build_store.js";
import { verifyPipelineDatasetResume } from "./pipeline_build_dataset_resume.js";
import { PIPELINE_QUEUE_RETRY_MS, PipelineResourceQueueWait } from "./pipeline_resource_queue.js";
export function assertPipelineBuildOperation(services: PipelineDomainServices, job: PipelineBuildCheckpoint, access: PlatformObjectSetAccessRequest) {
    if (!job.operation || !job.submissionOperation) throw pipelineError("Pipeline original operation contract is unavailable.",403);
    const registry = services.tools?.()?.operations;
    if (!registry || !job.surface)
        throw pipelineError("Pipeline build operation authority is unavailable.", 503);
    for (const operation of [job.submissionOperation,job.operation]) registry.assertContract(operation, {...access,mode:"use"},job.surface);
}
export async function authorizePipelineBuild(services: PipelineDomainServices, job: PipelineBuildCheckpoint, credentials: NativeOperationCredentialAuthority | undefined, write = false, requireHead = false) {
    const value = await resolvePipelineExecutionAuthority(services, await restorePipelineBuildContext(job,credentials), job.pin, {
        write, requireHead
    });
    if(write && !hasPipelineExecutionFence(value.pipeline)) throw pipelineError("Native Pipeline pinned execution is unavailable.",503);
    assertPipelineBuildOperation(services, job, value.authority.access);
    await restorePipelineBuildContext(job,credentials);
    return value;
}
function compactDeployment(value: PipelineDeploymentRecord): PipelineDeploymentRecord {
    return {
        ...value, artifacts: value.artifacts?.slice(0, 100).map(artifact => ({
            ...artifact, rows: artifact.rows.slice(0, 20).map(row => row.slice(0, 200)), columns: artifact.columns.slice(0, 200),
            provenance: {
                ...artifact.provenance, diagnostics: []
            }
        }))
    };
}
async function recoverDeployment(
    services: PipelineDomainServices, job: PipelineBuildCheckpoint, credentials: NativeOperationCredentialAuthority | undefined
): Promise<PipelineDeploymentRecord | undefined> {
    try {
        const current = await authorizePipelineBuild(services, job, credentials);
        const receipt = current.branch.workspace.deployment;
        const metadata = current.authority.resource?.metadata;
        if (!receipt || receipt.status !== "succeeded" || receipt.executionId !== pipelineBuildExecutionId(job)
            || receipt.branchName !== job.pin.branchName || receipt.deployedBy !== job.actor || !receipt.deployedAt) return undefined;
        // Workspace saves can carry presentation deployment state. The project record
        // must also carry the marker written by the final deployment transaction.
        if (job.pin.branchName === "main") {
            if (!metadata?.pipelineDeployment || pipelineHash(metadata.pipelineDeployment) !== pipelineHash(receipt)) return undefined;
        } else if (metadata?.pipelineBranchDeploymentUpdatedAt !== receipt.deployedAt
            || metadata.pipelineBranchDeploymentUpdatedBy !== receipt.deployedBy
            || !(Date.parse(receipt.deployedAt) >= Date.parse(job.createdAt))) return undefined;
        return receipt;
    } catch { /* Recovery needs current read authority. */ }
    return undefined;
}
/** Owns durable leases only; the existing Pipeline deploy/materialization engine owns every business write. */
export async function runPipelineBuildOnce(store: PipelineBuildStore, services: PipelineDomainServices, tenant: {
    organizationId: string;
    spaceId: string;
}, credentials: NativeOperationCredentialAuthority | undefined, workerId: string, now: () => string, leaseMs: number): Promise<PipelineBuildSummary | null> {
    let selected: PipelineBuildView | undefined;
    for (const status of ["cancel_requested", "running", "queued"]) {
        selected = await store.findReady(tenant, status, now());
        if (selected)
            break;
    }
    if (!selected)
        return null;
    const prior = selected, job = prior.job;
    if (job.schemaVersion !== 2 || !job.admission || !job.binding) {
        // Native queue maintenance can quarantine an unproved legacy record, but never manufacture delegation.
        const quarantined: PipelineBuildCheckpoint = {...job,status:"interrupted",phase:"finished",updatedAt:now(),finishedAt:now(),retryable:false,errorCode:"original_credential_proof_unavailable"};
        delete quarantined.lease;
        try {const saved=await store.save(quarantined,prior.revision);return pipelineBuildSummary(saved.job,saved.revision);} catch {return null;}
    }
    if (job.status !== "queued") {
        // A previous worker may already have published. Reconcile a native receipt; never replay an uncertain attempt.
        const receipt = await recoverDeployment(services, job, credentials);
        const recovered: PipelineBuildCheckpoint = {
            ...job, status: receipt ? "completed" : "interrupted", phase: "finished", updatedAt: now(), finishedAt: now(), retryable: false,
            ...(receipt ? {
                result: compactDeployment(receipt)
            } : {
                errorCode: "expired_lease_unknown_effect"
            })
        };
        delete recovered.lease;
        try {
            const saved = await store.save(recovered, prior.revision);
            return pipelineBuildSummary(saved.job, saved.revision);
        }
        catch {
            return null;
        }
    }
    const token = randomUUID();
    const { queueRetryAt: _queueRetryAt, errorCode: _queuedError, ...ready } = job;
    let current: PipelineBuildView;
    try {
        current = await store.save({
            ...ready, status: "running", phase: "preparing", updatedAt: now(), lease: {
                token, workerId, until: new Date(Date.parse(now()) + leaseMs).toISOString()
            }
        }, prior.revision);
    }
    catch {
        return null;
    }
    let stopped = false, heartbeat: Promise<void> = Promise.resolve(), leaseLost = false;
    const renew = async () => {
        if (stopped)
            return;
        for (let race = 0; race < 2; race++) {
            const fresh = await store.get(tenant, job.jobId);
            if (!fresh || fresh.job.lease?.token !== token || !["running", "cancel_requested"].includes(fresh.job.status) || fresh.job.lease.until <= now()) {
                leaseLost = true;
                return;
            }
            try {
                await store.save({
                    ...fresh.job, updatedAt: now(), lease: {
                        ...fresh.job.lease, until: new Date(Date.parse(now()) + leaseMs).toISOString()
                    }
                }, fresh.revision);
                return;
            }
            catch (error) {
                if (race)
                    throw error;
            }
        }
    };
    const timer = setInterval(() => { heartbeat = heartbeat.then(renew).catch(() => { leaseLost = true; }); }, Math.max(250, Math.floor(leaseMs / 3)));
    timer.unref();
    async function owned() {
        await heartbeat;
        const fresh = await store.get(tenant, job.jobId);
        if (leaseLost || !fresh || fresh.job.lease?.token !== token || fresh.job.lease.until <= now() || !["running", "cancel_requested"].includes(fresh.job.status))
            throw pipelineError("Pipeline worker lease was lost.", 409);
        return fresh;
    }
    let deployment: PipelineDeploymentRecord | undefined, resume: PipelineBuildDatasetResume | undefined;
    let pipelineUpdatedAt: string | undefined;
    let waitingForQueue = false;
    try {
        const authority = await authorizePipelineBuild(services, job, credentials, true, true);
        pipelineUpdatedAt = authority.versionControl.resource.updatedAt;
        if (job.datasetResume && !await verifyPipelineDatasetResume(authority, services.projects(), job.datasetResume))
            throw pipelineError("Pipeline Dataset resume evidence changed before dispatch.", 409);
        current = await owned();
        if (current.job.status === "cancel_requested")
            throw pipelineError("Pipeline build was canceled before materialization.", 409);
        const response = await authority.pipeline.deployWorkspace({
            branchName: job.pin.branchName, expectedBranchHeadRevisionId: job.pin.headRevisionId,
            expectedResourceUpdatedAt: authority.versionControl.resource.updatedAt, deployedBy: job.actor
        }, authority.filters, undefined, {
            executionId: pipelineBuildExecutionId(job), expectedWorkspaceSha256: job.pin.workspaceSha256,
            waitInResourceQueue: true,
            beforeMaterialize: async () => {
                const currentAuthority = await authorizePipelineBuild(services, job, credentials, true, true);
                current = await owned();
                if (current.job.status === "cancel_requested")
                    throw pipelineError("Pipeline build was canceled before materialization.", 409);
                if (job.datasetResume && currentAuthority.versionControl.resource.updatedAt !== job.datasetResume.pipelineUpdatedAt)
                    throw pipelineError("Pipeline changed during Dataset resume.", 409);
                assertPipelineBuildOperation(services, job, currentAuthority.authority.access);
                if (current.job.phase === "preparing")
                    current = await store.save({
                        ...current.job, phase: "executing", updatedAt: now()
                    }, current.revision);
            }
        });
        if (response.deployment.executionId !== pipelineBuildExecutionId(job) || response.deployment.status !== "succeeded")
            throw pipelineError("Native Pipeline build returned an inconsistent receipt.", 503);
        const acknowledged = await owned();
        if (acknowledged.job.phase === "preparing") {
            deployment = await recoverDeployment(services, job, credentials);
        } else {
            await authorizePipelineBuild(services,job,credentials);
            deployment = response.deployment;
        }
    }
    catch (error) {
        try {
            current = await owned();
            waitingForQueue = error instanceof PipelineResourceQueueWait && current.job.phase === "preparing";
            if (current.job.phase === "executing") {
                deployment = await recoverDeployment(services, job, credentials);
                if (!deployment && pipelineUpdatedAt && current.job.status !== "cancel_requested") {
                    const authority = await authorizePipelineBuild(services, job, credentials, true, true);
                    resume = await verifyPipelineDatasetResume(authority, services.projects(), job.datasetResume ?? {
                        executionId: pipelineBuildExecutionId(job), pipelineUpdatedAt, committedOutputIds: []
                    });
                }
            }
        } catch { /* An unproved outcome remains interrupted. */ }
    }
    finally {
        stopped = true;
        clearInterval(timer);
        await heartbeat;
    }
    try {
        current = await owned();
        if (waitingForQueue && current.job.status === "running") {
            const at = now();
            const queued: PipelineBuildCheckpoint = {
                ...current.job, status: "queued", phase: "queued", updatedAt: at,
                queueRetryAt: new Date(Date.parse(at) + PIPELINE_QUEUE_RETRY_MS).toISOString(),
                errorCode: "pipeline_resource_queue_waiting"
            };
            delete queued.lease;
            const saved = await store.save(queued, current.revision);
            return pipelineBuildSummary(saved.job, saved.revision);
        }
        const noBusinessEffect = current.job.phase === "preparing" && !job.datasetResume;
        const stopRequested = current.job.status === "cancel_requested";
        const canceled = noBusinessEffect && stopRequested;
        const canResume = Boolean(resume) && !stopRequested;
        const status = deployment ? "completed" : canceled ? "canceled" : noBusinessEffect ? "failed" : "interrupted";
        const finishedAt = now();
        const finished: PipelineBuildCheckpoint = {
            ...current.job, status, phase: "finished", updatedAt: finishedAt, finishedAt, retryable: status === "failed" || canResume,
            ...(resume ? { datasetResume: resume } : {}),
            ...(deployment ? {
                result: compactDeployment(deployment)
            } : {
                errorCode: canceled ? "canceled_before_materialization" : noBusinessEffect ? "preflight_failed_no_business_effect"
                    : canResume ? PIPELINE_BUILD_DATASET_RESUME_REQUIRED : "native_build_unknown_or_partial_effect"
            }),
            ...(canceled ? {
                cancellationCompletedAt: finishedAt
            } : {})
        };
        delete finished.lease;
        const saved = await store.save(finished, current.revision);
        return pipelineBuildSummary(saved.job, saved.revision);
    }
    catch {
        const latest = await store.get(tenant, job.jobId);
        return latest ? pipelineBuildSummary(latest.job, latest.revision) : null;
    }
}
