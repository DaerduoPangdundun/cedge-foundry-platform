import type { PlatformExecutionKernelPersistence, PlatformExecutionCursor } from "../../platform/executions/platform_execution_kernel.js";
import { pipelineError } from "../core/pipeline_execution_authority.js";
import { PIPELINE_BUILD_KIND, PIPELINE_BUILD_STATUSES, type PipelineBuildCheckpoint } from "./pipeline_build_model.js";
export type PipelineBuildView = {
    revision: number;
    job: PipelineBuildCheckpoint;
};

function buildReady(job: PipelineBuildCheckpoint, status: string, now: string): boolean {
    return job.status === status && (!job.lease || job.lease.until <= now)
        && (status !== "queued" || !job.queueRetryAt || job.queueRetryAt <= now);
}

export class PipelineBuildStore {
    constructor(readonly kernel: PlatformExecutionKernelPersistence, readonly namespace: string) {
        if (!kernel.compareAndSetExecution)
            throw pipelineError("Pipeline builds require atomic native execution persistence.", 503);
    }
    async get(tenant: {
        organizationId: string;
        spaceId: string;
    }, jobId: string): Promise<PipelineBuildView | null> {
        const row = await this.kernel.getExecution<PipelineBuildCheckpoint>(this.namespace, `pipeline/build/${jobId}`, tenant);
        if (!row || row.kindId !== PIPELINE_BUILD_KIND)
            return null;
        const job = row.body;
        if (![1,2].includes(job.schemaVersion) || job.jobId !== jobId || row.organizationId !== job.organizationId || row.spaceId !== job.spaceId || row.projectId !== job.projectId
            || row.resourceId !== job.resourceId || row.status !== job.status || row.currentAttempt !== job.attempt)
            throw pipelineError("Pipeline build checkpoint is inconsistent.", 503);
        return {
            revision: row.revision, job
        };
    }
    async save(job: PipelineBuildCheckpoint, expectedRevision: number | null): Promise<PipelineBuildView> {
        const tenant = {
            organizationId: job.organizationId, spaceId: job.spaceId
        };
        const kind = await this.kernel.getKind(this.namespace, PIPELINE_BUILD_KIND, tenant);
        if (!kind || !PIPELINE_BUILD_STATUSES.every(status => kind.allowedStatuses.includes(status)))
            await this.kernel.registerKind({
                ...tenant, namespace: this.namespace, kindId: PIPELINE_BUILD_KIND,
                displayName: "Pipeline build", scope: "project", lifecycle: "job", allowedStatuses: PIPELINE_BUILD_STATUSES, terminalStatuses: ["completed", "failed", "interrupted", "canceled"], defaultMaxAttempts: 5
            });
        const row = await this.kernel.compareAndSetExecution!({
            ...tenant, namespace: this.namespace, executionId: `pipeline/build/${job.jobId}`, kindId: PIPELINE_BUILD_KIND,
            projectId: job.projectId, resourceId: job.resourceId, status: job.status, attempt: job.attempt, maxAttempts: 5, queuedAt: job.createdAt, startedAt: job.createdAt,
            ...(job.finishedAt ? {
                finishedAt: job.finishedAt
            } : {}), changedAt: job.updatedAt, changedBy: job.actor, body: job
        }, expectedRevision);
        if (!row)
            throw pipelineError("Pipeline build changed; refresh its revision.", 409);
        return {
            revision: row.revision, job: row.body
        };
    }
    async findReady(tenant: {
        organizationId: string;
        spaceId: string;
    }, status: string, now: string): Promise<PipelineBuildView | undefined> {
        let cursor: PlatformExecutionCursor | undefined;
        do {
            const page = await this.kernel.listExecutions<PipelineBuildCheckpoint>({
                ...tenant, namespace: this.namespace, kindId: PIPELINE_BUILD_KIND, status, limit: 100,
                ...(status === "queued" ? { order: "oldest" as const } : {}), ...(cursor ? {
                    cursor
                } : {})
            });
            for (const row of page.executions) {
                if (!buildReady(row.body, status, now)) continue;
                const current = await this.get(tenant, row.body.jobId);
                if (current && buildReady(current.job, status, now)) return current;
            }
            cursor = page.nextCursor;
        } while (cursor);
        return undefined;
    }
    async list(tenant: {
        organizationId: string;
        spaceId: string;
    }, scope: {
        projectId?: string;
        resourceId?: string;
        actor?: string;
        status?: string;
    } = {}) {
        const page = await this.kernel.listExecutions<PipelineBuildCheckpoint>({
            ...tenant, namespace: this.namespace, kindId: PIPELINE_BUILD_KIND, limit: 100,
            ...(scope.projectId ? {
                projectId: scope.projectId
            } : {}), ...(scope.resourceId ? {
                resourceId: scope.resourceId
            } : {}), ...(scope.status ? {
                status: scope.status
            } : {}),
            ...(scope.actor ? {
                bodyContains: {
                    actor: scope.actor
                }
            } : {})
        });
        const rows: PipelineBuildView[] = [];
        for (const row of page.executions) {
            const current = await this.get(tenant, row.body.jobId);
            if (current && (!scope.actor || current.job.actor === scope.actor) && (!scope.projectId || current.job.projectId === scope.projectId) && (!scope.resourceId || current.job.resourceId === scope.resourceId))
                rows.push(current);
        }
        return rows;
    }
}
