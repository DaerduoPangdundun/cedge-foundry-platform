import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectSetEventReplayPreflightResponse } from "#shared/objects";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformObjectEventReplayGovernanceService } from "./platform_object_event_replay_governance.js";

describe("Object event replay governance", () => {
  it("binds independent review to immutable plan and staging evidence while publication stays closed", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformObjectEventReplayGovernanceService({ persistence, namespace: "event-replay-governance-test" });
    const pending = await service.requestApproval(preflight(), "requester");

    assert.equal(pending.approval.status, "pending");
    assert.equal(pending.integrity.planDigest, "plan-digest");
    assert.deepEqual(pending.publication, {
      executionExposed: false,
      officialHistoryWriteAllowed: false,
      requiredNextGate: "complete_historical_base_snapshot"
    });
    await assert.rejects(
      service.decideApproval(pending.approval.approvalId, "approved", "REQUESTER"),
      /cannot review their own request/
    );
    const approved = await service.decideApproval(pending.approval.approvalId, "approved", "reviewer");
    assert.equal(approved.approval.status, "approved");
    assert.equal(approved.approval.reviewedBy, "reviewer");
    assert.equal(approved.integrity.stagingIdentityDigest, "identity-digest");
    const reread = await service.getApproval(approved.approval.approvalId, {}, "project-one");
    assert.deepEqual(reread.integrity, approved.integrity);
  });

  it("rejects a preflight without a validated isolated staging plan", async () => {
    const service = createPlatformObjectEventReplayGovernanceService({
      persistence: createMemoryPlatformPersistence(),
      namespace: "event-replay-governance-blocked"
    });
    await assert.rejects(
      service.requestApproval({ ...preflight(), replayPlan: undefined, staging: undefined }, "requester"),
      /no validated immutable staging plan/
    );
  });

  it("binds a validated rollback anchor and advances only to the append CAS gate", async () => {
    const service = createPlatformObjectEventReplayGovernanceService({
      persistence: createMemoryPlatformPersistence(),
      namespace: "event-replay-governance-base"
    });
    const input = preflight();
    input.publicationGate = {
      state: "ready_for_publish_implementation",
      completeHistoricalBaseValidated: true,
      historicalBase: {
        snapshotId: "snapshot-historical-base",
        indexedAt: "2026-07-20T11:00:00.000Z",
        membershipVersion: "membership-v1",
        membershipMembers: 1,
        snapshotObjects: 1,
        spatiallyEligibleObjects: 1,
        rollbackAnchorDigest: "rollback-digest"
      },
      officialHistoryWriteAllowed: false,
      blockers: []
    };
    const result = await service.requestApproval(input, "requester");
    assert.equal(result.integrity.rollbackAnchorDigest, "rollback-digest");
    assert.equal(result.publication.requiredNextGate, "historical_append_cas_and_dataset_kernel_ledger");
    assert.equal(result.publication.officialHistoryWriteAllowed, false);
    await service.decideApproval(result.approval.approvalId, "approved", "reviewer");
    const queued = await service.enqueueApproved(input, result.approval.approvalId, "requester");
    assert.equal(queued.created, true);
    assert.equal(queued.job.kind, "object_index_historical_replay");
    assert.equal(queued.job.target.membershipVersion, "membership-v1");
    assert.equal(queued.job.target.historicalLedgerContract?.dataset.projectId, "project-one");
    assert.equal(queued.job.target.historicalLedgerContract?.dataset.resourceId, "saved-set");
    assert.equal((await service.enqueueApproved(input, result.approval.approvalId, "requester")).created, false);
    const reconciliation = await service.reconcile(queued.job.jobId, {}, "project-one");
    assert.equal(reconciliation.reconciliation.state, "awaiting_execution");
    assert.equal(reconciliation.integrity.approvalIntact, true);
  });
});

function preflight(): PlatformObjectSetEventReplayPreflightResponse {
  return {
    ok: true,
    kind: "object_set_event_replay_preflight",
    generatedAt: "2026-07-21T00:00:00.000Z",
    objectSetId: "saved-set",
    objectTypeId: "Asset",
    requestedAt: "2026-07-20T12:00:00.000Z",
    spatial: { longitudePropertyId: "longitude", latitudePropertyId: "latitude" },
    readOnly: true,
    scope: { projectId: "project-one" },
    membership: { version: "membership-v1", total: 1 },
    historicalRecovery: {
      requestedAtState: "unavailable",
      rebuildBoundary: "current_projection_only",
      currentIndexRebuildCanBackfillRequestedAt: false,
      requiredMechanism: "governed_event_replay",
      authoritativeEventSourceValidated: false,
      executable: false
    },
    sources: [],
    qualification: {
      candidates: 1,
      declared: 1,
      validated: 1,
      authoritativeEventSourceValidated: true,
      requestedAtCovered: true,
      executable: false,
      blockers: []
    },
    replayPlan: {
      planVersion: 1,
      planDigest: "plan-digest",
      projectId: "project-one",
      objectSetId: "saved-set",
      objectTypeId: "Asset",
      membershipVersion: "membership-v1",
      requestedAt: "2026-07-20T12:00:00.000Z",
      spatial: { longitudePropertyId: "longitude", latitudePropertyId: "latitude" },
      source: {
        providerId: "provider-one",
        dataSourceId: "dataset:project-one:pipeline-one",
        resourceId: "pipeline-one",
        outputId: "events",
        deploymentArtifactId: "events",
        evidenceDigest: "evidence-digest"
      },
      adapter: {
        adapterId: "platform.full-object-state-replay",
        version: "1",
        payloadMode: "full_object_state",
        supportedModes: ["change_log"],
        deterministic: true,
        isolatedStagingRequired: true
      },
      target: {
        kind: "isolated_event_replay_staging",
        officialHistoryWriteAllowed: false,
        expectedObjectIndexSnapshotId: "snapshot-current"
      },
      approvalRequired: true,
      executable: false
    },
    staging: {
      kind: "event_replay_staging_projection",
      planDigest: "plan-digest",
      generatedAt: "2026-07-21T00:00:00.000Z",
      readOnly: true,
      publishExposed: false,
      officialHistoryWritten: false,
      inputEvents: 1,
      appliedEvents: 1,
      ignoredFutureEvents: 0,
      stagedObjects: 1,
      upserts: 1,
      deletes: 0,
      identityDigest: "identity-digest",
      blockers: []
    },
    publicationGate: {
      state: "blocked",
      completeHistoricalBaseValidated: false,
      officialHistoryWriteAllowed: false,
      blockers: ["complete_historical_base_snapshot_unavailable"]
    },
    governance: { executionExposed: false, requiredGates: [] },
    diagnostics: []
  };
}
