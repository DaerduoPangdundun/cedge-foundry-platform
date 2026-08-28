import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";
import {
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionHeadViewFromEntries,
  platformStorageKernelTransactionLedgerEntriesFromRecords,
  platformStorageKernelTransactionViewFromEntries
} from "../platform_storage_kernel.js";

describe("platform storage kernel transaction views", () => {
  it("derives StorageKernel transaction views for head and rollback targets", () => {
    const firstRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-view-1",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "snapshot",
        status: "committed",
        committedAt: "2026-06-22T12:00:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-view-1"
        }
      })
    );
    const secondRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-view-2",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "append",
        status: "committed",
        committedAt: "2026-06-22T12:01:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-view-2"
        }
      })
    );
    const thirdRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-view-3",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "delete",
        status: "committed",
        committedAt: "2026-06-22T12:02:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-view-3"
        }
      })
    );
    const entries = platformStorageKernelTransactionLedgerEntriesFromRecords([
      thirdRecord,
      firstRecord,
      secondRecord
    ]);
    const headView = platformStorageKernelTransactionHeadViewFromEntries({ entries });
    const rollbackView = platformStorageKernelTransactionViewFromEntries({
      entries,
      target: {
        kind: "transaction",
        transactionId: secondRecord.id
      }
    });
    const sequenceView = platformStorageKernelTransactionViewFromEntries({
      entries,
      target: {
        kind: "sequence",
        sequence: 0
      }
    });
    const missingView = platformStorageKernelTransactionViewFromEntries({
      entries,
      target: {
        kind: "sequence",
        sequence: 99
      }
    });

    assert.equal(headView.status, "ready");
    assert.equal(headView.targetKind, "head");
    assert.equal(headView.visibleEntryCount, 3);
    assert.equal(headView.rolledBackEntryCount, 0);
    assert.equal(headView.headTransactionId, thirdRecord.id);
    assert.deepEqual(headView.visibleTransactionIds, [
      firstRecord.id,
      secondRecord.id,
      thirdRecord.id
    ]);
    assert.equal(rollbackView.status, "ready");
    assert.equal(rollbackView.targetKind, "transaction");
    assert.equal(rollbackView.targetTransactionId, secondRecord.id);
    assert.equal(rollbackView.visibleEntryCount, 2);
    assert.equal(rollbackView.rolledBackEntryCount, 1);
    assert.equal(rollbackView.headTransactionId, secondRecord.id);
    assert.deepEqual(rollbackView.rolledBackTransactionIds, [thirdRecord.id]);
    assert.equal(sequenceView.headTransactionId, firstRecord.id);
    assert.equal(sequenceView.visibleEntryCount, 1);
    assert.equal(sequenceView.rolledBackEntryCount, 2);
    assert.equal(missingView.status, "partial");
    assert.equal(missingView.visibleEntryCount, 0);
    assert.equal(missingView.rolledBackEntryCount, 3);
    assert.deepEqual(missingView.issues, [{
      issueType: "missing_target",
      targetKind: "sequence",
      targetSequence: 99
    }]);
  });
});
