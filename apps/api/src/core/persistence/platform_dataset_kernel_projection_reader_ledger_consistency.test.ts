import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory
} from "./platform_dataset_kernel_governed_inventory_reader.js";
import {
  readPlatformDatasetKernelGovernedDatasetActiveView
} from "./platform_dataset_kernel_governed_reader.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel projection reader ledger consistency proof", () => {
  it("marks governed reads attention when projection ledger payload does not match primitives", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-ledger-mismatch",
      generatedAt: "2026-06-23T06:40:00.000Z",
      documentCount: 1
    }, [{
      documentId: "ledger-mismatch-doc",
      id: "ledger-mismatch-doc",
      kind: "resource",
      title: "Ledger mismatch document",
      context: "Storage kernel",
      text: "Ledger mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-23T06:40:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "ledger-mismatch-test"
    }).map((operation) => {
      if (operation.kind !== "transaction.append") return operation;
      return {
        ...operation,
        transaction: {
          ...operation.transaction,
          payload: {
            ...(operation.transaction.payload as Record<string, unknown>),
            provider: "object_index"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-ledger-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "projection_ledger_mismatch");
    assert.equal(read.provider, "global_search");
    assert.equal(read.schemaGovernance, undefined);
    assert.equal(read.lineage, undefined);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "projection_ledger_mismatch");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_projection_ledger_mismatch"]);
  });

  it("marks governed reads attention when ledger active-view snapshot does not match the primitive", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-ledger-active-view-mismatch",
      generatedAt: "2026-06-24T01:20:00.000Z",
      documentCount: 1
    }, [{
      documentId: "ledger-active-view-mismatch-doc",
      id: "ledger-active-view-mismatch-doc",
      kind: "resource",
      title: "Ledger active view mismatch document",
      context: "Storage kernel",
      text: "Ledger active view mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:20:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "ledger-active-view-mismatch-test"
    }).map((operation) => {
      if (operation.kind !== "transaction.append") return operation;
      const payload = operation.transaction.payload as {
        activeView: Record<string, unknown>;
      };
      return {
        ...operation,
        transaction: {
          ...operation.transaction,
          payload: {
            ...payload,
            activeView: {
              ...payload.activeView,
              contentDigest: "stale-ledger-active-view-digest"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-ledger-active-view-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "projection_ledger_mismatch");
    assert.notEqual(read.activeView?.contentDigest, "stale-ledger-active-view-digest");
    assert.equal(read.schemaGovernance?.schemaDigest, writeProjection.schemaGovernance?.schemaDigest);
    assert.deepEqual(read.lineage?.downstream.map((item) => item.datasetId), ["global-search"]);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "projection_ledger_mismatch");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_projection_ledger_mismatch"]);
  });
});
