import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  appendPlatformDatasetKernelProjectionLedgerEntry,
  appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView,
  appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView
} from "./platform_dataset_kernel_projection_ledger.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import {
  listPlatformDatasetKernelActiveViewInventory,
  listPlatformDatasetKernelActiveViewRecords,
  readPlatformDatasetKernelActiveView,
  readPlatformDatasetKernelConfirmedActiveView
} from "./platform_dataset_kernel_active_view_reader.js";
import {
  listPlatformDatasetKernelPrimitiveRecords,
  readPlatformDatasetKernelPrimitiveCounts
} from "./platform_dataset_kernel_primitive_reader.js";
import {
  listPlatformDatasetKernelProjectionLedgerEntries
} from "./platform_dataset_kernel_projection_ledger_reader.js";
import {
  PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
  PLATFORM_DATASET_KERNEL_PROJECTION_STREAM
} from "./platform_dataset_kernel_projection_model.js";
import { platformDatasetKernelProjectionLedgerTransaction } from "./platform_dataset_kernel_projection_transaction.js";
import type { PlatformPersistenceRecord } from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import {
  readPlatformDatasetKernelPrimitiveRuntimeInventory
} from "./platform_dataset_kernel_publish_inventory_reader.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel projection ledger", () => {
  it("reads runtime inventory branches concurrently", async () => {
    const started = new Set<string>();
    let active = 0;
    let peak = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const persistence = {
      listRecords: async (query: { limit?: number }) => {
        active += 1;
        peak = Math.max(peak, active);
        started.add(query.limit === 20 ? "active-view" : "primitive");
        await gate;
        active -= 1;
        return [];
      },
      listTransactions: async () => {
        active += 1;
        peak = Math.max(peak, active);
        started.add("publish-inventory");
        await gate;
        active -= 1;
        return [];
      }
    } as unknown as Pick<PlatformPersistenceService, "listRecords" | "listTransactions">;

    const inventoryPromise = readPlatformDatasetKernelPrimitiveRuntimeInventory(persistence, {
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
    assert.deepEqual(inventory.primitiveCounts, {
      dataset_transaction: 0,
      row_event: 0,
      active_view: 0,
      schema_governance: 0,
      lineage_contract: 0
    });
    assert.equal(inventory.activeViewCount, 0);
    assert.equal(inventory.publishInventory.itemCount, 0);
  });

  it("rejects missing projections before touching the ledger", async () => {
    const persistence = createMemoryPlatformPersistence();
    const missingProjection = undefined as unknown as PlatformDatasetKernelTransactionProjectionReadModel;

    await assert.rejects(
      () => appendPlatformDatasetKernelProjectionLedgerEntry(persistence, missingProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for ledger: projection_missing/
    );
    await assert.rejects(
      () => appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(persistence, missingProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for ledger: projection_missing/
    );
    await assert.rejects(
      () => appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView(persistence, missingProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for ledger_once: projection_missing/
    );
  });

  it("preserves persistence method context when reading active views", async () => {
    const persistence = {
      readyCalls: 0,
      async ready() {
        this.readyCalls += 1;
      },
      async listRecords<T>(): Promise<PlatformPersistenceRecord<T>[]> {
        await this.ready();
        return [{
          recordId: "active-view-one",
          namespace: "foundry",
          area: "dataset-kernel",
          recordType: "active_view",
          payload: {
            recordId: "active-view-one",
            viewId: "dataset-one:active-view",
            dataset: { datasetId: "dataset-one" },
            transactionId: "transaction-one",
            generatedAt: "2026-06-25T00:00:00.000Z"
          } as T,
          createdAt: "2026-06-25T00:00:00.000Z",
          updatedAt: "2026-06-25T00:00:00.000Z"
        }];
      }
    };

    const activeView = await readPlatformDatasetKernelActiveView(persistence, {
      namespace: "foundry",
      datasetId: "dataset-one"
    });

    assert.equal(persistence.readyCalls, 1);
    assert.equal(activeView?.dataset.datasetId, "dataset-one");
  });

  it("appends write projections into the unified platform transaction stream", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-snapshot-one",
      generatedAt: "2026-06-22T04:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "doc-one",
      id: "doc-one",
      kind: "resource",
      title: "Part catalog",
      context: "Manufacturing",
      text: "Part catalog Manufacturing"
    }], {
      generatedAt: "2026-06-22T04:00:01.000Z"
    });

    const first = await appendPlatformDatasetKernelProjectionLedgerEntry(persistence, writeProjection, {
      namespace: "foundry",
      actor: "worker-one",
      createdAt: "2026-06-22T04:00:02.000Z"
    });
    const duplicate = await appendPlatformDatasetKernelProjectionLedgerEntry(persistence, writeProjection, {
      namespace: "foundry",
      actor: "worker-one",
      createdAt: "2026-06-22T04:00:02.000Z"
    });
    const appended = await appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(persistence, writeProjection, {
      namespace: "foundry",
      actor: "worker-one",
      createdAt: "2026-06-22T04:00:02.000Z"
    });
    const entries = await listPlatformDatasetKernelProjectionLedgerEntries(persistence, {
      namespace: "foundry"
    });
    const transactions = await listPlatformDatasetKernelPrimitiveRecords(persistence, "dataset_transaction", {
      namespace: "foundry",
      datasetId: "global-search",
      provider: "global_search"
    });
    const rowEvents = await listPlatformDatasetKernelPrimitiveRecords(persistence, "row_event", {
      namespace: "foundry",
      datasetId: "global-search",
      provider: "global_search",
      transactionId: "global-search-snapshot-one"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewRecords(persistence, {
      namespace: "foundry",
      datasetId: "global-search",
      transactionId: "global-search-snapshot-one"
    });
    const activeViewInventory = await listPlatformDatasetKernelActiveViewInventory(persistence, {
      namespace: "foundry",
      datasetId: "global-search"
    });
    const activeView = await readPlatformDatasetKernelActiveView(persistence, {
      namespace: "foundry",
      datasetId: "global-search"
    });
    const confirmedActiveView = await readPlatformDatasetKernelConfirmedActiveView(persistence, writeProjection, {
      namespace: "foundry"
    });
    const primitiveCounts = await readPlatformDatasetKernelPrimitiveCounts(persistence, [
      "dataset_transaction",
      "row_event",
      "active_view",
      "schema_governance",
      "lineage_contract"
    ], {
      namespace: "foundry",
      limit: 100
    });
    const lineageContracts = await listPlatformDatasetKernelPrimitiveRecords(persistence, "lineage_contract", {
      namespace: "foundry"
    });
    const runtimeInventory = await readPlatformDatasetKernelPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });
    const unrelatedRowEvents = await listPlatformDatasetKernelPrimitiveRecords(persistence, "row_event", {
      namespace: "foundry",
      provider: "object_index"
    });

    assert.equal(first?.transactionId, duplicate?.transactionId);
    assert.equal(first?.area, PLATFORM_DATASET_KERNEL_PROJECTION_AREA);
    assert.equal(first?.stream, PLATFORM_DATASET_KERNEL_PROJECTION_STREAM);
    assert.equal(first?.transactionId, "dataset-kernel:global_search:global-search-snapshot-one");
    assert.equal(first?.transactionType, "SNAPSHOT");
    assert.equal(first?.subjectId, "global_search:global-search");
    assert.equal(first?.payload.provider, "global_search");
    assert.equal(first?.payload.projectionStatus, "ready");
    assert.equal(first?.payload.rowEventCount, 1);
    assert.equal(first?.payload.transaction.transactionId, "global-search-snapshot-one");
    assert.equal(first?.payload.commitContract?.decision, "commit");
    assert.equal(first?.payload.writeProjection, undefined);
    assert.equal(appended.transaction?.transactionId, first?.transactionId);
    assert.equal(appended.activeView?.transactionId, "global-search-snapshot-one");
    assert.deepEqual(appended.receipt, {
      kind: "platform_dataset_kernel_projection_publish_receipt",
      status: "published",
      provider: "global_search",
      dataset: { datasetId: "global-search" },
      transactionId: "global-search-snapshot-one",
      ledgerTransactionId: "dataset-kernel:global_search:global-search-snapshot-one",
      rowEventCount: 1,
      activeView: {
        recordId: activeViews[0]?.payload.recordId,
        viewId: "global-search:active-view",
        transactionId: "global-search-snapshot-one",
        generatedAt: "2026-06-22T04:00:01.000Z"
      }
    });
    assert.deepEqual(entries.map((entry) => entry.transactionId), [
      "dataset-kernel:global_search:global-search-snapshot-one"
    ]);
    assert.equal(transactions.length, 1);
    assert.equal((transactions[0]?.payload as { transactionId?: string } | undefined)?.transactionId, "global-search-snapshot-one");
    assert.equal(rowEvents.length, 1);
    assert.equal(
      (rowEvents[0]?.payload as { eventId?: string } | undefined)?.eventId,
      "global-search:global-search-snapshot-one:document-kind:resource:document"
    );
    assert.equal(activeViews.length, 1);
    assert.equal(activeViews[0]?.payload.transactionId, "global-search-snapshot-one");
    assert.deepEqual(activeViewInventory, [{
      recordId: activeViews[0]?.recordId,
      datasetId: "global-search",
      viewId: "global-search:active-view",
      transactionId: "global-search-snapshot-one",
      rowCount: 1,
      updatedAt: activeViews[0]?.updatedAt
    }]);
    assert.deepEqual(primitiveCounts, {
      dataset_transaction: 1,
      row_event: 1,
      active_view: 1,
      schema_governance: 1,
      lineage_contract: 1
    });
    assert.deepEqual(runtimeInventory.primitiveCounts, {
      dataset_transaction: 1,
      row_event: 1,
      active_view: 1,
      schema_governance: 1,
      lineage_contract: 1
    });
    assert.equal(runtimeInventory.activeViewCount, 1);
    assert.equal(runtimeInventory.activeViews[0]?.datasetId, "global-search");
    assert.equal(runtimeInventory.publishInventory.status, "ready");
    assert.equal(runtimeInventory.publishInventory.readyCount, 1);
    assert.equal(runtimeInventory.publishInventory.attentionCount, 0);
    assert.equal(runtimeInventory.publishInventory.blockedCount, 0);
    assert.equal(runtimeInventory.publishInventory.missingActiveViewCount, 0);
    assert.deepEqual(runtimeInventory.publishInventory.providerCounts, {
      global_search: 1
    });
    assert.deepEqual(runtimeInventory.publishInventory.items.map((item) => ({
      provider: item.provider,
      health: item.health,
      attentionReasons: item.attentionReasons,
      datasetId: item.dataset.datasetId,
      transactionId: item.transactionId,
      ledgerTransactionId: item.ledgerTransactionId,
      rowEventCount: item.rowEventCount,
      projectionStatus: item.projectionStatus,
      activeViewTransactionId: item.activeView?.transactionId
    })), [{
      provider: "global_search",
      health: "ready",
      attentionReasons: [],
      datasetId: "global-search",
      transactionId: "global-search-snapshot-one",
      ledgerTransactionId: "dataset-kernel:global_search:global-search-snapshot-one",
      rowEventCount: 1,
      projectionStatus: "ready",
      activeViewTransactionId: "global-search-snapshot-one"
    }]);
    assert.deepEqual(activeView, activeViews[0]?.payload);
    assert.deepEqual(confirmedActiveView, activeViews[0]?.payload);
    assert.equal(lineageContracts.length, 1);
    assert.deepEqual((lineageContracts[0]?.payload as { downstream?: Array<{ datasetId: string }> } | undefined)?.downstream?.map((ref) => ref.datasetId), [
      "global-search"
    ]);
    assert.deepEqual(unrelatedRowEvents, []);
  });

  it("keeps the immutable ledger envelope bounded when the source projection is wide", () => {
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-wide-ledger",
      generatedAt: "2026-08-10T05:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "wide-document",
      id: "wide-document",
      kind: "resource",
      title: "Wide document",
      context: "storage regression",
      text: "bounded"
    }], {
      generatedAt: "2026-08-10T05:00:01.000Z"
    });
    const wideEvidence = "x".repeat(2 * 1024 * 1024);
    const wideProjection: PlatformDatasetKernelTransactionProjectionReadModel = {
      ...writeProjection,
      rowEvents: writeProjection.rowEvents.map((rowEvent) => ({
        ...rowEvent,
        payload: { ...rowEvent.payload, raw: wideEvidence }
      })),
      schemaGovernance: writeProjection.schemaGovernance
        ? { ...writeProjection.schemaGovernance, evidence: [wideEvidence] }
        : undefined,
      transactions: writeProjection.transactions.map((transaction) => ({
        ...transaction,
        ...(transaction.schemaGovernance
          ? { schemaGovernance: { ...transaction.schemaGovernance, evidence: [wideEvidence] } }
          : {})
      })),
      lineage: { ...writeProjection.lineage, evidence: [wideEvidence] }
    };

    const sourceBytes = Buffer.byteLength(JSON.stringify(wideProjection));
    const ledger = platformDatasetKernelProjectionLedgerTransaction(wideProjection, {
      namespace: "foundry"
    });
    const ledgerBytes = Buffer.byteLength(JSON.stringify(ledger.payload));

    assert.ok(sourceBytes > 6 * 1024 * 1024);
    assert.ok(ledgerBytes < 16 * 1024);
    assert.ok(sourceBytes / ledgerBytes > 500);
    assert.equal(ledger.payload.commitContract?.decision, "commit");
    assert.equal(ledger.payload.writeProjection, undefined);
    assert.equal(ledger.payload.schemaGovernance?.recordId, writeProjection.schemaGovernance?.recordId);
    assert.equal(ledger.payload.lineage.recordId, writeProjection.lineage.recordId);
  });

  it("rejects blocked write projections before materializing ledger primitives", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-snapshot-blocked",
      generatedAt: "2026-06-23T06:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "doc-blocked",
      id: "doc-blocked",
      kind: "resource",
      title: "Blocked catalog",
      context: "Quality",
      text: "Blocked catalog Quality"
    }], {
      generatedAt: "2026-06-23T06:00:01.000Z"
    });
    assert.ok(writeProjection);
    const blockedProjection = {
      ...writeProjection,
      projectionPlan: {
        ...writeProjection.projectionPlan,
        status: "blocked" as const,
        blockers: ["schema_governance_active_view_mismatch"]
      }
    };

    assert.throws(
      () => platformDatasetKernelProjectionLedgerWriteOperations(blockedProjection, { namespace: "foundry" }),
      /DatasetKernel projection blocked for global_search: schema_governance_active_view_mismatch/
    );
    await assert.rejects(
      () => appendPlatformDatasetKernelProjectionLedgerEntry(persistence, blockedProjection, { namespace: "foundry" }),
      /DatasetKernel projection blocked for global_search: schema_governance_active_view_mismatch/
    );

    const entries = await listPlatformDatasetKernelProjectionLedgerEntries(persistence, {
      namespace: "foundry"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewRecords(persistence, {
      namespace: "foundry",
      datasetId: "global-search"
    });
    assert.deepEqual(entries, []);
    assert.deepEqual(activeViews, []);
  });

  it("treats duplicate projection transactions as already materialized work", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-snapshot-once",
      generatedAt: "2026-06-23T04:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "doc-once",
      id: "doc-once",
      kind: "resource",
      title: "Supplier catalog",
      context: "Procurement",
      text: "Supplier catalog Procurement"
    }], {
      generatedAt: "2026-06-23T04:00:01.000Z"
    });
    const options = {
      namespace: "foundry",
      actor: "worker-one",
      createdAt: "2026-06-23T04:00:02.000Z"
    };
    const first = await appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView(
      persistence,
      writeProjection,
      options
    );
    const conflictPersistence = {
      ...persistence,
      writeBatch: async () => {
        throw new Error(`Conflicting platform transaction id for foundry/dataset-kernel/write-projections/${first.transaction?.transactionId}`);
      }
    };
    const duplicate = await appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView(
      conflictPersistence,
      writeProjection,
      options
    );

    assert.equal(first.alreadyAppended, undefined);
    assert.equal(duplicate.alreadyAppended, true);
    assert.equal(duplicate.transaction?.transactionId, first.transaction?.transactionId);
    assert.equal(duplicate.receipt?.status, "already_published");
    assert.equal(duplicate.receipt?.ledgerTransactionId, first.transaction?.transactionId);
    assert.equal(duplicate.activeView?.transactionId, "global-search-snapshot-once");
    assert.deepEqual(duplicate.activeView, first.activeView);
  });

  it("derives ledger timestamps from the DatasetKernel projection", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-snapshot-timestamp",
      generatedAt: "2026-06-23T05:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "doc-timestamp",
      id: "doc-timestamp",
      kind: "resource",
      title: "Quality catalog",
      context: "Inspection",
      text: "Quality catalog Inspection"
    }], {
      generatedAt: "2026-06-23T05:00:01.000Z"
    });
    assert.ok(writeProjection);
    const appended = await appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(
      persistence,
      writeProjection,
      {
        namespace: "foundry",
        actor: "worker-one"
      }
    );
    const activeViewInventory = await listPlatformDatasetKernelActiveViewInventory(persistence, {
      namespace: "foundry",
      datasetId: "global-search"
    });
    const committedAt = writeProjection.transactions[0]?.committedAt;

    assert.equal(appended.transaction?.createdAt, committedAt);
    assert.equal(activeViewInventory[0]?.updatedAt, writeProjection.activeView.generatedAt);
  });
});
