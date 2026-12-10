import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformDatasetKernelHistoricalWriteContract } from "#shared/platform-dataset-kernel";

export const PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND = "object_index_historical_replay" as const;

export type PlatformMaterializationJobKind =
  | "object_export"
  | "object_index_rebuild"
  | typeof PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND
  | "object_index_compaction"
  | "workflow_lineage_rebuild"
  | "workflow_lineage_compaction"
  | "global_search_rebuild"
  | "global_search_compaction"
  | "resource_summary_rebuild"
  | "resource_summary_compaction"
  | "project_resource_compaction"
  | "project_resource_blob_cleanup";

export type PlatformMaterializationJobStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled";

export type PlatformMaterializationJobTrigger =
  | "manual"
  | "scheduled"
  | "projection_lag"
  | "retention"
  | "api";

export type PlatformMaterializationTargetKind =
  | "object_type"
  | "object_set"
  | "projection"
  | "project_resource"
  | "global_search"
  | "resource_summary"
  | "workflow_lineage";

export interface PlatformMaterializationTarget {
  kind: PlatformMaterializationTargetKind;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  objectTypeId?: string;
  objectSetId?: string;
  projectionId?: string;
  stream?: string;
  runtimeId?: string;
  /** Immutable Object Index base approved during preflight. */
  expectedSnapshotId?: string | null;
  /** Stable key reused by every retry of the same approved projection plan. */
  idempotencyKey?: string;
  /** Governance approval authorizing a mutating materialization. */
  approvalId?: string;
  /** Immutable event replay plan approved for historical materialization. */
  planDigest?: string;
  membershipVersion?: string;
  /** Retained historical base snapshot used to construct the replay frame. */
  baseSnapshotId?: string;
  /** Digest binding the retained base, membership, requestedAt, and coverage. */
  rollbackAnchorDigest?: string;
  /** Exact replay clock; distinct from the job request timestamp. */
  replayAt?: string;
  /** Dataset Kernel historical transaction id; never an active-view id. */
  historicalTransactionId?: string;
  /** Exact spatial-property contract used to revalidate the immutable replay plan. */
  longitudePropertyId?: string;
  latitudePropertyId?: string;
  /** Fully resolved Dataset Kernel destination; workers are forbidden to supply defaults. */
  historicalLedgerContract?: PlatformDatasetKernelHistoricalWriteContract;
}

export type PlatformMaterializationOutputKind =
  | "dataset"
  | "blob"
  | "project_resource"
  | "projection"
  | "none";

export interface PlatformMaterializationOutput {
  kind: PlatformMaterializationOutputKind;
  datasetId?: string;
  blobRef?: string;
  projectId?: string;
  resourceId?: string;
  transactionId?: string;
  snapshotId?: string;
}

export interface PlatformMaterializationJobProgress {
  phase?: string;
  current?: number;
  total?: number;
  message?: string;
}

export interface PlatformMaterializationJobRecord {
  jobId: string;
  materializationId: string;
  kind: PlatformMaterializationJobKind;
  status: PlatformMaterializationJobStatus;
  target: PlatformMaterializationTarget;
  trigger: PlatformMaterializationJobTrigger;
  requestedAt: string;
  queuedAt: string;
  updatedAt: string;
  priority?: number;
  createdBy?: string;
  startedAt?: string;
  finishedAt?: string;
  workerId?: string;
  leaseToken?: string;
  leaseUntil?: string;
  inputSnapshotId?: string;
  inputCheckpointSeq?: number;
  output?: PlatformMaterializationOutput;
  progress?: PlatformMaterializationJobProgress;
  diagnostics?: string[];
}

export interface PlatformMaterializationJobUpsertOperation extends PlatformTenantScope {
  kind: "materialization-job.upsert";
  namespace: string;
  job: PlatformMaterializationJobRecord;
  /** Enqueue missing work or retry a failed/canceled job while preserving active and successful jobs. */
  enqueueIfNeeded?: true;
}

export interface PlatformMaterializationJobCompleteOperation extends PlatformTenantScope {
  kind: "materialization-job.complete";
  namespace: string;
  job: PlatformMaterializationJobRecord;
}

export interface PlatformMaterializationJobCancelQueuedOperation extends PlatformTenantScope {
  kind: "materialization-job.cancel-queued";
  namespace: string;
  job: PlatformMaterializationJobRecord;
}

export interface PlatformMaterializationJobCancelExpiredRunningOperation extends PlatformTenantScope {
  kind: "materialization-job.cancel-expired-running";
  namespace: string;
  job: PlatformMaterializationJobRecord;
  expectedWorkerId: string;
  expectedLeaseToken: string;
  canceledAt: string;
}

export class PlatformMaterializationJobLeaseLostError extends Error {
  constructor(namespace: string, jobId: string) {
    super(`materialization job lease lost for ${namespace}/${jobId}`);
    this.name = "PlatformMaterializationJobLeaseLostError";
  }
}

export class PlatformMaterializationJobStateConflictError extends Error {
  constructor(namespace: string, jobId: string, expectedStatus: PlatformMaterializationJobStatus) {
    super(`materialization job state conflict for ${namespace}/${jobId}; expected ${expectedStatus}`);
    this.name = "PlatformMaterializationJobStateConflictError";
  }
}

export function platformMaterializationJobCancelQueuedOperation(
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant: PlatformTenantScope = {}
): PlatformMaterializationJobCancelQueuedOperation {
  return { kind: "materialization-job.cancel-queued", namespace, job, ...tenant };
}

export function platformMaterializationJobCancelExpiredRunningOperation(
  namespace: string,
  job: PlatformMaterializationJobRecord,
  expectedWorkerId: string,
  expectedLeaseToken: string,
  canceledAt: string,
  tenant: PlatformTenantScope = {}
): PlatformMaterializationJobCancelExpiredRunningOperation {
  return {
    kind: "materialization-job.cancel-expired-running",
    namespace,
    job,
    expectedWorkerId,
    expectedLeaseToken,
    canceledAt,
    ...tenant
  };
}

export function platformMaterializationJobCompleteOperation(
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant: PlatformTenantScope = {}
): PlatformMaterializationJobCompleteOperation {
  return {
    kind: "materialization-job.complete",
    namespace,
    job,
    ...tenant
  };
}

export interface PlatformMaterializationJobListFilters extends PlatformTenantScope {
  status?: PlatformMaterializationJobStatus;
  kind?: PlatformMaterializationJobKind;
  targetKind?: PlatformMaterializationTargetKind;
  projectId?: string;
  materializationId?: string;
  limit?: number;
}

export interface PlatformMaterializationJobClaimOptions extends PlatformTenantScope {
  workerId: string;
  leaseMs?: number;
  kinds?: PlatformMaterializationJobKind[];
  projectId?: string;
  now?: string;
}

export interface PlatformMaterializationJobLeaseRenewOptions {
  jobId: string;
  workerId: string;
  leaseToken: string;
  leaseMs?: number;
  now?: string;
}

export interface PlatformMaterializationPersistence {
  getMaterializationJob(
    namespace: string,
    jobId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformMaterializationJobRecord | null>;
  listMaterializationJobs(
    namespace: string,
    filters?: PlatformMaterializationJobListFilters
  ): Promise<PlatformMaterializationJobRecord[]>;
  upsertMaterializationJob(
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  enqueueMaintenanceJob?(
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant?: PlatformTenantScope
  ): Promise<PlatformMaterializationJobRecord>;
  completeMaterializationJob(
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant?: PlatformTenantScope
  ): Promise<boolean>;
  claimNextMaterializationJob?(
    namespace: string,
    options: PlatformMaterializationJobClaimOptions
  ): Promise<PlatformMaterializationJobRecord | null>;
  renewMaterializationJobLease?(
    namespace: string,
    options: PlatformMaterializationJobLeaseRenewOptions,
    tenant?: PlatformTenantScope
  ): Promise<boolean>;
}
