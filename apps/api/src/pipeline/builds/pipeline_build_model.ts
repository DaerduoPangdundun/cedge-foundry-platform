import type {NativeOperationCredentialAdmission, NativeOperationCredentialBinding} from "../../platform/operations/platform_operation_native_credential.js";
import type { PlatformPrincipal } from "#shared/identity";
import type { PlatformOperationIdentity, PlatformOperationJobRef } from "#shared/platform-operations";
import type { PipelineDeploymentRecord } from "#shared/pipeline";
import type { PipelineExecutionPin } from "../core/pipeline_execution_authority.js";
export const PIPELINE_BUILD_PROVIDER = "platform.pipeline.build.v1";
export const PIPELINE_BUILD_KIND = "pipeline.build";
export const PIPELINE_BUILD_STATUSES = ["queued", "running", "cancel_requested", "completed", "failed", "interrupted", "canceled"];
export const PIPELINE_BUILD_DATASET_RESUME_REQUIRED = "native_build_dataset_outputs_require_resume";
export interface PipelineBuildDatasetResume {
    executionId: string;
    pipelineUpdatedAt: string;
    committedOutputIds: string[];
}
export interface PipelineBuildRequest extends PipelineExecutionPin {
    idempotencyKey: string;
}
export interface PipelineBuildSummary extends PlatformOperationJobRef {
    revision: number;
    pin: PipelineExecutionPin;
    canCancel: boolean;
    canRetry: boolean;
    phase: "queued" | "preparing" | "executing" | "finished";
    finishedAt?: string;
    errorCode?: string;
    executionId: string;
}
export interface PipelineBuildCheckpoint {
    schemaVersion: 1 | 2;
    jobId: string;
    actor: string;
    organizationId: string;
    spaceId: string;
    projectId: string;
    resourceId: string;
    /** Legacy v1 input, never used to reconstruct authority. */
    principal?: PlatformPrincipal;
    admission?: NativeOperationCredentialAdmission;
    binding?: NativeOperationCredentialBinding;
    submissionOperation?: Omit<PlatformOperationIdentity,"generation">;
    pin: PipelineExecutionPin;
    requestDigest: string;
    operation?: Omit<PlatformOperationIdentity, "generation">;
    surface?: "http" | "mcp";
    status: PipelineBuildSummary["status"];
    attempt: number;
    phase: PipelineBuildSummary["phase"];
    createdAt: string;
    updatedAt: string;
    finishedAt?: string;
    errorCode?: string;
    retryable?: boolean;
    datasetResume?: PipelineBuildDatasetResume;
    cancellationRequestedAt?: string;
    cancellationCompletedAt?: string;
    queueRetryAt?: string;
    lease?: {
        token: string;
        workerId: string;
        until: string;
    };
    result?: PipelineDeploymentRecord;
}
export function pipelineBuildExecutionId(job: PipelineBuildCheckpoint): string {
    return job.datasetResume?.executionId ?? `pipeline-build/${job.jobId}/attempt/${job.attempt}`;
}
export function canRetryPipelineBuild(job: PipelineBuildCheckpoint): boolean {
    return job.retryable === true && job.attempt < 5 && !job.cancellationRequestedAt
        && (job.status === "failed" || (job.status === "interrupted" && Boolean(job.datasetResume)));
}
export function pipelineBuildSummary(job: PipelineBuildCheckpoint, revision: number, canWrite = true): PipelineBuildSummary {
    return {
        provider: PIPELINE_BUILD_PROVIDER, jobId: job.jobId, status: job.status, attempt: job.attempt, revision, pin: job.pin, phase: job.phase,
        createdAt: job.createdAt, updatedAt: job.updatedAt, executionId: pipelineBuildExecutionId(job),
        canCancel: canWrite && ["queued", "running"].includes(job.status), canRetry: canWrite && canRetryPipelineBuild(job),
        ...(job.finishedAt ? {
            finishedAt: job.finishedAt
        } : {}), ...(job.errorCode ? {
            errorCode: job.errorCode
        } : {}),
        ...(job.cancellationRequestedAt ? {
            cancellationRequestedAt: job.cancellationRequestedAt
        } : {}), ...(job.cancellationCompletedAt ? {
            cancellationCompletedAt: job.cancellationCompletedAt
        } : {})
    };
}
