import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectSetIndexRebuildPreflightResponse } from "#shared/objects";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformObjectIndexRebuildGovernanceService } from "./platform_object_index_rebuild_governance.js";

describe("Object Index rebuild governance", () => {
  it("binds an independent approval to one immutable plan and enqueues idempotently", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectIndexRebuildGovernanceService({ persistence, namespace: "governance-test" });
    const preflight = readyPreflight();
    const pending = await service.requestApproval(preflight, "requester");
    assert.equal(pending.status, "pending");
    assert.equal(pending.payload?.idempotencyKey, "plan-digest-one");

    await assert.rejects(
      service.decideApproval(pending.approvalId, "approved", "REQUESTER", pending.updatedAt),
      /cannot review their own request/
    );
    const approved = await service.decideApproval(pending.approvalId, "approved", "reviewer", pending.updatedAt);
    assert.equal(approved.status, "approved");
    assert.equal(approved.reviewedBy, "reviewer");

    await assert.rejects(
      service.enqueueApproved({
        ...preflight,
        projectionPlan: { ...preflight.projectionPlan!, membershipVersion: "membership-changed" }
      }, approved.approvalId, "requester"),
      /does not match the current preflight plan/
    );
    const first = await service.enqueueApproved(preflight, approved.approvalId, "requester");
    const retry = await service.enqueueApproved(preflight, approved.approvalId, "requester");
    assert.equal(first.created, true);
    assert.equal(retry.created, false);
    assert.equal(retry.job.jobId, first.job.jobId);
    assert.deepEqual(first.job.target, {
      kind: "projection",
      projectionId: "object-index",
      projectId: "project-one",
      expectedSnapshotId: "snapshot-base",
      idempotencyKey: "plan-digest-one",
      approvalId: approved.approvalId,
      stream: "objects"
    });
  });

  it("does not create approvals for blocked or tenant-wide preflights", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectIndexRebuildGovernanceService({ persistence, namespace: "governance-test" });
    await assert.rejects(
      service.requestApproval({
        ...readyPreflight(),
        recommendation: { state: "blocked", action: "restore_authoritative_source", reason: "source missing" }
      }, "requester"),
      /preflight is blocked/
    );
    await assert.rejects(
      service.requestApproval({
        ...readyPreflight(),
        projectionPlan: { ...readyPreflight().projectionPlan!, targetKind: "tenant_object_index", projectId: undefined }
      }, "requester"),
      /no project-isolated immutable plan/
    );
    const approvals = await persistence.experience?.listControlPanelApprovalPage("governance-test");
    assert.ok(approvals);
    assert.equal(approvals.approvals.length, 0);
  });

  it("prevents a rejected approval and a different actor from enqueueing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectIndexRebuildGovernanceService({ persistence, namespace: "governance-test" });
    const preflight = readyPreflight();
    const rejectedPending = await service.requestApproval(preflight, "requester");
    const rejected = await service.decideApproval(rejectedPending.approvalId, "rejected", "reviewer", rejectedPending.updatedAt);
    await assert.rejects(service.enqueueApproved(preflight, rejected.approvalId, "requester"), /requires an independently approved approval/);

    const pending = await service.requestApproval(preflight, "requester");
    const approved = await service.decideApproval(pending.approvalId, "approved", "reviewer", pending.updatedAt);
    await assert.rejects(service.enqueueApproved(preflight, approved.approvalId, "different-user"), /must match the approval requester/);
  });

  it("atomically cancels only queued jobs and preserves the approved decision", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectIndexRebuildGovernanceService({ persistence, namespace: "governance-cancel" });
    const preflight = readyPreflight();
    const pending = await service.requestApproval(preflight, "requester");
    const approved = await service.decideApproval(pending.approvalId, "approved", "reviewer", pending.updatedAt);
    const enqueued = await service.enqueueApproved(preflight, approved.approvalId, "requester");

    const canceled = await service.cancelQueued(enqueued.job.jobId, "Source was superseded.", "operator", {}, "project-one");
    assert.equal(canceled.changed, true);
    assert.equal(canceled.job.status, "canceled");
    assert.equal(canceled.job.progress?.phase, "canceled");
    const retry = await service.cancelQueued(enqueued.job.jobId, "Repeated request.", "operator", {}, "project-one");
    assert.equal(retry.changed, false);

    const reconciliation = await service.reconcile(enqueued.job.jobId, {}, "project-one");
    assert.equal(reconciliation.approval.status, "approved");
    assert.equal(reconciliation.approval.immutable, true);
    assert.deepEqual(reconciliation.integrity, { approvalIntact: true, projectMatches: true, planMatches: true });
    assert.deepEqual(reconciliation.reconciliation, { state: "canceled", requiresOperatorAction: false });
    const storedApproval = await persistence.experience?.getControlPanelApproval("governance-cancel", approved.approvalId);
    assert.equal(storedApproval?.updatedAt, approved.updatedAt);
    assert.equal(storedApproval?.status, "approved");
  });

  it("loses cancellation safely when a worker has already claimed the job", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectIndexRebuildGovernanceService({ persistence, namespace: "governance-race" });
    const preflight = readyPreflight();
    const pending = await service.requestApproval(preflight, "requester");
    const approved = await service.decideApproval(pending.approvalId, "approved", "reviewer", pending.updatedAt);
    const enqueued = await service.enqueueApproved(preflight, approved.approvalId, "requester");
    const claimed = await persistence.materializations?.claimNextMaterializationJob?.("governance-race", {
      workerId: "worker-one",
      kinds: ["object_index_rebuild"],
      projectId: "project-one",
      now: "2026-07-21T02:00:00.000Z"
    });
    assert.equal(claimed?.status, "running");

    await assert.rejects(
      service.cancelQueued(enqueued.job.jobId, "Too late.", "operator", {}, "project-one"),
      /only queued jobs can be canceled/
    );
    const reconciliation = await service.reconcile(enqueued.job.jobId, {}, "project-one");
    assert.equal(reconciliation.reconciliation.state, "executing");
  });

  it("flags succeeded jobs without snapshot evidence as inconsistent", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectIndexRebuildGovernanceService({ persistence, namespace: "governance-reconcile" });
    const preflight = readyPreflight();
    const pending = await service.requestApproval(preflight, "requester");
    const approved = await service.decideApproval(pending.approvalId, "approved", "reviewer", pending.updatedAt);
    const enqueued = await service.enqueueApproved(preflight, approved.approvalId, "requester");
    await persistence.materializations?.upsertMaterializationJob("governance-reconcile", {
      ...enqueued.job,
      status: "succeeded",
      updatedAt: "2026-07-21T03:00:00.000Z",
      finishedAt: "2026-07-21T03:00:00.000Z"
    });

    const inconsistent = await service.reconcile(enqueued.job.jobId, {}, "project-one");
    assert.deepEqual(inconsistent.reconciliation, { state: "inconsistent", requiresOperatorAction: true });
    assert.match(inconsistent.diagnostics.join(" "), /no published snapshot evidence/);

    await persistence.materializations?.upsertMaterializationJob("governance-reconcile", {
      ...enqueued.job,
      status: "succeeded",
      updatedAt: "2026-07-21T03:01:00.000Z",
      finishedAt: "2026-07-21T03:01:00.000Z",
      output: { kind: "projection", snapshotId: "snapshot-published" }
    });
    const published = await service.reconcile(enqueued.job.jobId, {}, "project-one");
    assert.deepEqual(published.reconciliation, { state: "published", requiresOperatorAction: false });
    assert.equal(published.job.outputSnapshotId, "snapshot-published");
  });
});

function readyPreflight(): PlatformObjectSetIndexRebuildPreflightResponse {
  const coverage = {
    membershipMembers: 2,
    snapshotObjects: 0,
    spatiallyEligibleObjects: 0,
    absentObjects: 2,
    snapshotCoverageRatio: 0,
    spatialCoverageRatio: 0,
    state: "unavailable" as const
  };
  return {
    ok: true,
    kind: "object_set_index_rebuild_preflight",
    generatedAt: "2026-07-21T00:00:00.000Z",
    objectSetId: "saved-set-one",
    objectTypeId: "Vessel",
    readOnly: true,
    scope: { projectId: "project-one", projectionTarget: "project" },
    membership: { version: "membership-one", total: 2, scanned: 2, scanLimit: 5000, truncated: false },
    trigger: { requestedAt: "2026-07-20T00:00:00.000Z", coverage },
    current: { snapshot: { snapshotId: "snapshot-base", indexedAt: "2026-07-20T00:00:00.000Z" }, coverage },
    historicalRecovery: { requestedAtState: "unavailable", rebuildBoundary: "current_projection_only", currentIndexRebuildCanBackfillRequestedAt: false, requiredMechanism: "governed_event_replay", authoritativeEventSourceValidated: false, executable: false },
    authoritativeSource: { matchedObjects: 2, spatiallyEligibleObjects: 2, missingObjects: 0 },
    forecast: {
      coverageAfterRebuild: { ...coverage, snapshotObjects: 2, spatiallyEligibleObjects: 2, absentObjects: 0, snapshotCoverageRatio: 1, spatialCoverageRatio: 1, state: "available" },
      recoveredObjects: 2
    },
    recommendation: { state: "ready_for_review", action: "enqueue_object_index_rebuild", reason: "recoverable" },
    governance: {
      executionExposed: false,
      materializationKind: "object_index_rebuild",
      requiresDedicatedProjectProjection: false,
      requiredGates: ["materialization approval"]
    },
    projectionPlan: {
      targetKind: "project_object_index",
      projectId: "project-one",
      expectedSnapshotId: "snapshot-base",
      membershipVersion: "membership-one",
      idempotencyKey: "plan-digest-one",
      approvalRequired: true,
      executable: false
    },
    diagnostics: []
  };
}
