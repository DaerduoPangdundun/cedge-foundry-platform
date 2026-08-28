import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  readPlatformDatasetKernelGovernedDatasetActiveView
} from "./platform_dataset_kernel_governed_reader.js";
import {
  readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory
} from "./platform_dataset_kernel_governed_inventory_reader.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel projection reader identity and transaction proof", () => {
  it("marks governed reads attention when the active-view primitive identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-active-view-identity-mismatch",
      generatedAt: "2026-06-24T01:22:00.000Z",
      documentCount: 1
    }, [{
      documentId: "active-view-identity-mismatch-doc",
      id: "active-view-identity-mismatch-doc",
      kind: "resource",
      title: "Active view identity mismatch document",
      context: "Storage kernel",
      text: "Active view identity mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:22:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "active-view-identity-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.active_view"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            tableId: "platform_storage_kernel.primitive.dataset_transaction"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-active-view-identity-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "active_view_identity_mismatch");
    assert.equal(read.activeView?.tableId, "platform_storage_kernel.primitive.dataset_transaction");
    assert.equal(read.datasetTransaction, undefined);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "active_view_identity_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_active_view_identity_mismatch"]
    );
  });

  it("marks governed reads attention when the dataset transaction primitive identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-transaction-identity-mismatch",
      generatedAt: "2026-06-24T01:25:00.000Z",
      documentCount: 1
    }, [{
      documentId: "transaction-identity-mismatch-doc",
      id: "transaction-identity-mismatch-doc",
      kind: "resource",
      title: "Transaction identity mismatch document",
      context: "Storage kernel",
      text: "Transaction identity mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:25:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "transaction-identity-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            kernelVersion: "2026-01-01"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-transaction-identity-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "dataset_transaction_identity_mismatch");
    assert.equal(read.datasetTransaction?.kernelVersion, "2026-01-01");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "dataset_transaction_identity_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_dataset_transaction_identity_mismatch"]
    );
  });

  it("marks governed reads attention when the dataset transaction is not committed", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-open-transaction",
      generatedAt: "2026-06-24T01:30:00.000Z",
      documentCount: 1
    }, [{
      documentId: "open-transaction-doc",
      id: "open-transaction-doc",
      kind: "resource",
      title: "Open transaction document",
      context: "Storage kernel",
      text: "Open transaction document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:30:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "open-transaction-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            status: "open"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-open-transaction" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "dataset_transaction_not_committed");
    assert.equal(read.datasetTransaction?.status, "open");
    assert.equal(read.activeView?.transactionId, "global-search-open-transaction");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "dataset_transaction_not_committed");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_dataset_transaction_not_committed"]);
  });

  it("marks governed reads attention when the dataset transaction temporal cursor is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-transaction-temporal-mismatch",
      generatedAt: "2026-06-24T01:40:00.000Z",
      documentCount: 1
    }, [{
      documentId: "transaction-temporal-mismatch-doc",
      id: "transaction-temporal-mismatch-doc",
      kind: "resource",
      title: "Transaction temporal mismatch document",
      context: "Storage kernel",
      text: "Transaction temporal mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:40:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "transaction-temporal-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            createdAt: "2026-06-24T01:40:02.000Z"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-transaction-temporal-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "dataset_transaction_temporal_mismatch");
    assert.equal(read.datasetTransaction?.createdAt, "2026-06-24T01:40:02.000Z");
    assert.equal(read.datasetTransaction?.committedAt, "2026-06-24T01:40:00.000Z");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "dataset_transaction_temporal_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_dataset_transaction_temporal_mismatch"]
    );
  });
});
