import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";
import {
  platformStorageKernelTransactionDigest,
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionFromRowEvent,
  platformStorageKernelTransactionsFromDatasetKernelReadModel
} from "../platform_storage_kernel.js";

describe("platform storage kernel transaction records", () => {
  it("derives StorageKernel transaction records from DatasetKernel transaction and row-event primitives", () => {
    const transaction = platformDatasetKernelTransactionFromProvider("project_resource_files", {
      transactionId: "tx-storage-1",
      dataset: {
        datasetId: "project-resource:demo:parts",
        projectId: "demo",
        resourceId: "parts"
      },
      operation: "append",
      status: "committed",
      committedAt: "2026-06-22T10:00:00.000Z",
      source: {
        sourceId: "files:demo",
        runId: "tx-storage-1"
      },
      lineage: {
        upstream: [{
          provider: "project_resource_files",
          sourceId: "files:demo",
          runId: "tx-storage-1"
        }],
        downstream: [{ datasetId: "project-resource:demo:parts" }],
        evidence: ["project-resource-file-transaction:tx-storage-1"]
      }
    });
    const rowEvent = platformDatasetKernelRowEventFromProvider("data_connection_mirror", {
      eventId: "row-event-storage-1",
      rowId: "row-1",
      dataset: {
        datasetId: "mirror:demo:parts",
        objectTypeId: "Part"
      },
      operation: "upsert",
      transactionId: "mirror-run-1",
      payload: {
        id: "row-1",
        name: "Bolt"
      },
      committedAt: "2026-06-22T10:01:00.000Z",
      source: {
        sourceId: "mirror:demo",
        runId: "mirror-run-1"
      },
      diagnostics: [],
      lineage: {
        upstream: [{
          provider: "data_connection_mirror",
          sourceId: "mirror:demo",
          runId: "mirror-run-1"
        }],
        downstream: [{ datasetId: "mirror:demo:parts" }],
        evidence: ["data-connection-row-event:row-event-storage-1"]
      }
    });

    const transactionRecord = platformStorageKernelTransactionFromDatasetTransaction(transaction);
    const rowEventRecord = platformStorageKernelTransactionFromRowEvent(rowEvent);
    const { digest: transactionDigest, ...transactionDigestInput } = transactionRecord;
    const { digest: rowEventDigest, ...rowEventDigestInput } = rowEventRecord;

    assert.deepEqual(platformStorageKernelTransactionsFromDatasetKernelReadModel({
      transactions: [transaction],
      rowEvents: [rowEvent]
    }), [transactionRecord, rowEventRecord]);
    assert.equal(
      transactionRecord.id,
      "platform_storage_kernel.transaction.dataset.project_resource_files.dataset_transaction.platform_storage_kernel.primitive.dataset_transaction:tx-storage-1"
    );
    assert.equal(
      rowEventRecord.id,
      "platform_storage_kernel.transaction.dataset.data_connection_mirror.row_event.platform_storage_kernel.primitive.row_event:row-event-storage-1"
    );
    assert.equal(transactionRecord.primitive, "dataset_transaction");
    assert.equal(rowEventRecord.primitive, "row_event");
    assert.equal(transactionRecord.status, "committed");
    assert.equal(rowEventRecord.status, "committed");
    assert.equal(transactionDigest, platformStorageKernelTransactionDigest(transactionDigestInput));
    assert.equal(rowEventDigest, platformStorageKernelTransactionDigest(rowEventDigestInput));
  });
});
