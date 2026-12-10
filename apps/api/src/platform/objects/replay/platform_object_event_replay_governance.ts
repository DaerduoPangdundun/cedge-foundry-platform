import { randomUUID } from "node:crypto";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type {
  PlatformObjectEventReplayApprovalIntegrity,
  PlatformObjectEventReplayApprovalReadResponse,
  PlatformObjectEventReplayMaterializationReconciliation,
  PlatformObjectSetEventReplayPreflightResponse
} from "#shared/objects";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import {
  PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND,
  type PlatformMaterializationJobRecord
} from "../../../core/persistence/platform_materialization_persistence.js";
import { platformDatasetKernelHistoricalWriteContract } from "#shared/platform-dataset-kernel";
import { digest } from "./platform_object_event_replay_adapters.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../index/platform_object_index_security_plan.js";

const APPROVAL_KIND = "object_event_replay_plan";
const APPROVAL_MODULE = "persistence";
const OBJECTS_AREA = "objects";

export class PlatformObjectEventReplayGovernanceError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "PlatformObjectEventReplayGovernanceError";
  }
}

export function createPlatformObjectEventReplayGovernanceService(options: {
  persistence: PlatformPersistenceService;
  namespace?: string;
}) {
  const namespace = persistenceNamespace(options.namespace);
  return {
    requestApproval: (preflight: PlatformObjectSetEventReplayPreflightResponse, actor: string, tenant: PlatformTenantScope = {}) =>
      requestApproval(options.persistence, namespace, preflight, actor, tenant),
    decideApproval: (
      approvalId: string,
      decision: "approved" | "rejected",
      actor: string,
      expectedUpdatedAt?: string,
      tenant: PlatformTenantScope = {},
      expectedProjectId?: string
    ) => decideApproval(options.persistence, namespace, approvalId, decision, actor, expectedUpdatedAt, tenant, expectedProjectId),
    getApproval: (approvalId: string, tenant: PlatformTenantScope = {}, expectedProjectId?: string) =>
      getApproval(options.persistence, namespace, approvalId, tenant, expectedProjectId),
    enqueueApproved: (
      preflight: PlatformObjectSetEventReplayPreflightResponse,
      approvalId: string,
      actor: string,
      tenant: PlatformTenantScope = {}
    ) => enqueueApproved(options.persistence, namespace, preflight, approvalId, actor, tenant),
    reconcile: (
      jobId: string,
      tenant: PlatformTenantScope = {},
      expectedProjectId?: string
    ) => reconcile(options.persistence, namespace, jobId, tenant, expectedProjectId)
  };
}

async function reconcile(
  persistence: PlatformPersistenceService,
  namespace: string,
  jobId: string,
  tenant: PlatformTenantScope,
  expectedProjectId: string | undefined
): Promise<PlatformObjectEventReplayMaterializationReconciliation> {
  const job = await persistence.materializations?.getMaterializationJob(namespace, jobId, tenant);
  if (!job) throw new PlatformObjectEventReplayGovernanceError("Event replay materialization was not found", 404);
  const target = job.target;
  if (
    job.kind !== PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND || target.kind !== "object_set" ||
    !target.projectId || !target.objectSetId || !target.approvalId || !target.planDigest ||
    !target.rollbackAnchorDigest || !target.historicalTransactionId || !target.historicalLedgerContract
  ) throw new PlatformObjectEventReplayGovernanceError("Materialization is not a governed historical event replay");
  if (expectedProjectId && target.projectId !== expectedProjectId) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay materialization belongs to a different project", 403);
  }
  const approval = await approvalRecord(persistence, namespace, target.approvalId, tenant);
  assertReplayApproval(approval, target.projectId);
  const projectMatches = approval.payload?.projectId === target.projectId && approval.payload?.objectSetId === target.objectSetId;
  const ledgerContractMatches = approval.payload?.historicalLedgerContractDigest === digest(target.historicalLedgerContract);
  const rollbackAnchorMatches = approval.payload?.rollbackAnchorDigest === target.rollbackAnchorDigest &&
    approval.payload?.expectedObjectIndexSnapshotId === target.expectedSnapshotId;
  const planMatches = projectMatches && ledgerContractMatches && rollbackAnchorMatches &&
    approval.payload?.planDigest === target.planDigest &&
    approval.payload?.membershipVersion === target.membershipVersion &&
    approval.payload?.replayRequestedAt === target.replayAt &&
    approval.payload?.longitudePropertyId === target.longitudePropertyId &&
    approval.payload?.latitudePropertyId === target.latitudePropertyId;
  const approvalIntact = approval.status === "approved" && Boolean(approval.reviewedBy) &&
    !sameActor(approval.requestedBy, approval.reviewedBy) && planMatches;
  const [latest, replayFrame, ledger] = await Promise.all([
    persistence.objectIndex?.getLatestSnapshot(namespace, tenant),
    job.output?.snapshotId && target.replayAt
      ? persistence.objectIndex?.readObjectFrame(namespace, [], target.replayAt, {
          ...tenant,
          security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
        })
      : undefined,
    persistence.listTransactions?.({
      namespace,
      ...tenant,
      area: target.historicalLedgerContract.persistence.area,
      stream: target.historicalLedgerContract.persistence.transactionStream,
      transactionId: target.historicalTransactionId,
      limit: 1
    })
  ]);
  const historicalSnapshotPresent = Boolean(job.output?.snapshotId && replayFrame?.snapshot?.snapshotId === job.output.snapshotId);
  const historicalLedgerPresent = Boolean(ledger?.some((entry) => entry.transactionId === target.historicalTransactionId));
  const currentActiveViewUnchanged = Boolean(latest && latest.snapshotId === target.expectedSnapshotId && latest.snapshotId !== job.output?.snapshotId);
  const evidenceComplete = historicalSnapshotPresent && historicalLedgerPresent && currentActiveViewUnchanged;
  const state: PlatformObjectEventReplayMaterializationReconciliation["reconciliation"]["state"] =
    !approvalIntact ? "inconsistent" :
      job.status === "queued" ? "awaiting_execution" :
        job.status === "running" ? "executing" :
          job.status === "failed" ? "failed" :
            job.status === "canceled" ? "canceled" :
              evidenceComplete ? "published" : "inconsistent";
  return {
    ok: true,
    kind: "object_event_replay_materialization_reconciliation",
    generatedAt: new Date().toISOString(),
    projectId: target.projectId,
    objectSetId: target.objectSetId,
    job: {
      jobId: job.jobId,
      status: job.status,
      updatedAt: job.updatedAt,
      ...(job.output?.snapshotId ? { outputSnapshotId: job.output.snapshotId } : {}),
      ...(job.output?.transactionId ? { historicalTransactionId: job.output.transactionId } : {})
    },
    approval: {
      approvalId: approval.approvalId,
      status: approval.status,
      requestedBy: approval.requestedBy ?? "",
      ...(approval.reviewedBy ? { reviewedBy: approval.reviewedBy } : {}),
      immutable: true
    },
    integrity: { approvalIntact, projectMatches, planMatches, rollbackAnchorMatches, ledgerContractMatches },
    publication: { historicalSnapshotPresent, historicalLedgerPresent, currentActiveViewUnchanged },
    reconciliation: { state, requiresOperatorAction: state === "failed" || state === "inconsistent" },
    diagnostics: [
      "Reconciliation is read-only and verifies the historical snapshot, ledger transaction, and unchanged current active view.",
      ...(!approvalIntact ? ["Approval or immutable replay target integrity no longer matches."] : []),
      ...(job.status === "succeeded" && !evidenceComplete ? ["Succeeded replay is missing one or more publication proofs."] : [])
    ]
  };
}

async function enqueueApproved(
  persistence: PlatformPersistenceService,
  namespace: string,
  preflight: PlatformObjectSetEventReplayPreflightResponse,
  approvalId: string,
  actorValue: string,
  tenant: PlatformTenantScope
): Promise<{ job: PlatformMaterializationJobRecord; created: boolean }> {
  const actor = requiredActor(actorValue);
  const { plan, staging } = approvablePlan(preflight);
  const base = preflight.publicationGate.historicalBase;
  if (!base || !preflight.publicationGate.completeHistoricalBaseValidated || preflight.publicationGate.blockers.length) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay publication requires a complete retained historical base");
  }
  if (!plan.target.expectedObjectIndexSnapshotId) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay publication requires a current Object Index CAS anchor");
  }
  const approval = await approvalRecord(persistence, namespace, approvalId, tenant);
  assertReplayApproval(approval, plan.projectId);
  if (approval.status !== "approved" || !approval.reviewedBy || sameActor(approval.requestedBy, approval.reviewedBy)) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay publication requires an independent approved review");
  }
  if (!sameActor(approval.requestedBy, actor)) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay enqueue actor must match the approval requester", 403);
  }
  if (JSON.stringify(approval.payload ?? {}) !== JSON.stringify(approvalPayload(preflight))) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay approval does not match the current immutable plan");
  }
  const historicalLedgerContract = replayHistoricalLedgerContract(preflight);
  const jobId = `object-index-history-${plan.planDigest}`.slice(0, 240);
  const existing = await persistence.materializations?.getMaterializationJob(namespace, jobId, tenant);
  if (existing) return { job: existing, created: false };
  const queuedAt = new Date().toISOString();
  const historicalTransactionId = `object-index-history:${plan.planDigest}`;
  const job: PlatformMaterializationJobRecord = {
    jobId,
    materializationId: `object-index-history:${plan.projectId}:${plan.objectSetId}`,
    kind: PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND,
    status: "queued",
    target: {
      kind: "object_set",
      projectId: plan.projectId,
      objectSetId: plan.objectSetId,
      objectTypeId: plan.objectTypeId,
      approvalId: approval.approvalId,
      planDigest: plan.planDigest,
      membershipVersion: plan.membershipVersion,
      baseSnapshotId: base.snapshotId,
      expectedSnapshotId: plan.target.expectedObjectIndexSnapshotId,
      rollbackAnchorDigest: base.rollbackAnchorDigest,
      replayAt: plan.requestedAt,
      historicalTransactionId,
      longitudePropertyId: plan.spatial.longitudePropertyId,
      latitudePropertyId: plan.spatial.latitudePropertyId,
      historicalLedgerContract,
      idempotencyKey: plan.planDigest
    },
    trigger: "api",
    requestedAt: approval.requestedAt ?? approval.createdAt,
    queuedAt,
    updatedAt: queuedAt,
    createdBy: actor,
    inputSnapshotId: base.snapshotId,
    progress: { phase: "queued", current: 0, total: staging.stagedObjects, message: "approved historical replay queued" },
    diagnostics: [
      `approvalId=${approval.approvalId}`,
      `planDigest=${plan.planDigest}`,
      `rollbackAnchorDigest=${base.rollbackAnchorDigest}`
    ]
  };
  await persistence.writeBatch([
    { kind: "materialization-job.upsert", namespace, ...tenant, job },
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: OBJECTS_AREA,
        eventType: "objects.event-replay-materialization.queued",
        recordId: job.jobId,
        payload: {
          jobId: job.jobId,
          approvalId: approval.approvalId,
          requestedBy: actor,
          reviewedBy: approval.reviewedBy,
          historicalTransactionId,
          ...approval.payload
        }
      }
    }
  ]);
  return { job, created: true };
}

async function requestApproval(
  persistence: PlatformPersistenceService,
  namespace: string,
  preflight: PlatformObjectSetEventReplayPreflightResponse,
  actorValue: string,
  tenant: PlatformTenantScope
): Promise<PlatformObjectEventReplayApprovalReadResponse> {
  const actor = requiredActor(actorValue);
  const { plan, staging, integrity } = approvablePlan(preflight);
  const now = new Date().toISOString();
  const approval: ControlPanelApprovalRecord = {
    approvalId: `approval_${randomUUID()}`,
    kind: "control_panel_approval",
    moduleId: APPROVAL_MODULE,
    title: `Historical event replay plan · ${plan.projectId}`,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    requestedAt: now,
    requestedBy: actor,
    summary: `Review immutable event replay staging evidence for Saved ObjectSet ${plan.objectSetId}.`,
    notes: [
      "Approval attests to the immutable plan and isolated staging evidence only.",
      "Publication still requires a complete retained historical base, independent approval, and worker-side immutable-plan revalidation."
    ],
    payload: approvalPayload(preflight)
  };
  await persistence.writeBatch([
    { kind: "control-panel-approval.upsert", namespace, ...tenant, approval },
    {
      kind: "event.append",
      event: {
        namespace,
        area: OBJECTS_AREA,
        eventType: "objects.event-replay-approval.requested",
        recordId: approval.approvalId,
        payload: {
          approvalId: approval.approvalId,
          requestedBy: actor,
          planDigest: plan.planDigest,
          stagedObjects: staging.stagedObjects,
          ...approval.payload
        }
      }
    }
  ]);
  return response(approval, integrity);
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
): Promise<PlatformObjectEventReplayApprovalReadResponse> {
  const actor = requiredActor(actorValue);
  const current = await approvalRecord(persistence, namespace, approvalId, tenant);
  assertReplayApproval(current, expectedProjectId);
  if (current.status !== "pending") throw new PlatformObjectEventReplayGovernanceError(`Event replay approval is ${current.status}`);
  if (expectedUpdatedAt && current.updatedAt !== expectedUpdatedAt) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay approval changed before review");
  }
  if (sameActor(current.requestedBy, actor)) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay requester cannot review their own request");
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
        eventType: `objects.event-replay-approval.${decision}`,
        recordId: approval.approvalId,
        payload: { approvalId, reviewedBy: actor, status: decision, ...approval.payload }
      }
    }
  ]);
  return response(approval, integrityFromPayload(approval.payload));
}

async function getApproval(
  persistence: PlatformPersistenceService,
  namespace: string,
  approvalId: string,
  tenant: PlatformTenantScope,
  expectedProjectId: string | undefined
): Promise<PlatformObjectEventReplayApprovalReadResponse> {
  const approval = await approvalRecord(persistence, namespace, approvalId, tenant);
  assertReplayApproval(approval, expectedProjectId);
  return response(approval, integrityFromPayload(approval.payload));
}

function approvablePlan(preflight: PlatformObjectSetEventReplayPreflightResponse) {
  const plan = preflight.replayPlan;
  const staging = preflight.staging;
  if (!plan || !staging || staging.planDigest !== plan.planDigest || staging.blockers.length) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay preflight has no validated immutable staging plan");
  }
  if (preflight.readOnly !== true || preflight.governance.executionExposed !== false || plan.executable !== false) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay plan escaped its read-only governance boundary");
  }
  if (plan.target.officialHistoryWriteAllowed !== false || staging.officialHistoryWritten !== false || staging.publishExposed !== false) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay staging evidence claims an unauthorized publication");
  }
  return { plan, staging, integrity: integrityFromPreflight(preflight) };
}

function approvalPayload(preflight: PlatformObjectSetEventReplayPreflightResponse): Record<string, unknown> {
  const plan = preflight.replayPlan!;
  const staging = preflight.staging!;
  return {
    approvalKind: APPROVAL_KIND,
    projectId: plan.projectId,
    objectSetId: plan.objectSetId,
    objectTypeId: plan.objectTypeId,
    planDigest: plan.planDigest,
    evidenceDigest: plan.source.evidenceDigest,
    stagingIdentityDigest: staging.identityDigest,
    stagedObjects: staging.stagedObjects,
    membershipVersion: plan.membershipVersion,
    replayRequestedAt: plan.requestedAt,
    longitudePropertyId: plan.spatial.longitudePropertyId,
    latitudePropertyId: plan.spatial.latitudePropertyId,
    expectedObjectIndexSnapshotId: plan.target.expectedObjectIndexSnapshotId,
    rollbackAnchorDigest: preflight.publicationGate.historicalBase?.rollbackAnchorDigest ?? null,
    adapterId: plan.adapter.adapterId,
    adapterVersion: plan.adapter.version,
    historicalLedgerContractDigest: digest(replayHistoricalLedgerContract(preflight)),
    publicationAllowed: false
  };
}

function replayHistoricalLedgerContract(preflight: PlatformObjectSetEventReplayPreflightResponse) {
  const plan = preflight.replayPlan;
  if (!plan) throw new PlatformObjectEventReplayGovernanceError("Event replay plan is required before resolving its ledger contract");
  const contract = platformDatasetKernelHistoricalWriteContract("object_index", {
    projectId: plan.projectId,
    resourceId: plan.objectSetId,
    objectTypeId: plan.objectTypeId
  });
  if (!contract) {
    throw new PlatformObjectEventReplayGovernanceError("Dataset Kernel registry has no historical Object Index write contract", 501);
  }
  return contract;
}

function integrityFromPreflight(preflight: PlatformObjectSetEventReplayPreflightResponse): PlatformObjectEventReplayApprovalIntegrity {
  const plan = preflight.replayPlan!;
  return {
    planDigest: plan.planDigest,
    evidenceDigest: plan.source.evidenceDigest,
    stagingIdentityDigest: preflight.staging!.identityDigest,
    membershipVersion: plan.membershipVersion,
    requestedAt: plan.requestedAt,
    expectedObjectIndexSnapshotId: plan.target.expectedObjectIndexSnapshotId,
    rollbackAnchorDigest: preflight.publicationGate.historicalBase?.rollbackAnchorDigest ?? null,
    longitudePropertyId: plan.spatial.longitudePropertyId,
    latitudePropertyId: plan.spatial.latitudePropertyId
  };
}

function integrityFromPayload(payload: Record<string, unknown> | undefined): PlatformObjectEventReplayApprovalIntegrity {
  if (!payload) throw new PlatformObjectEventReplayGovernanceError("Event replay approval payload is missing");
  const stringValue = (key: string) => {
    const value = payload[key];
    if (typeof value !== "string" || !value) throw new PlatformObjectEventReplayGovernanceError(`Event replay approval ${key} is invalid`);
    return value;
  };
  const expected = payload.expectedObjectIndexSnapshotId;
  if (expected !== null && typeof expected !== "string") {
    throw new PlatformObjectEventReplayGovernanceError("Event replay approval expectedObjectIndexSnapshotId is invalid");
  }
  const rollbackAnchor = payload.rollbackAnchorDigest;
  if (rollbackAnchor !== null && typeof rollbackAnchor !== "string") {
    throw new PlatformObjectEventReplayGovernanceError("Event replay approval rollbackAnchorDigest is invalid");
  }
  return {
    planDigest: stringValue("planDigest"),
    evidenceDigest: stringValue("evidenceDigest"),
    stagingIdentityDigest: stringValue("stagingIdentityDigest"),
    membershipVersion: stringValue("membershipVersion"),
    requestedAt: stringValue("replayRequestedAt"),
    expectedObjectIndexSnapshotId: expected as string | null,
    rollbackAnchorDigest: rollbackAnchor as string | null,
    longitudePropertyId: stringValue("longitudePropertyId"),
    latitudePropertyId: stringValue("latitudePropertyId")
  };
}

function response(approval: ControlPanelApprovalRecord, integrity: PlatformObjectEventReplayApprovalIntegrity): PlatformObjectEventReplayApprovalReadResponse {
  return {
    ok: true,
    kind: "object_event_replay_approval",
    generatedAt: new Date().toISOString(),
    projectId: String(approval.payload?.projectId ?? ""),
    objectSetId: String(approval.payload?.objectSetId ?? ""),
    approval: {
      approvalId: approval.approvalId,
      status: approval.status,
      requestedBy: approval.requestedBy ?? "",
      ...(approval.reviewedBy ? { reviewedBy: approval.reviewedBy } : {}),
      requestedAt: approval.requestedAt ?? approval.createdAt,
      ...(approval.reviewedAt ? { reviewedAt: approval.reviewedAt } : {}),
      immutable: true
    },
    integrity,
    publication: {
      executionExposed: false,
      officialHistoryWriteAllowed: false,
      requiredNextGate: integrity.rollbackAnchorDigest
        ? "historical_append_cas_and_dataset_kernel_ledger"
        : "complete_historical_base_snapshot"
    }
  };
}

async function approvalRecord(persistence: PlatformPersistenceService, namespace: string, approvalId: string, tenant: PlatformTenantScope) {
  const approval = await persistence.experience?.getControlPanelApproval(namespace, approvalId, tenant);
  if (!approval) throw new PlatformObjectEventReplayGovernanceError("Event replay approval was not found", 404);
  return approval;
}

function assertReplayApproval(approval: ControlPanelApprovalRecord, expectedProjectId: string | undefined): void {
  if (approval.moduleId !== APPROVAL_MODULE || approval.payload?.approvalKind !== APPROVAL_KIND) {
    throw new PlatformObjectEventReplayGovernanceError("Approval is not bound to an event replay plan");
  }
  if (approval.payload.publicationAllowed !== false) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay approval publication boundary is not immutable");
  }
  if (expectedProjectId && approval.payload.projectId !== expectedProjectId) {
    throw new PlatformObjectEventReplayGovernanceError("Event replay approval belongs to a different project", 403);
  }
}

function requiredActor(value: string): string {
  const actor = value.trim();
  if (!actor) throw new PlatformObjectEventReplayGovernanceError("Event replay actor is required", 400);
  return actor;
}

function sameActor(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.trim().toLowerCase() === right.trim().toLowerCase());
}
