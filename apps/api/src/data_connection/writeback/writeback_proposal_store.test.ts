import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorWriteBackResponse,
  DataConnectionOperationRecord,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionWriteBackProposalStore } from "./writeback_proposal_store.js";

describe("Data Connection writeback proposal store", () => {
  it("persists proposal decisions, execution attempts, and field reconciliation state", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionWriteBackProposalStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await store.write(proposalRecord());

    const listed = await store.list(10, { projectId: "demo-manufacturing-ops" });
    const hidden = await store.list(10, { projectId: "other-project" });

    assert.deepEqual(listed.map((proposal) => proposal.proposalId), ["dcwb-store-1"]);
    assert.deepEqual(hidden, []);

    const approved = await store.decide(
      "dcwb-store-1",
      "approved",
      {
        actor: "approver",
        reason: "reviewed for storage regression",
        changeTicket: "CHG-99"
      },
      { projectId: "demo-manufacturing-ops" }
    );

    assert.equal(approved?.status, "approved");
    assert.equal(approved?.approvedBy, "approver");
    assert.equal(approved?.changeTicket, "CHG-99");

    const failed = await store.recordExecution("dcwb-store-1", {
      connector: blockedConnectorResponse(),
      operation: operationRecord(),
      executedAt: "2026-06-14T10:00:00.000Z",
      executedBy: "executor",
      executionReason: "stale revision smoke"
    });

    assert.equal(failed.status, "execution_failed");
    assert.equal(failed.executionAttempts?.length, 1);
    assert.equal(failed.retryAfterSeconds, 300);
    assert.equal(failed.nextRetryAt, "2026-06-14T10:05:00.000Z");
    assert.equal(failed.executionAttempts?.[0]?.writes?.[0]?.currentRevision, "8");
    assert.equal(failed.executionAttempts?.[0]?.writes?.[0]?.fieldConflicts?.[0]?.field, "Name");

    const reconciled = await store.reconcileRevision(
      "dcwb-store-1",
      {
        actor: "reconciler",
        reason: "accept current Codebeamer field",
        fieldResolutions: [{
          recordId: "1518",
          field: "Name",
          action: "accept_current"
        }]
      },
      { projectId: "demo-manufacturing-ops" }
    );

    assert.equal(reconciled?.status, "approved");
    assert.equal(reconciled?.nextRetryAt, undefined);
    assert.equal(reconciled?.retryAfterSeconds, undefined);
    assert.equal(reconciled?.records[0]?.expectedRevision, "8");
    assert.deepEqual(reconciled?.records[0]?.fields, {});
    assert.deepEqual(reconciled?.records[0]?.currentFields, { Name: "Current Codebeamer title" });
    assert.deepEqual(reconciled?.fieldReconciliations, [{
      recordId: "1518",
      field: "Name",
      action: "accept_current",
      proposedValue: "Proposed title",
      currentValue: "Current Codebeamer title",
      baselineValue: "Baseline title"
    }]);

    const persisted = await store.get("dcwb-store-1", { projectId: "demo-manufacturing-ops" });
    assert.deepEqual(persisted?.fieldReconciliations, reconciled?.fieldReconciliations);
    assert.deepEqual(persisted?.records[0]?.fields, {});

    assert.equal((await persistence.listEvents?.({
      namespace: "runtime-one",
      area: "data-connection"
    }))?.length, 4);
  });

  it("writes lifecycle changes without rebuilding whole-scope DatasetKernel active views", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    let pageReads = 0;
    audit.listWriteBackProposalsPage = async () => {
      pageReads += 1;
      throw new Error("lifecycle writes must not scan proposal history");
    };
    const store = createDataConnectionWriteBackProposalStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await store.write(proposalRecord());
    await store.decide("dcwb-store-1", "approved", { actor: "approver" });
    await store.recordExecution("dcwb-store-1", {
      connector: blockedConnectorResponse(),
      operation: operationRecord(),
      executedAt: "2026-06-14T10:00:00.000Z",
      executedBy: "executor"
    });

    assert.equal(pageReads, 0);
    assert.equal((await store.get("dcwb-store-1"))?.status, "execution_failed");
  });

  it("delegates queue summaries and runnable selection without proposal-history scans", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    let summaryCalls = 0;
    let candidateCalls = 0;
    audit.summarizeWriteBackProposals = async () => {
      summaryCalls += 1;
      return {
        total: 1,
        review: 0,
        approved: 1,
        runnable: 1,
        waitingRetry: 0,
        failed: 0,
        executed: 0,
        rejected: 0,
        fieldConflicts: 0,
        editedResolutions: 0,
        activity: []
      };
    };
    audit.listWriteBackProposalCandidates = async () => {
      candidateCalls += 1;
      return [{ ...proposalRecord(), status: "approved" }];
    };
    const store = createDataConnectionWriteBackProposalStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    const summary = await store.summarize("2026-07-22T00:00:00.000Z", { projectId: "demo-manufacturing-ops" });
    const candidates = await store.listCandidates(
      "runnable",
      "2026-07-22T00:00:00.000Z",
      5,
      { projectId: "demo-manufacturing-ops" }
    );

    assert.equal(summary.runnable, 1);
    assert.equal(candidates[0]?.status, "approved");
    assert.equal(summaryCalls, 1);
    assert.equal(candidateCalls, 1);
  });

  it("keeps authoritative writeback proposals and lifecycle events isolated by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionWriteBackProposalStore({
      storage: { namespace: "runtime-tenant" },
      persistence
    });

    await store.write({
      ...proposalRecord(),
      proposalId: "dcwb-store-shared",
      title: "Tenant A proposal",
      organizationId: "org-a",
      spaceId: "space-a"
    });
    await store.write({
      ...proposalRecord(),
      proposalId: "dcwb-store-shared",
      title: "Tenant B proposal",
      organizationId: "org-b",
      spaceId: "space-b"
    });

    assert.deepEqual(
      (await store.list(10, {
        projectId: "demo-manufacturing-ops",
        organizationId: "org-a",
        spaceId: "space-a"
      })).map((proposal) => proposal.title),
      ["Tenant A proposal"]
    );
    assert.deepEqual(
      (await store.list(10, {
        projectId: "demo-manufacturing-ops",
        organizationId: "org-b",
        spaceId: "space-b"
      })).map((proposal) => proposal.title),
      ["Tenant B proposal"]
    );

    await store.recordExecution("dcwb-store-shared", {
      connector: blockedConnectorResponse(),
      operation: operationRecord(),
      executedAt: "2026-06-14T10:00:00.000Z",
      executedBy: "executor-a"
    }, {
      organizationId: "org-a",
      spaceId: "space-a"
    });
    assert.equal((await store.get("dcwb-store-shared", {
      organizationId: "org-a",
      spaceId: "space-a"
    }))?.status, "execution_failed");
    assert.equal((await store.get("dcwb-store-shared", {
      organizationId: "org-b",
      spaceId: "space-b"
    }))?.status, "dry_run_ready");
    assert.equal((await persistence.listEvents?.({
      namespace: "runtime-tenant",
      area: "data-connection",
      organizationId: "org-a",
      spaceId: "space-a"
    }))?.length, 2);
    assert.equal((await persistence.listEvents?.({
      namespace: "runtime-tenant",
      area: "data-connection",
      organizationId: "org-b",
      spaceId: "space-b"
    }))?.length, 1);
    assert.deepEqual(await persistence.listEvents?.({
      namespace: "runtime-tenant",
      area: "data-connection"
    }), []);

  });

  it("keeps proposed fields when reconciling revision conflicts with keep_proposed", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionWriteBackProposalStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await store.write({
      ...proposalRecord(),
      proposalId: "dcwb-store-keep-proposed"
    });
    await store.recordExecution("dcwb-store-keep-proposed", {
      connector: blockedConnectorResponse(),
      operation: operationRecord(),
      executedAt: "2026-06-14T10:00:00.000Z",
      executedBy: "executor",
      executionReason: "stale revision smoke"
    });

    const reconciled = await store.reconcileRevision(
      "dcwb-store-keep-proposed",
      {
        actor: "reconciler",
        reason: "keep proposed Codebeamer field",
        fieldResolutions: [{
          recordId: "1518",
          field: "Name",
          action: "keep_proposed"
        }]
      },
      { projectId: "demo-manufacturing-ops" }
    );

    assert.equal(reconciled?.status, "approved");
    assert.equal(reconciled?.records[0]?.expectedRevision, "8");
    assert.deepEqual(reconciled?.records[0]?.fields, { Name: "Proposed title" });
    assert.deepEqual(reconciled?.records[0]?.currentFields, { Name: "Baseline title" });
    assert.deepEqual(reconciled?.fieldReconciliations, [{
      recordId: "1518",
      field: "Name",
      action: "keep_proposed",
      proposedValue: "Proposed title",
      currentValue: "Current Codebeamer title",
      baselineValue: "Baseline title"
    }]);

    const persisted = await store.get("dcwb-store-keep-proposed", { projectId: "demo-manufacturing-ops" });
    assert.deepEqual(persisted?.records[0]?.fields, { Name: "Proposed title" });
    assert.deepEqual(persisted?.fieldReconciliations, reconciled?.fieldReconciliations);
  });

  it("uses edited field values when reconciling revision conflicts with use_value", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionWriteBackProposalStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await store.write({
      ...proposalRecord(),
      proposalId: "dcwb-store-edited-field"
    });
    await store.recordExecution("dcwb-store-edited-field", {
      connector: blockedConnectorResponse(),
      operation: operationRecord(),
      executedAt: "2026-06-14T10:00:00.000Z",
      executedBy: "executor",
      executionReason: "stale revision smoke"
    });

    const reconciled = await store.reconcileRevision(
      "dcwb-store-edited-field",
      {
        actor: "reconciler",
        reason: "use edited Codebeamer field",
        fieldResolutions: [{
          recordId: "1518",
          field: "Name",
          action: "use_value",
          resolvedValue: "Merged title"
        }]
      },
      { projectId: "demo-manufacturing-ops" }
    );

    assert.equal(reconciled?.status, "approved");
    assert.equal(reconciled?.records[0]?.expectedRevision, "8");
    assert.deepEqual(reconciled?.records[0]?.fields, { Name: "Merged title" });
    assert.deepEqual(reconciled?.records[0]?.currentFields, { Name: "Baseline title" });
    assert.deepEqual(reconciled?.fieldReconciliations, [{
      recordId: "1518",
      field: "Name",
      action: "use_value",
      proposedValue: "Proposed title",
      currentValue: "Current Codebeamer title",
      baselineValue: "Baseline title",
      resolvedValue: "Merged title"
    }]);

    const persisted = await store.get("dcwb-store-edited-field", { projectId: "demo-manufacturing-ops" });
    assert.deepEqual(persisted?.records[0]?.fields, { Name: "Merged title" });
    assert.deepEqual(persisted?.fieldReconciliations, reconciled?.fieldReconciliations);
  });
});

function proposalRecord(): DataConnectionWriteBackProposalRecord {
  return {
    proposalId: "dcwb-store-1",
    status: "dry_run_ready",
    approvalRequired: true,
    executionMode: "dry_run",
    title: "Update tracker item",
    target: "tracker:4322",
    createdAt: "2026-06-14T09:00:00.000Z",
    dryRun: true,
    nextActions: ["Review dry-run result."],
    projectId: "demo-manufacturing-ops",
    resourceId: "codebeamer-tracker-4322",
    resourceType: "data-connection-source",
    sourceTypeId: "codebeamer-rest",
    objectRef: "tracker:4322",
    operationId: "operation-dry-run",
    action: "update",
    records: [{
      recordId: "1518",
      expectedRevision: "7",
      currentFields: { Name: "Baseline title" },
      fields: { Name: "Proposed title" }
    }],
    recordCount: 1,
    blockedCount: 0,
    completedCount: 1
  };
}

function blockedConnectorResponse(): DataConnectionConnectorWriteBackResponse {
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt: "2026-06-14T10:00:00.000Z",
    connectorId: "platform.codebeamer",
    sourceTypeId: "codebeamer-rest",
    operation: "writeBackRecords",
    diagnostics: [],
    action: "update",
    dryRun: false,
    writes: [{
      recordId: "1518",
      objectRef: "item:1518",
      expectedRevision: "7",
      currentRevision: "8",
      status: "blocked",
      dryRun: false,
      detail: "Revision conflict.",
      blockers: ["Expected revision 7 but Codebeamer returned revision 8."],
      fieldConflicts: [{
        field: "Name",
        proposedValue: "Proposed title",
        currentValue: "Current Codebeamer title",
        baselineValue: "Baseline title"
      }]
    }]
  };
}

function operationRecord(): DataConnectionOperationRecord {
  return {
    operationId: "operation-live-write",
    projectId: "demo-manufacturing-ops",
    resourceId: "codebeamer-tracker-4322",
    resourceType: "data-connection-source",
    operationType: "writeback_records",
    targetKind: "connector_object",
    targetId: "tracker:4322",
    targetName: "tracker:4322",
    status: "blocked",
    detail: "Revision conflict.",
    diagnostics: ["Expected revision 7 but Codebeamer returned revision 8."],
    icon: "error",
    createdAt: "2026-06-14T10:00:00.000Z",
    finishedAt: "2026-06-14T10:00:00.000Z",
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    }
  };
}
