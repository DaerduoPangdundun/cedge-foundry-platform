import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "#shared/platform-dataset-kernel";
import type { PlatformObjectRecord } from "#shared/objects";
import { createPlatformMaterializationWorkerService } from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import {
  loadCompleteReplayMembership,
  objectEventReplayMaterializationHandler
} from "./platform_object_event_replay_materialization.js";
import { objectIndexRebuildPreflightMemberLimit } from "./platform_object_index_limits.js";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectEventReplayHistoricalLedgerContract } from "./platform_object_event_replay_historical_ledger.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "./platform_object_index_security_plan.js";

describe("Object event replay historical materialization", () => {
  it("atomically appends a replay frame and historical Dataset Kernel ledger without changing active view", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.writeBatch([replace("snapshot-base", "2026-07-20T00:00:00.000Z", [record("asset-base"), record("kept", "project-b")])]);
    await persistence.writeBatch([replace("snapshot-current", "2026-07-20T02:00:00.000Z", [record("asset-current"), record("kept", "project-b")])]);
    await persistence.materializations?.upsertMaterializationJob("foundry", job());
    const handler = objectEventReplayMaterializationHandler(async () => ({
      appendOperation: {
        kind: "object-index.append-historical-project",
        namespace: "foundry",
        projectId: "project-one",
        baseSnapshotId: "snapshot-base",
        expectedLatestSnapshotId: "snapshot-current",
        rollbackAnchorDigest: "rollback-digest",
        planDigest: "plan-digest",
        approvalId: "approval-replay",
        indexedAt: "2026-07-20T01:00:00.000Z",
        replaceRefs: [{ objectTypeId: "Asset", objectId: "asset-base" }],
        providers: [],
        objects: [record("asset-base")],
        links: [],
        snapshot: { snapshotId: "snapshot-replay", indexedAt: "2026-07-20T01:00:00.000Z", totalObjects: 0, totalLinks: 0, objectTypes: {} }
      },
      ledger: {
        contract: ledgerContract(),
        namespace: "foundry",
        projectId: "project-one",
        objectSetId: "saved-set",
        objectTypeId: "Asset",
        replayAt: "2026-07-20T01:00:00.000Z",
        transactionId: "history-transaction-one",
        snapshotId: "snapshot-replay",
        baseSnapshotId: "snapshot-base",
        planDigest: "plan-digest",
        rollbackAnchorDigest: "rollback-digest",
        approvalId: "approval-replay",
        actor: "worker-history",
        objects: [record("asset-base")],
        deletedRefs: []
      }
    }));
    const worker = createPlatformMaterializationWorkerService(persistence, { object_index_historical_replay: handler });

    const result = await worker.runOnce({ namespace: "foundry", workerId: "worker-history", now: "2026-07-21T00:00:00.000Z", kinds: ["object_index_historical_replay"] });

    assert.equal(result.status, "completed", JSON.stringify(result));
    assert.equal(result.job?.status, "succeeded");
    assert.equal(result.job?.output?.snapshotId, "snapshot-replay");
    assert.equal(result.job?.output?.transactionId, "history-transaction-one");
    assert.equal(result.writeProjection, undefined);
    assert.equal((await persistence.objectIndex?.getLatestSnapshot("foundry"))?.snapshotId, "snapshot-current");
    const frame = await persistence.objectIndex?.readObjectFrame("foundry", [
      { objectTypeId: "Asset", objectId: "asset-base" },
      { objectTypeId: "Asset", objectId: "kept" }
    ], "2026-07-20T01:30:00.000Z", { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY });
    assert.equal(frame?.snapshot?.snapshotId, "snapshot-replay");
    assert.deepEqual(frame?.records.map((value) => value.objectId).sort(), ["asset-base", "kept"]);
    const contract = ledgerContract();
    const transactions = await persistence.listTransactions?.({ namespace: "foundry", area: contract.persistence.area, stream: contract.persistence.transactionStream, limit: 10 }) ?? [];
    assert.equal(transactions[0]?.transactionId, "history-transaction-one");
    const activeViews = await persistence.listRecords?.({ namespace: "foundry", area: contract.persistence.area, recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view, limit: 10 }) ?? [];
    const datasetTransactions = await persistence.listRecords?.({ namespace: "foundry", area: contract.persistence.area, recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction, limit: 10 }) ?? [];
    assert.equal(activeViews.length, 0);
    assert.equal(datasetTransactions.length, 1);
  });

  it("rejects prepared data that does not match immutable target", async () => {
    const handler = objectEventReplayMaterializationHandler(async () => ({
      appendOperation: {
        kind: "object-index.append-historical-project",
        namespace: "foundry",
        projectId: "different-project",
        baseSnapshotId: "snapshot-base",
        expectedLatestSnapshotId: "snapshot-current",
        rollbackAnchorDigest: "rollback-digest",
        planDigest: "plan-digest",
        approvalId: "approval-replay",
        indexedAt: "2026-07-20T01:00:00.000Z",
        replaceRefs: [], providers: [], objects: [], links: [],
        snapshot: { snapshotId: "snapshot-replay", indexedAt: "2026-07-20T01:00:00.000Z", totalObjects: 0, totalLinks: 0, objectTypes: {} }
      },
      ledger: {
        contract: ledgerContract("different-project"),
        namespace: "foundry", projectId: "different-project", objectSetId: "saved-set", objectTypeId: "Asset",
        replayAt: "2026-07-20T01:00:00.000Z", transactionId: "history-transaction-one", snapshotId: "snapshot-replay",
        baseSnapshotId: "snapshot-base", planDigest: "plan-digest", rollbackAnchorDigest: "rollback-digest",
        approvalId: "approval-replay", actor: "worker", objects: [], deletedRefs: []
      }
    }));
    await assert.rejects(handler(job(), { namespace: "foundry", workerId: "worker" }), /does not match the immutable materialization target/);
  });

  it("rejects incomplete replay membership when pagination stops advancing", async () => {
    const objects = {
      historyFrame: async () => ({
        membership: { version: "membership-v1" },
        items: [{ objectTypeId: "Asset", objectId: "asset-base" }],
        page: { limit: 100, nextCursor: "stalled-membership-cursor" }
      })
    } as unknown as PlatformObjectService;

    await assert.rejects(
      loadCompleteReplayMembership(objects, "saved-set", "Asset", "2026-07-20T01:00:00.000Z", {
        mode: "read",
        principal: { id: "worker" },
        projectId: "project-one",
        scope: "project"
      }),
      /membership pagination cursor did not advance/
    );
  });

  it("rejects replay membership whose declared total exceeds the approved preflight budget", async () => {
    const memberLimit = objectIndexRebuildPreflightMemberLimit();
    let calls = 0;
    const objects = {
      historyFrame: async () => {
        calls += 1;
        return {
          membership: { version: "membership-v1", total: memberLimit + 1 },
          items: [],
          page: { limit: 100, nextCursor: null }
        };
      }
    } as unknown as PlatformObjectService;

    await assert.rejects(
      loadCompleteReplayMembership(objects, "saved-set", "Asset", "2026-07-20T01:00:00.000Z", {
        mode: "read",
        principal: { id: "worker" },
        projectId: "project-one",
        scope: "project"
      }),
      /membership exceeds the approved preflight budget/
    );
    assert.equal(calls, 1);
  });

  it("rejects replay membership that exceeds the budget despite an understated total", async () => {
    const memberLimit = objectIndexRebuildPreflightMemberLimit();
    let calls = 0;
    const objects = {
      historyFrame: async () => {
        const page = calls;
        calls += 1;
        return {
          membership: { version: "membership-v1", total: memberLimit },
          items: Array.from({ length: Math.min(100, memberLimit - page * 100) }, (_, index) => ({
            objectTypeId: "Asset",
            objectId: `asset-${page}-${index}`
          })),
          page: { limit: 100, nextCursor: `membership-page-${calls}` }
        };
      }
    } as unknown as PlatformObjectService;

    await assert.rejects(
      loadCompleteReplayMembership(objects, "saved-set", "Asset", "2026-07-20T01:00:00.000Z", {
        mode: "read",
        principal: { id: "worker" },
        projectId: "project-one",
        scope: "project"
      }),
      /membership exceeds the approved preflight budget/
    );
    assert.equal(calls, Math.ceil(memberLimit / 100));
  });
});

function job(): PlatformMaterializationJobRecord {
  return {
    jobId: "historical-replay-job",
    materializationId: "object-index-history:project-one:saved-set",
    kind: "object_index_historical_replay",
    status: "queued",
    target: {
      kind: "object_set",
      projectId: "project-one",
      objectSetId: "saved-set",
      objectTypeId: "Asset",
      approvalId: "approval-replay",
      planDigest: "plan-digest",
      membershipVersion: "membership-v1",
      baseSnapshotId: "snapshot-base",
      expectedSnapshotId: "snapshot-current",
      rollbackAnchorDigest: "rollback-digest",
      replayAt: "2026-07-20T01:00:00.000Z",
      historicalTransactionId: "history-transaction-one",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      historicalLedgerContract: ledgerContract()
    },
    trigger: "api",
    requestedAt: "2026-07-21T00:00:00.000Z",
    queuedAt: "2026-07-21T00:00:00.000Z",
    updatedAt: "2026-07-21T00:00:00.000Z",
    createdBy: "requester"
  };
}

function ledgerContract(projectId = "project-one"): PlatformObjectEventReplayHistoricalLedgerContract {
  return {
    provider: "object_index",
    dataset: {
      datasetId: "fixture-object-history",
      projectId,
      resourceId: "saved-set",
      resourceType: "fixture-saved-set-history",
      objectTypeId: "Asset"
    },
    sourceSystem: "fixture-object-index",
    persistence: {
      area: "fixture-dataset-kernel",
      transactionStream: "fixture-historical-projections",
      committedEventType: "fixture.historical-transaction.committed"
    },
    diagnostics: {
      lineageEvidence: "fixture-active-view-unchanged",
      rowEvent: "fixture-historical-row",
      activeViewUnchanged: "fixture-active-view-changed=false"
    }
  };
}

function record(objectId: string, projectId = "project-one"): PlatformObjectRecord {
  return {
    objectTypeId: "Asset",
    objectId,
    displayName: objectId,
    properties: {},
    source: { dataSourceId: `dataset:${projectId}:resource`, providerId: `provider-${projectId}` },
    updatedAt: "2026-07-20T00:00:00.000Z"
  };
}

function replace(snapshotId: string, indexedAt: string, objects: PlatformObjectRecord[]): PlatformPersistenceWriteOperation {
  return {
    kind: "object-index.replace", namespace: "foundry", indexedAt, providers: [], objects, links: [],
    snapshot: { snapshotId, indexedAt, totalObjects: objects.length, totalLinks: 0, objectTypes: { Asset: objects.length } }
  };
}
