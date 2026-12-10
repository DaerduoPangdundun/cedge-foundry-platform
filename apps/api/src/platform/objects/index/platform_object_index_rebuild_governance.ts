import { randomUUID } from "node:crypto";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type {
  PlatformObjectIndexRebuildMaterializationReconciliation,
  PlatformObjectSetIndexRebuildPreflightResponse
} from "#shared/objects";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformMaterializationJobRecord } from "../../../core/persistence/platform_materialization_persistence.js";
import {
  platformMaterializationJobCancelQueuedOperation,
  PlatformMaterializationJobStateConflictError
} from "../../../core/persistence/platform_materialization_persistence.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

const OBJECT_INDEX_REBUILD_APPROVAL_KIND = "object_index_rebuild_projection_plan";
const OBJECT_INDEX_REBUILD_APPROVAL_MODULE = "persistence";
const OBJECTS_AREA = "objects";

export class PlatformObjectIndexRebuildGovernanceError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "PlatformObjectIndexRebuildGovernanceError";
  }
}

export interface PlatformObjectIndexRebuildGovernanceService {
  requestApproval(
    preflight: PlatformObjectSetIndexRebuildPreflightResponse,
    actor: string,
    tenant?: PlatformTenantScope
  ): Promise<ControlPanelApprovalRecord>;
  decideApproval(
    approvalId: string,
    decision: "approved" | "rejected",
    actor: string,
    expectedUpdatedAt?: string,
    tenant?: PlatformTenantScope,
    expectedProjectId?: string
  ): Promise<ControlPanelApprovalRecord>;
  getApproval(
    approvalId: string,
    tenant?: PlatformTenantScope,
    expectedProjectId?: string
  ): Promise<ControlPanelApprovalRecord>;
  enqueueApproved(
    preflight: PlatformObjectSetIndexRebuildPreflightResponse,
    approvalId: string,
    actor: string,
    tenant?: PlatformTenantScope
  ): Promise<{ job: PlatformMaterializationJobRecord; created: boolean }>;
  cancelQueued(
    jobId: string,
    reason: string,
    actor: string,
    tenant?: PlatformTenantScope,
    expectedProjectId?: string
  ): Promise<{ job: PlatformMaterializationJobRecord; changed: boolean }>;
  reconcile(
    jobId: string,
    tenant?: PlatformTenantScope,
    expectedProjectId?: string
  ): Promise<PlatformObjectIndexRebuildMaterializationReconciliation>;
}

export function createPlatformObjectIndexRebuildGovernanceService(options: {
  persistence: PlatformPersistenceService;
  namespace?: string;
}): PlatformObjectIndexRebuildGovernanceService {
  const namespace = persistenceNamespace(options.namespace);
  return {
    requestApproval: (preflight, actor, tenant = {}) => requestApproval(options.persistence, namespace, preflight, actor, tenant),
    decideApproval: (approvalId, decision, actor, expectedUpdatedAt, tenant = {}, expectedProjectId) =>
      decideApproval(options.persistence, namespace, approvalId, decision, actor, expectedUpdatedAt, tenant, expectedProjectId),
    getApproval: (approvalId, tenant = {}, expectedProjectId) =>
      getApproval(options.persistence, namespace, approvalId, tenant, expectedProjectId),
    enqueueApproved: (preflight, approvalId, actor, tenant = {}) =>
      enqueueApproved(options.persistence, namespace, preflight, approvalId, actor, tenant),
    cancelQueued: (jobId, reason, actor, tenant = {}, expectedProjectId) =>
      cancelQueued(options.persistence, namespace, jobId, reason, actor, tenant, expectedProjectId),
    reconcile: (jobId, tenant = {}, expectedProjectId) =>
      reconcile(options.persistence, namespace, jobId, tenant, expectedProjectId)
  };
}

async function getApproval(
  persistence: PlatformPersistenceService,
  namespace: string,
  approvalId: string,
  tenant: PlatformTenantScope,
  expectedProjectId: string | undefined
): Promise<ControlPanelApprovalRecord> {
  const approval = await approvalRecord(persistence, namespace, approvalId, tenant);
  assertObjectIndexApproval(approval);
  if (expectedProjectId && approval.payload?.projectId !== expectedProjectId) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild approval belongs to a different project", 403);
  }
  return approval;
}

async function requestApproval(
  persistence: PlatformPersistenceService,
  namespace: string,
  preflight: PlatformObjectSetIndexRebuildPreflightResponse,
  actorValue: string,
  tenant: PlatformTenantScope
): Promise<ControlPanelApprovalRecord> {
  const actor = requiredActor(actorValue);
  const plan = approvedCandidate(preflight);
  const now = new Date().toISOString();
  const approval: ControlPanelApprovalRecord = {
    approvalId: `approval_${randomUUID()}`,
    kind: "control_panel_approval",
    moduleId: OBJECT_INDEX_REBUILD_APPROVAL_MODULE,
    title: `Object Index project rebuild · ${plan.projectId}`,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    requestedAt: now,
    requestedBy: actor,
    summary: `Review project-isolated Object Index rebuild for Saved ObjectSet ${preflight.objectSetId}.`,
    notes: ["Execution remains disabled until an independent reviewer approves this immutable plan."],
    payload: approvalPayload(preflight)
  };
  await persistence.writeBatch([
    { kind: "control-panel-approval.upsert", namespace, ...tenant, approval },
    {
      kind: "event.append",
      event: {
        namespace,
        area: OBJECTS_AREA,
        eventType: "objects.index-rebuild-approval.requested",
        recordId: approval.approvalId,
        payload: { approvalId: approval.approvalId, requestedBy: actor, ...approval.payload }
      }
    }
  ]);
  return approval;
}

async function decideApproval(
  persistence: PlatformPersistenceService,
  namespace: string,
  approvalId: string,
  decision: "approved" | "rejected",
  actorValue: string,
  expectedUpdatedAt: string | undefined,
  tenant: PlatformTenantScope,
  expectedProjectId: string | undefined
): Promise<ControlPanelApprovalRecord> {
  const actor = requiredActor(actorValue);
  const current = await approvalRecord(persistence, namespace, approvalId, tenant);
  assertObjectIndexApproval(current);
  if (expectedProjectId && current.payload?.projectId !== expectedProjectId) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild approval belongs to a different project", 403);
  }
  if (current.status !== "pending") throw new PlatformObjectIndexRebuildGovernanceError(`Object Index rebuild approval is ${current.status}`);
  if (expectedUpdatedAt && current.updatedAt !== expectedUpdatedAt) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild approval changed before review");
  }
  if (sameActor(current.requestedBy, actor)) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild requester cannot review their own request");
  }
  const now = new Date().toISOString();
  const approval: ControlPanelApprovalRecord = {
    ...current,
    status: decision,
    updatedAt: now,
    reviewedAt: now,
    reviewedBy: actor
  };
  await persistence.writeBatch([
    {
      kind: "control-panel-approval.upsert",
      namespace,
      ...tenant,
      approval,
      expected: { status: "pending", updatedAt: current.updatedAt }
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: OBJECTS_AREA,
        eventType: decision === "approved"
          ? "objects.index-rebuild-approval.approved"
          : "objects.index-rebuild-approval.rejected",
        recordId: approval.approvalId,
        payload: { approvalId: approval.approvalId, reviewedBy: actor, status: decision, ...approval.payload }
      }
    }
  ]);
  return approval;
}

async function enqueueApproved(
  persistence: PlatformPersistenceService,
  namespace: string,
  preflight: PlatformObjectSetIndexRebuildPreflightResponse,
  approvalId: string,
  actorValue: string,
  tenant: PlatformTenantScope
): Promise<{ job: PlatformMaterializationJobRecord; created: boolean }> {
  const actor = requiredActor(actorValue);
  const plan = approvedCandidate(preflight);
  const approval = await approvalRecord(persistence, namespace, approvalId, tenant);
  assertObjectIndexApproval(approval);
  if (approval.status !== "approved" || !approval.reviewedBy) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild requires an independently approved approval");
  }
  if (sameActor(approval.requestedBy, approval.reviewedBy)) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild approval reviewer must differ from requester");
  }
  if (!sameActor(approval.requestedBy, actor)) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild enqueue actor must match the approval requester", 403);
  }
  if (!sameProjectionPlan(approval.payload, approvalPayload(preflight))) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild approval does not match the current preflight plan");
  }
  const jobId = `object-index-rebuild-${plan.idempotencyKey}`.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 240);
  const existing = await persistence.materializations?.getMaterializationJob(namespace, jobId, tenant);
  if (existing) return { job: existing, created: false };
  const now = new Date().toISOString();
  const job: PlatformMaterializationJobRecord = {
    jobId,
    materializationId: `object-index:project:${plan.projectId}`,
    kind: "object_index_rebuild",
    status: "queued",
    target: {
      kind: "projection",
      projectionId: "object-index",
      projectId: plan.projectId,
      expectedSnapshotId: plan.expectedSnapshotId,
      idempotencyKey: plan.idempotencyKey,
      approvalId: approval.approvalId,
      stream: "objects"
    },
    trigger: "api",
    requestedAt: approval.requestedAt,
    queuedAt: now,
    updatedAt: now,
    createdBy: actor,
    inputSnapshotId: plan.expectedSnapshotId ?? undefined,
    progress: { phase: "queued", message: "approved project-isolated Object Index rebuild" },
    diagnostics: [
      `approvalId=${approval.approvalId}`,
      `membershipVersion=${plan.membershipVersion}`,
      `objectSetId=${preflight.objectSetId}`
    ]
  };
  await persistence.writeBatch([
    { kind: "materialization-job.upsert", namespace, ...tenant, job },
    {
      kind: "event.append",
      event: {
        namespace,
        area: OBJECTS_AREA,
        eventType: "objects.index-rebuild-materialization.queued",
        recordId: job.jobId,
        payload: {
          jobId: job.jobId,
          approvalId: approval.approvalId,
          requestedBy: actor,
          reviewedBy: approval.reviewedBy,
          ...approval.payload
        }
      }
    }
  ]);
  return { job, created: true };
}

async function cancelQueued(
  persistence: PlatformPersistenceService,
  namespace: string,
  jobId: string,
  reasonValue: string,
  actorValue: string,
  tenant: PlatformTenantScope,
  expectedProjectId: string | undefined
): Promise<{ job: PlatformMaterializationJobRecord; changed: boolean }> {
  const actor = requiredActor(actorValue);
  const reason = requiredCancellationReason(reasonValue);
  const current = await materializationJob(persistence, namespace, jobId, tenant);
  assertObjectIndexMaterialization(current, expectedProjectId);
  if (current.status === "canceled") return { job: current, changed: false };
  if (current.status !== "queued") {
    throw new PlatformObjectIndexRebuildGovernanceError(
      `Object Index rebuild materialization is ${current.status}; only queued jobs can be canceled`
    );
  }
  const now = new Date().toISOString();
  const canceled: PlatformMaterializationJobRecord = {
    ...current,
    status: "canceled",
    updatedAt: now,
    finishedAt: now,
    progress: { phase: "canceled", message: reason },
    diagnostics: [
      ...(current.diagnostics ?? []),
      `canceledBy=${actor}`,
      `cancelReason=${reason}`
    ]
  };
  try {
    await persistence.writeBatch([
      platformMaterializationJobCancelQueuedOperation(namespace, canceled, tenant),
      {
        kind: "event.append",
        event: {
          namespace,
          area: OBJECTS_AREA,
          eventType: "objects.index-rebuild-materialization.canceled",
          recordId: current.jobId,
          payload: {
            jobId: current.jobId,
            approvalId: current.target.approvalId,
            projectId: current.target.projectId,
            canceledBy: actor,
            reason
          }
        }
      }
    ]);
  } catch (error) {
    if (error instanceof PlatformMaterializationJobStateConflictError) {
      throw new PlatformObjectIndexRebuildGovernanceError(
        "Object Index rebuild materialization was claimed before cancellation"
      );
    }
    throw error;
  }
  return { job: canceled, changed: true };
}

async function reconcile(
  persistence: PlatformPersistenceService,
  namespace: string,
  jobId: string,
  tenant: PlatformTenantScope,
  expectedProjectId: string | undefined
): Promise<PlatformObjectIndexRebuildMaterializationReconciliation> {
  const job = await materializationJob(persistence, namespace, jobId, tenant);
  assertObjectIndexMaterialization(job, expectedProjectId);
  const approval = await approvalRecord(persistence, namespace, job.target.approvalId!, tenant);
  assertObjectIndexApproval(approval);
  const projectMatches = approval.payload?.projectId === job.target.projectId;
  const planMatches = projectMatches &&
    approval.payload?.expectedSnapshotId === (job.target.expectedSnapshotId ?? null) &&
    approval.payload?.idempotencyKey === job.target.idempotencyKey &&
    job.target.approvalId === approval.approvalId;
  const approvalIntact = approval.status === "approved" &&
    Boolean(approval.reviewedBy) &&
    !sameActor(approval.requestedBy, approval.reviewedBy ?? "") &&
    planMatches;
  const state = reconciliationState(job, approvalIntact);
  return {
    ok: true,
    kind: "object_index_rebuild_materialization_reconciliation",
    generatedAt: new Date().toISOString(),
    projectId: job.target.projectId!,
    job: {
      jobId: job.jobId,
      status: job.status,
      updatedAt: job.updatedAt,
      ...(job.output?.snapshotId ? { outputSnapshotId: job.output.snapshotId } : {})
    },
    approval: {
      approvalId: approval.approvalId,
      status: approval.status,
      requestedBy: approval.requestedBy ?? "",
      ...(approval.reviewedBy ? { reviewedBy: approval.reviewedBy } : {}),
      immutable: true
    },
    integrity: { approvalIntact, projectMatches, planMatches },
    reconciliation: {
      state,
      requiresOperatorAction: state === "failed" || state === "inconsistent"
    },
    diagnostics: [
      "Reconciliation is read-only and never mutates the approval or materialization job.",
      ...(state === "canceled" ? ["The approved decision remains immutable; only the queued execution was canceled."] : []),
      ...(!approvalIntact ? ["Approval or immutable plan integrity does not match the materialization target."] : []),
      ...(job.status === "succeeded" && !job.output?.snapshotId ? ["Succeeded Object Index rebuild has no published snapshot evidence."] : [])
    ]
  };
}

function approvedCandidate(preflight: PlatformObjectSetIndexRebuildPreflightResponse) {
  const plan = preflight.projectionPlan;
  if (preflight.readOnly !== true || preflight.governance.executionExposed !== false) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild preflight is not a governed read-only plan");
  }
  if (preflight.recommendation.state !== "ready_for_review" || preflight.recommendation.action !== "enqueue_object_index_rebuild") {
    throw new PlatformObjectIndexRebuildGovernanceError(`Object Index rebuild preflight is ${preflight.recommendation.state}`);
  }
  if (!plan || plan.targetKind !== "project_object_index" || !plan.projectId || plan.executable !== false || !plan.idempotencyKey) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild preflight has no project-isolated immutable plan");
  }
  return plan;
}

async function materializationJob(
  persistence: PlatformPersistenceService,
  namespace: string,
  jobId: string,
  tenant: PlatformTenantScope
): Promise<PlatformMaterializationJobRecord> {
  const job = await persistence.materializations?.getMaterializationJob(namespace, jobId, tenant);
  if (!job) throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild materialization was not found", 404);
  return job;
}

function assertObjectIndexMaterialization(
  job: PlatformMaterializationJobRecord,
  expectedProjectId: string | undefined
): void {
  if (
    job.kind !== "object_index_rebuild" ||
    job.target.kind !== "projection" ||
    job.target.projectionId !== "object-index" ||
    !job.target.projectId ||
    !job.target.approvalId ||
    !job.target.idempotencyKey
  ) {
    throw new PlatformObjectIndexRebuildGovernanceError("Materialization is not a governed Object Index project rebuild");
  }
  if (expectedProjectId && job.target.projectId !== expectedProjectId) {
    throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild materialization belongs to a different project", 403);
  }
}

function requiredCancellationReason(value: string): string {
  const reason = value.trim();
  if (!reason) throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild cancellation reason is required", 400);
  if (reason.length > 500) throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild cancellation reason exceeds 500 characters", 400);
  return reason;
}

function reconciliationState(
  job: PlatformMaterializationJobRecord,
  approvalIntact: boolean
): PlatformObjectIndexRebuildMaterializationReconciliation["reconciliation"]["state"] {
  if (!approvalIntact) return "inconsistent";
  if (job.status === "queued") return "awaiting_execution";
  if (job.status === "running") return "executing";
  if (job.status === "failed") return "failed";
  if (job.status === "canceled") return "canceled";
  return job.output?.snapshotId ? "published" : "inconsistent";
}

function approvalPayload(preflight: PlatformObjectSetIndexRebuildPreflightResponse): Record<string, unknown> {
  const plan = preflight.projectionPlan!;
  return {
    approvalKind: OBJECT_INDEX_REBUILD_APPROVAL_KIND,
    projectId: plan.projectId,
    objectSetId: preflight.objectSetId,
    objectTypeId: preflight.objectTypeId,
    membershipVersion: plan.membershipVersion,
    expectedSnapshotId: plan.expectedSnapshotId,
    idempotencyKey: plan.idempotencyKey,
    projectionTarget: plan.targetKind
  };
}

function sameProjectionPlan(left: Record<string, unknown> | undefined, right: Record<string, unknown>): boolean {
  return JSON.stringify(left ?? {}) === JSON.stringify(right);
}

async function approvalRecord(
  persistence: PlatformPersistenceService,
  namespace: string,
  approvalId: string,
  tenant: PlatformTenantScope
): Promise<ControlPanelApprovalRecord> {
  const approval = await persistence.experience?.getControlPanelApproval(namespace, approvalId, tenant);
  if (!approval) throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild approval was not found", 404);
  return approval;
}

function assertObjectIndexApproval(approval: ControlPanelApprovalRecord): void {
  if (approval.moduleId !== OBJECT_INDEX_REBUILD_APPROVAL_MODULE || approval.payload?.approvalKind !== OBJECT_INDEX_REBUILD_APPROVAL_KIND) {
    throw new PlatformObjectIndexRebuildGovernanceError("Approval is not bound to an Object Index rebuild plan");
  }
}

function requiredActor(value: string): string {
  const actor = value.trim();
  if (!actor) throw new PlatformObjectIndexRebuildGovernanceError("Object Index rebuild actor is required", 400);
  return actor;
}

function sameActor(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.trim().toLowerCase() === right.trim().toLowerCase());
}
