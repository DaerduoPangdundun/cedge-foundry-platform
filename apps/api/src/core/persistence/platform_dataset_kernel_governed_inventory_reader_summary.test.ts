import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory } from "./platform_dataset_kernel_governed_inventory_reader.js";

test("projection-head runtime inventory never opens the row-event governed proof plane", async () => {
  let transactionReads = 0;
  let transactionScopedRecordReads = 0;
  let recordReads = 0;
  const persistence = {
    async listRecords<T>(query: { transactionId?: string }): Promise<T[]> {
      recordReads += 1;
      if (query.transactionId) transactionScopedRecordReads += 1;
      return [];
    },
    async listTransactions<T>(): Promise<T[]> {
      transactionReads += 1;
      throw new Error("runtime summary must not read projection ledgers");
    },
    datasetKernelProjectionHeads: {
      async readPrimitiveCounts() {
        return {
          dataset_transaction: 139,
          row_event: 370_973,
          active_view: 46,
          schema_governance: 86,
          lineage_contract: 196
        };
      },
      async listActiveViewInventory() {
        return [];
      },
      async listLatestPage() {
        return {
          items: [{
            dataset: { datasetId: "large-row-event-dataset" },
            datasetTransactionId: "dataset-transaction-1",
            ledgerTransactionId: "ledger-transaction-1",
            transactionSeq: 1,
            provider: "object_index" as const,
            rowEventCount: 370_973,
            projectionStatus: "ready" as const,
            createdAt: "2026-07-23T00:00:00.000Z"
          }]
        };
      }
    }
  } as unknown as Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "datasetKernelProjectionHeads">;

  const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
    namespace: "foundry-platform",
    publishProofMode: "projection-head",
    publishScanLimit: 100
  });

  assert.equal(transactionReads, 0);
  assert.equal(transactionScopedRecordReads, 0);
  assert.equal(recordReads, 0);
  assert.equal(inventory.primitiveCounts.row_event, 370_973);
  assert.equal(inventory.publishInventory.itemCount, 1);
  assert.equal(inventory.publishInventory.items[0]?.rowEventCount, 370_973);
  assert.deepEqual(inventory.publishInventory.coverage, {
    proofMode: "projection-head",
    scannedItems: 1,
    complete: true,
    scanLimit: 100
  });
});

test("projection-head runtime inventory reports an incomplete bounded scan", async () => {
  const persistence = {
    async listRecords<T>(): Promise<T[]> {
      return [];
    },
    async listTransactions<T>(): Promise<T[]> {
      return [];
    },
    datasetKernelProjectionHeads: {
      async listLatestPage() {
        return {
          items: [0, 1].map((index) => ({
            dataset: { datasetId: `dataset-${index}` },
            datasetTransactionId: `dataset-transaction-${index}`,
            ledgerTransactionId: `ledger-transaction-${index}`,
            transactionSeq: index + 1,
            provider: "global_search" as const,
            rowEventCount: 1,
            projectionStatus: "ready" as const,
            createdAt: "2026-07-23T00:00:00.000Z"
          })),
          nextCursor: "dataset-1"
        };
      }
    }
  } as unknown as Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "datasetKernelProjectionHeads">;

  const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
    publishProofMode: "projection-head",
    publishScanLimit: 1
  });

  assert.equal(inventory.publishInventory.itemCount, 1);
  assert.deepEqual(inventory.publishInventory.coverage, {
    proofMode: "projection-head",
    scannedItems: 1,
    complete: false,
    scanLimit: 1
  });
});

test("fallback runtime inventory reads proof branches concurrently", async () => {
  const started = new Set<string>();
  let active = 0;
  let peak = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const persistence = {
    async listRecords<T>(query: { limit?: number }): Promise<T[]> {
      active += 1;
      peak = Math.max(peak, active);
      started.add(query.limit === 20 ? "active-view" : "primitive");
      await gate;
      active -= 1;
      return [];
    },
    async listTransactions<T>(): Promise<T[]> {
      active += 1;
      peak = Math.max(peak, active);
      started.add("publish-inventory");
      await gate;
      active -= 1;
      return [];
    }
  } as unknown as Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "datasetKernelProjectionHeads">;

  const inventoryPromise = readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
    primitiveLimit: 100,
    activeViewLimit: 20,
    publishLimit: 20
  });
  for (let index = 0; index < 5; index += 1) await Promise.resolve();

  try {
    assert.deepEqual([...started].sort(), ["active-view", "primitive", "publish-inventory"]);
    assert.equal(peak, 7);
  } finally {
    release();
  }
  const inventory = await inventoryPromise;
  assert.equal(inventory.activeViewCount, 0);
  assert.equal(inventory.publishInventory.itemCount, 0);
});
