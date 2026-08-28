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

describe("platform dataset kernel projection reader current-view proof", () => {
  it("marks governed reads attention when active-view commit cursor does not close the transaction", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-active-view-commit-mismatch",
      generatedAt: "2026-06-24T01:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "active-view-commit-mismatch-doc",
      id: "active-view-commit-mismatch-doc",
      kind: "resource",
      title: "Active view commit mismatch document",
      context: "Storage kernel",
      text: "Active view commit mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:00:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "active-view-commit-mismatch-test"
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
            transactionCommittedAt: "2026-06-24T00:59:59.000Z"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-active-view-commit-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "active_view_commit_mismatch");
    assert.equal(read.activeView?.transactionCommittedAt, "2026-06-24T00:59:59.000Z");
    assert.equal(read.datasetTransaction?.committedAt, "2026-06-24T01:00:00.000Z");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "active_view_commit_mismatch");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_active_view_commit_mismatch"]);
  });

  it("marks governed reads attention when active-view content digest is missing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-active-view-content-mismatch",
      generatedAt: "2026-06-24T01:10:00.000Z",
      documentCount: 1
    }, [{
      documentId: "active-view-content-mismatch-doc",
      id: "active-view-content-mismatch-doc",
      kind: "resource",
      title: "Active view content mismatch document",
      context: "Storage kernel",
      text: "Active view content mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:10:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "active-view-content-mismatch-test"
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
            contentDigest: ""
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-active-view-content-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "active_view_content_digest_mismatch");
    assert.equal(read.activeView?.contentDigest, "");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "active_view_content_digest_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_active_view_content_digest_mismatch"]
    );
  });

  it("marks governed reads attention when row-event payloads do not close the dataset transaction", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-relation-mismatch",
      generatedAt: "2026-06-23T07:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-relation-mismatch-doc",
      id: "row-relation-mismatch-doc",
      kind: "resource",
      title: "Row relation mismatch document",
      context: "Storage kernel",
      text: "Row relation mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-23T07:00:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-relation-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      const payload = operation.record.payload as {
        source: Record<string, unknown>;
      };
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...payload,
            source: {
              ...payload.source,
              runId: "detached-run"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-relation-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_relation_mismatch");
    assert.equal(read.rowEvents?.[0]?.source.runId, "detached-run");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_relation_mismatch");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_row_event_relation_mismatch"]);
  });

  it("marks governed reads attention when lineage does not close the dataset transaction", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-lineage-mismatch",
      generatedAt: "2026-06-23T07:10:00.000Z",
      documentCount: 1
    }, [{
      documentId: "lineage-mismatch-doc",
      id: "lineage-mismatch-doc",
      kind: "resource",
      title: "Lineage mismatch document",
      context: "Storage kernel",
      text: "Lineage mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-23T07:10:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "lineage-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.lineage_contract"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            downstream: []
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-lineage-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "lineage_contract_mismatch");
    assert.deepEqual(read.lineage?.downstream, []);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "lineage_contract_mismatch");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_lineage_contract_mismatch"]);
  });
});
