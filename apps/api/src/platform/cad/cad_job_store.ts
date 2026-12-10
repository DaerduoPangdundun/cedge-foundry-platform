import type {PlatformExecutionKernelPersistence, PlatformExecutionCursor} from "../executions/platform_execution_kernel.js";
import {CAD_JOB_KIND, CAD_JOB_STATUSES, cadCheckpoint, type CadJobCheckpoint} from "./cad_job_model.js";
import {CadError} from "./cad_source.js";
export type CadJobView = {job: CadJobCheckpoint; revision: number};
export class CadJobStore {
  constructor(readonly kernel: PlatformExecutionKernelPersistence, readonly namespace: string,private readonly afterSave?:(job:CadJobCheckpoint)=>void) {
    if (!kernel.compareAndSetExecution || !namespace.trim()) throw new CadError("cad_jobs_unavailable", "Native CAD jobs require durable compare-and-set persistence.", 503);
  }
  async get(tenant: {organizationId: string; spaceId: string}, jobId: string): Promise<CadJobView | null> {
    const row = await this.kernel.getExecution<CadJobCheckpoint>(this.namespace, `cad/job/${jobId}`, tenant);
    if (!row) return null;
    const job = cadCheckpoint(row.body);
    if (row.executionId !== `cad/job/${jobId}` || row.kindId !== CAD_JOB_KIND || job.jobId !== jobId || job.organizationId !== tenant.organizationId || job.spaceId !== tenant.spaceId
      || row.projectId !== job.projectId || row.resourceId !== job.resourceId || row.status !== job.status || row.currentAttempt !== job.attempt)
      throw new CadError("cad_job_invalid", "Native CAD job identity differs from its durable record.", 409);
    return {job, revision: row.revision};
  }
  async save(job: CadJobCheckpoint, expectedRevision: number | null, beforeCommit?: () => void): Promise<CadJobView> {
    cadCheckpoint(job);
    const tenant = {organizationId: job.organizationId, spaceId: job.spaceId};
    const kind = await this.kernel.getKind(this.namespace, CAD_JOB_KIND, tenant);
    if (!kind || !CAD_JOB_STATUSES.every(status => kind.allowedStatuses.includes(status)))
      await this.kernel.registerKind({...tenant, namespace: this.namespace, kindId: CAD_JOB_KIND, displayName: "CAD parser job", scope: "project", lifecycle: "job",
        allowedStatuses: CAD_JOB_STATUSES, terminalStatuses: ["completed","failed","interrupted","canceled"], defaultMaxAttempts: 5});
    beforeCommit?.();
    const row = await this.kernel.compareAndSetExecution!({...tenant, namespace: this.namespace, executionId: `cad/job/${job.jobId}`, kindId: CAD_JOB_KIND,
      projectId: job.projectId, resourceId: job.resourceId, status: job.status, attempt: job.attempt, maxAttempts: 5,
      queuedAt: job.createdAt, startedAt: job.startedAt ?? job.createdAt, ...(job.finishedAt ? {finishedAt: job.finishedAt} : {}), changedAt: job.updatedAt, changedBy: job.actor, body: job}, expectedRevision);
    if (!row) throw new CadError("cad_job_changed", "CAD job changed; refresh its revision.", 409);
    const saved=cadCheckpoint(row.body);
    try{this.afterSave?.(saved);}catch{/* The durable write already committed. */}
    return {job:saved, revision: row.revision};
  }
  async list(tenant: {organizationId: string; spaceId: string}, filter: {projectId?: string; resourceId?: string; status?: string} = {}, max = 100): Promise<CadJobView[]> {
    const result: CadJobView[] = []; let cursor: PlatformExecutionCursor | undefined;
    for (let page = 0; page < 100; page++) {
      const source = await this.kernel.listExecutions<CadJobCheckpoint>({...tenant, namespace: this.namespace, kindId: CAD_JOB_KIND,
        ...(filter.projectId ? {projectId: filter.projectId} : {}), ...(filter.resourceId ? {resourceId: filter.resourceId} : {}),
        ...(filter.status ? {status: filter.status} : {}), limit: Math.min(100, max - result.length), ...(cursor ? {cursor} : {})});
      for (const row of source.executions) {const current = await this.get(tenant, row.body.jobId); if (current) result.push(current);}
      if (!source.nextCursor || result.length >= max) return result; cursor = source.nextCursor;
    }
    throw new CadError("cad_jobs_capacity", "CAD job directory exceeds its bounded scan budget.", 413);
  }
}
