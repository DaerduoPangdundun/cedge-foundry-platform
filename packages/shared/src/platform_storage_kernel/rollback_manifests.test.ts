import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";
import {
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionFromRollbackManifest,
  platformStorageKernelTransactionHeadViewFromEntries,
  platformStorageKernelTransactionLedgerEntriesFromRecords,
  platformStorageKernelTransactionRollbackManifestFromView,
  platformStorageKernelTransactionViewFromEntries
} from "../platform_storage_kernel.js";

describe("platform storage kernel rollback manifests", () => {
  it("derives StorageKernel rollback manifests from transaction views", () => {
    const firstRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-rollback-1",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "snapshot",
        status: "committed",
        committedAt: "2026-06-22T13:00:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-rollback-1"
        }
      })
    );
    const secondRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-rollback-2",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "append",
        status: "committed",
        committedAt: "2026-06-22T13:01:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-rollback-2"
        }
      })
    );
    const entries = platformStorageKernelTransactionLedgerEntriesFromRecords([
      firstRecord,
      secondRecord
    ]);
    const rollbackView = platformStorageKernelTransactionViewFromEntries({
      entries,
      target: {
        kind: "transaction",
        transactionId: firstRecord.id
      }
    });
    const headView = platformStorageKernelTransactionHeadViewFromEntries({ entries });
    const missingView = platformStorageKernelTransactionViewFromEntries({
      entries,
      target: {
        kind: "sequence",
        sequence: 99
      }
    });

    const rollbackManifest = platformStorageKernelTransactionRollbackManifestFromView(rollbackView);
    const noOpManifest = platformStorageKernelTransactionRollbackManifestFromView(headView);
    const missingTargetManifest = platformStorageKernelTransactionRollbackManifestFromView(missingView);
    const rollbackCommit = platformStorageKernelTransactionFromRollbackManifest({
      manifest: rollbackManifest,
      provider: "project_resource_files",
      datasetId: "project-resource:demo:parts",
      committedAt: "2026-06-22T13:02:00.000Z",
      rollbackTransactionId: "rollback-tx-1"
    });
    const blockedRollbackCommit = platformStorageKernelTransactionFromRollbackManifest({
      manifest: noOpManifest,
      provider: "project_resource_files",
      datasetId: "project-resource:demo:parts",
      committedAt: "2026-06-22T13:03:00.000Z",
      rollbackTransactionId: "rollback-tx-blocked"
    });
    const rollbackLedgerEntries = platformStorageKernelTransactionLedgerEntriesFromRecords([
      firstRecord,
      secondRecord,
      rollbackCommit
    ]);

    assert.equal(rollbackManifest.status, "ready");
    assert.equal(rollbackManifest.decision, "accept");
    assert.equal(rollbackManifest.targetTransactionId, firstRecord.id);
    assert.equal(rollbackManifest.targetHeadTransactionId, firstRecord.id);
    assert.deepEqual(rollbackManifest.visibleTransactionIds, [firstRecord.id]);
    assert.deepEqual(rollbackManifest.rolledBackTransactionIds, [secondRecord.id]);
    assert.equal(rollbackManifest.blockerCount, 0);
    assert.equal(rollbackManifest.viewDigest, rollbackView.viewDigest);
    assert.equal(rollbackCommit.operation, "rollback");
    assert.equal(rollbackCommit.status, "committed");
    assert.equal(rollbackCommit.sourceRecordId, rollbackManifest.id);
    assert.equal(rollbackCommit.sourceTransactionId, "rollback-tx-1");
    assert.equal(rollbackCommit.lineageEvidence[0], `transaction-rollback-manifest:${rollbackManifest.id}`);
    assert.equal(rollbackCommit.lineageEvidence[2], `transaction-rollback-target:${firstRecord.id}`);
    assert.equal(rollbackCommit.lineageEvidence[3], `transaction-rollback-reverts:${secondRecord.id}`);
    assert.equal(rollbackLedgerEntries[2].transactionId, rollbackCommit.id);
    assert.equal(rollbackLedgerEntries[2].operation, "rollback");
    assert.equal(noOpManifest.status, "partial");
    assert.equal(noOpManifest.decision, "block");
    assert.deepEqual(noOpManifest.blockers, [{
      blockerType: "no_rollback_delta",
      issueCount: 1
    }]);
    assert.equal(blockedRollbackCommit.operation, "rollback");
    assert.equal(blockedRollbackCommit.status, "aborted");
    assert.equal(missingTargetManifest.decision, "block");
    assert.deepEqual(missingTargetManifest.blockers, [{
      blockerType: "missing_target",
      issueCount: 1
    }]);
  });
});
