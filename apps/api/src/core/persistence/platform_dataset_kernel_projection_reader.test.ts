import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelActiveView,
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
import {
  readPlatformDatasetKernelDatasetActiveView
} from "./platform_dataset_kernel_projection_reader.js";
import {
  publishPlatformDatasetKernelProjection
} from "./platform_dataset_kernel_projection_writer.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel projection reader", () => {
  it("proves a governed active view across persistence pages independently of the lookup limit", async () => {
    const persistence = createMemoryPlatformPersistence();
    const documentCount = 1_001;
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-reader-paged-proof",
      generatedAt: "2026-06-23T05:00:00.000Z",
      documentCount
    }, Array.from({ length: documentCount }, (_, index) => ({
      documentId: `reader-paged-doc-${index + 1}`,
      id: `reader-paged-doc-${index + 1}`,
      kind: `resource-${index + 1}`,
      title: `Reader paged document ${index + 1}`,
      context: "Storage kernel",
      text: `Reader paged document ${index + 1} Storage kernel`
    })), {
      generatedAt: "2026-06-23T05:00:01.000Z"
    });
    assert.ok(writeProjection);
    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "reader-paged-proof-test"
    });

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", limit: 1 }
    );

    assert.equal(read.status, "ready");
    assert.equal(read.activeView?.rowCount, documentCount);
    assert.equal(read.rowEvents?.length, documentCount);
  });

  it("reads a governed active view through the projection ledger transaction join", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-reader-snapshot",
      generatedAt: "2026-06-23T06:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "reader-doc",
      id: "reader-doc",
      kind: "resource",
      title: "Reader document",
      context: "Storage kernel",
      text: "Reader document Storage kernel"
    }], {
      generatedAt: "2026-06-23T06:00:01.000Z"
    });
    assert.ok(writeProjection);

    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "reader-test"
    });

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-reader-snapshot" }
    );

    assert.equal(read.status, "ready");
    assert.equal(read.activeView?.transactionId, "global-search-reader-snapshot");
    assert.equal(read.provider, "global_search");
    assert.equal(read.ledgerTransactionId, "dataset-kernel:global_search:global-search-reader-snapshot");
    assert.equal(read.datasetTransaction?.transactionId, "global-search-reader-snapshot");
    assert.equal(read.schemaGovernance?.schemaDigest, writeProjection?.schemaGovernance?.schemaDigest);
    assert.deepEqual(read.lineage?.downstream.map((item) => item.datasetId), ["global-search"]);
    assert.deepEqual(read.rowEvents?.map((event) => event.eventId), [
      "global-search:global-search-reader-snapshot:document-kind:resource:document"
    ]);

    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });
    assert.equal(inventory.publishInventory.status, "ready");
    assert.equal(inventory.publishInventory.readyCount, 1);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "ready");
    assert.equal(inventory.publishInventory.items[0]?.readPlanAction, "serve_current_view");
    assert.deepEqual(inventory.publishInventory.repairIntents, []);
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, []);
  });

  it("returns a typed missing-active-view status when no governed view exists", async () => {
    const persistence = createMemoryPlatformPersistence();

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "missing-dataset" },
      { namespace: "foundry" }
    );

    assert.equal(read.kind, "platform_dataset_kernel_governed_active_view_read");
    assert.equal(read.status, "missing_active_view");
    assert.equal(read.activeView, undefined);
    assert.equal(read.schemaGovernance, undefined);
    assert.equal(read.lineage, undefined);
  });

  it("reads dataset active views with the full DatasetRef scope", async () => {
    const persistence = createMemoryPlatformPersistence();
    const generatedAt = "2026-06-25T02:00:00.000Z";
    const activeViews = [{
      dataset: {
        datasetId: "scoped-dataset",
        projectId: "project-a",
        resourceId: "resource-decoy",
        resourceType: "ontology",
        objectTypeId: "customer"
      },
      rowCount: 17,
      transactionId: "tx-resource-decoy"
    }, {
      dataset: {
        datasetId: "scoped-dataset",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "mirror",
        objectTypeId: "customer"
      },
      rowCount: 19,
      transactionId: "tx-type-decoy"
    }, {
      dataset: {
        datasetId: "scoped-dataset",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "ontology",
        objectTypeId: "account"
      },
      rowCount: 23,
      transactionId: "tx-object-decoy"
    }, {
      dataset: {
        datasetId: "scoped-dataset",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "ontology",
        objectTypeId: "customer"
      },
      rowCount: 2,
      transactionId: "tx-target"
    }].map((view) =>
      platformDatasetKernelActiveView({
        ...view,
        viewId: "current",
        generatedAt
      })
    );

    await persistence.writeBatch(activeViews.map((activeView) => ({
      kind: "record.upsert" as const,
      record: {
        namespace: "foundry",
        area: "dataset-kernel",
        recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
        recordId: activeView.recordId ?? activeView.viewId,
        payload: activeView,
        createdAt: generatedAt,
        updatedAt: generatedAt
      }
    })));

    const read = await readPlatformDatasetKernelDatasetActiveView(
      persistence,
      {
        datasetId: "scoped-dataset",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "ontology",
        objectTypeId: "customer"
      },
      { namespace: "foundry" }
    );

    assert.equal(read?.transactionId, "tx-target");
    assert.equal(read?.rowCount, 2);
  });

  it("marks publish inventory attention when ledger payload lacks governed primitive proof", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-ledger-only",
      generatedAt: "2026-06-23T06:10:00.000Z",
      documentCount: 1
    }, [{
      documentId: "ledger-only-doc",
      id: "ledger-only-doc",
      kind: "resource",
      title: "Ledger only document",
      context: "Storage kernel",
      text: "Ledger only document Storage kernel"
    }], {
      generatedAt: "2026-06-23T06:10:01.000Z"
    });
    assert.ok(writeProjection);
    const transaction = writeProjection.transactions[0];
    assert.ok(transaction);
    await persistence.writeBatch([{
      kind: "transaction.append",
      transaction: {
        namespace: "foundry",
        area: "dataset-kernel",
        stream: "write-projections",
        transactionId: `dataset-kernel:${writeProjection.projectionPlan.provider}:${transaction.transactionId}`,
        transactionType: "SNAPSHOT",
        subjectId: `${writeProjection.projectionPlan.provider}:${transaction.dataset.datasetId}`,
        createdAt: transaction.committedAt,
        createdBy: "ledger-only-test",
        payload: {
          kind: "platform_dataset_kernel_write_projection_ledger_entry",
          provider: writeProjection.projectionPlan.provider,
          projectionStatus: writeProjection.projectionPlan.status,
          blockers: writeProjection.projectionPlan.blockers,
          dataset: transaction.dataset,
          transaction,
          activeView: writeProjection.activeView,
          lineage: writeProjection.lineage,
          rowEventCount: writeProjection.rowEvents.length,
          writeProjection
        }
      }
    }]);

    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(inventory.publishInventory.status, "attention");
    assert.equal(inventory.publishInventory.readyCount, 0);
    assert.equal(inventory.publishInventory.attentionCount, 1);
    assert.equal(inventory.publishInventory.missingActiveViewCount, 1);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "missing_active_view");
    assert.equal(`${inventory.publishInventory.items[0]?.readPlanAction}:${inventory.publishInventory.items[0]?.readPlanFailedProofStep}:${inventory.publishInventory.readPlanFailedProofStepCounts.active_view}`, "refresh_materialization:active_view:1");
    assert.equal(inventory.publishInventory.repairIntents[0]?.action, "refresh_materialization");
    assert.equal(`${inventory.publishInventory.repairIntents[0]?.target}:${inventory.publishInventory.repairIntents[0]?.readPlanFailedProofStep}`, "materialization:active_view");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["active_view_missing"]);
    assert.equal(inventory.publishInventory.items[0]?.activeView, undefined);
  });

  it("computes governed publish repair state from all ledger pages while limiting returned samples", async () => {
    const persistence = createMemoryPlatformPersistence();

    for (let index = 0; index < 25; index += 1) {
      const sequence = String(index).padStart(2, "0");
      const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
        snapshotId: `global-search-ledger-hidden-${sequence}`,
        generatedAt: `2026-06-23T06:${sequence}:00.000Z`,
        documentCount: 1
      }, [{
        documentId: `ledger-hidden-doc-${sequence}`,
        id: `ledger-hidden-doc-${sequence}`,
        kind: "resource",
        title: `Ledger hidden document ${sequence}`,
        context: "Storage kernel",
        text: `Ledger hidden document ${sequence} Storage kernel`
      }], {
        generatedAt: `2026-06-23T06:${sequence}:01.000Z`
      });
      assert.ok(writeProjection);
      await persistence.writeBatch(
        platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
          namespace: "foundry",
          actor: "ledger-hidden-test"
        }).filter((operation) => operation.kind === "transaction.append")
      );
    }

    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry",
      publishLimit: 5
    });

    assert.equal(inventory.publishInventory.status, "attention");
    assert.equal(inventory.publishInventory.itemCount, 25);
    assert.equal(inventory.publishInventory.attentionCount, 25);
    assert.equal(inventory.publishInventory.missingActiveViewCount, 25);
    assert.equal(inventory.publishInventory.repairIntentCount, 25);
    assert.equal(inventory.publishInventory.readPlanActionCounts.refresh_materialization, 25);
    assert.equal(inventory.publishInventory.items.length, 5);
    assert.deepEqual(inventory.publishInventory.items.map((item) => item.transactionId), [
      "global-search-ledger-hidden-00",
      "global-search-ledger-hidden-01",
      "global-search-ledger-hidden-02",
      "global-search-ledger-hidden-03",
      "global-search-ledger-hidden-04"
    ]);
    assert.ok(inventory.publishInventory.repairIntents.some((intent) =>
      intent.transactionId === "global-search-ledger-hidden-24"
    ));
  });

  it("marks governed reads attention when schema governance primitive is missing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-missing-schema-primitive",
      generatedAt: "2026-06-23T06:20:00.000Z",
      documentCount: 1
    }, [{
      documentId: "missing-schema-doc",
      id: "missing-schema-doc",
      kind: "resource",
      title: "Missing schema document",
      context: "Storage kernel",
      text: "Missing schema document Storage kernel"
    }], {
      generatedAt: "2026-06-23T06:20:01.000Z"
    });
    assert.ok(writeProjection);
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
        namespace: "foundry",
        actor: "missing-schema-test"
      }).filter((operation) =>
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.schema_governance"
      )
    );

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-missing-schema-primitive" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "missing_schema_governance");
    assert.equal(read.schemaGovernance, undefined);
    assert.equal(read.lineage, undefined);
    assert.equal(inventory.publishInventory.status, "attention");
    assert.equal(inventory.publishInventory.readyCount, 0);
    assert.equal(inventory.publishInventory.missingActiveViewCount, 0);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "missing_schema_governance");
    assert.equal(`${inventory.publishInventory.items[0]?.readPlanAction}:${inventory.publishInventory.items[0]?.readPlanFailedProofStep}:${inventory.publishInventory.readPlanFailedProofStepCounts.schema_governance}`, "repair_governance:schema_governance:1");
    assert.equal(inventory.publishInventory.repairIntentCount, 1);
    assert.equal(inventory.publishInventory.repairIntents[0]?.action, "repair_governance");
    assert.equal(`${inventory.publishInventory.repairIntents[0]?.target}:${inventory.publishInventory.repairIntents[0]?.readPlanFailedProofStep}`, "governance:schema_governance");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_missing_schema_governance"]);
    assert.equal(inventory.publishInventory.items[0]?.activeView?.transactionId, "global-search-missing-schema-primitive");
  });

  it("marks governed reads attention when schema governance primitive identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-identity-mismatch",
      generatedAt: "2026-06-24T01:24:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-identity-mismatch-doc",
      id: "schema-identity-mismatch-doc",
      kind: "resource",
      title: "Schema identity mismatch document",
      context: "Storage kernel",
      text: "Schema identity mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:24:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-identity-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.schema_governance"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            tableId: "platform_storage_kernel.primitive.active_view"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-identity-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_governance_identity_mismatch");
    assert.equal(read.schemaGovernance?.tableId, "platform_storage_kernel.primitive.active_view");
    assert.equal(read.lineage, undefined);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_governance_identity_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_schema_governance_identity_mismatch"]
    );
  });

  it("marks governed reads attention when lineage contract primitive identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-lineage-identity-mismatch",
      generatedAt: "2026-06-24T01:36:00.000Z",
      documentCount: 1
    }, [{
      documentId: "lineage-identity-mismatch-doc",
      id: "lineage-identity-mismatch-doc",
      kind: "resource",
      title: "Lineage identity mismatch document",
      context: "Storage kernel",
      text: "Lineage identity mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:36:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "lineage-identity-mismatch-test"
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
            tableId: "platform_storage_kernel.primitive.active_view"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-lineage-identity-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "lineage_contract_identity_mismatch");
    assert.equal(read.lineage?.tableId, "platform_storage_kernel.primitive.active_view");
    assert.equal(read.rowEvents, undefined);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "lineage_contract_identity_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_lineage_contract_identity_mismatch"]
    );
  });

  it("marks governed reads attention when row-event primitives are missing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-missing-row-events",
      generatedAt: "2026-06-23T06:30:00.000Z",
      documentCount: 1
    }, [{
      documentId: "missing-row-event-doc",
      id: "missing-row-event-doc",
      kind: "resource",
      title: "Missing row event document",
      context: "Storage kernel",
      text: "Missing row event document Storage kernel"
    }], {
      generatedAt: "2026-06-23T06:30:01.000Z"
    });
    assert.ok(writeProjection);
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
        namespace: "foundry",
        actor: "missing-row-event-test"
      }).filter((operation) =>
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      )
    );

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-missing-row-events" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "missing_row_events");
    assert.deepEqual(read.rowEvents, undefined);
    assert.equal(inventory.publishInventory.status, "attention");
    assert.equal(inventory.publishInventory.readyCount, 0);
    assert.equal(inventory.publishInventory.missingActiveViewCount, 0);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "missing_row_events");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_missing_row_events"]);
    assert.equal(inventory.publishInventory.items[0]?.activeView?.transactionId, "global-search-missing-row-events");
  });

  it("marks governed reads attention when row-event primitive identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-identity-mismatch",
      generatedAt: "2026-06-24T01:48:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-identity-mismatch-doc",
      id: "row-event-identity-mismatch-doc",
      kind: "resource",
      title: "Row event identity mismatch document",
      context: "Storage kernel",
      text: "Row event identity mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T01:48:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-identity-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            tableId: "platform_storage_kernel.primitive.active_view"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-identity-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_identity_mismatch");
    assert.equal(read.rowEvents?.[0]?.tableId, "platform_storage_kernel.primitive.active_view");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_identity_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_identity_mismatch"]
    );
  });

  it("marks governed reads attention when row-event source identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-source-mismatch",
      generatedAt: "2026-06-24T02:36:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-source-mismatch-doc",
      id: "row-event-source-mismatch-doc",
      kind: "resource",
      title: "Row event source mismatch document",
      context: "Storage kernel",
      text: "Row event source mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T02:36:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-source-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      const payload = operation.record.payload as {
        source?: Record<string, unknown>;
      } & Record<string, unknown>;
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...payload,
            source: {
              ...payload.source,
              sourceId: ""
            },
            sourcePrimaryKey: ""
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-source-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_source_mismatch");
    assert.equal(read.rowEvents?.[0]?.source.sourceId, "");
    assert.equal(read.rowEvents?.[0]?.sourcePrimaryKey, "");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_source_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_source_mismatch"]
    );
  });

  it("marks governed reads attention when row-event payload shape is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-payload-mismatch",
      generatedAt: "2026-06-24T02:48:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-payload-mismatch-doc",
      id: "row-event-payload-mismatch-doc",
      kind: "resource",
      title: "Row event payload mismatch document",
      context: "Storage kernel",
      text: "Row event payload mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T02:48:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-payload-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            payload: []
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-payload-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_payload_mismatch");
    assert.deepEqual(read.rowEvents?.[0]?.payload, []);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_payload_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_payload_mismatch"]
    );
  });

  it("marks governed reads attention when row-event operation is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-operation-mismatch",
      generatedAt: "2026-06-24T03:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-operation-mismatch-doc",
      id: "row-event-operation-mismatch-doc",
      kind: "resource",
      title: "Row event operation mismatch document",
      context: "Storage kernel",
      text: "Row event operation mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:00:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-operation-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            operation: "replace"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-operation-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_operation_mismatch");
    assert.equal(read.rowEvents?.[0]?.operation, "replace");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_operation_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_operation_mismatch"]
    );
  });

  it("marks governed reads attention when row-event schema governance identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-schema-governance-mismatch",
      generatedAt: "2026-06-24T03:06:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-schema-governance-mismatch-doc",
      id: "row-event-schema-governance-mismatch-doc",
      kind: "resource",
      title: "Row event schema governance mismatch document",
      context: "Storage kernel",
      text: "Row event schema governance mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:06:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-schema-governance-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      const payload = operation.record.payload as {
        schemaGovernance?: Record<string, unknown>;
      } & Record<string, unknown>;
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...payload,
            schemaGovernance: {
              ...payload.schemaGovernance,
              tableId: "platform_storage_kernel.primitive.active_view"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-schema-governance-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_schema_governance_mismatch");
    assert.equal(read.rowEvents?.[0]?.schemaGovernance?.schemaDigest, read.schemaGovernance?.schemaDigest);
    assert.equal(
      read.rowEvents?.[0]?.schemaGovernance?.tableId,
      "platform_storage_kernel.primitive.active_view"
    );
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_schema_governance_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_schema_governance_mismatch"]
    );
  });

  it("marks governed reads attention when row-event content digest is missing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-content-mismatch",
      generatedAt: "2026-06-24T02:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-content-mismatch-doc",
      id: "row-event-content-mismatch-doc",
      kind: "resource",
      title: "Row event content mismatch document",
      context: "Storage kernel",
      text: "Row event content mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T02:00:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-content-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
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
      { namespace: "foundry", transactionId: "global-search-row-event-content-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_content_digest_mismatch");
    assert.equal(read.rowEvents?.[0]?.contentDigest, "");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_content_digest_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_content_digest_mismatch"]
    );
  });

  it("marks governed reads attention when row-event keys are duplicated", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-key-mismatch",
      generatedAt: "2026-06-24T02:12:00.000Z",
      documentCount: 2
    }, [{
      documentId: "row-event-key-mismatch-doc-one",
      id: "row-event-key-mismatch-doc-one",
      kind: "resource",
      title: "Row event key mismatch one",
      context: "Storage kernel",
      text: "Row event key mismatch one Storage kernel"
    }, {
      documentId: "row-event-key-mismatch-doc-two",
      id: "row-event-key-mismatch-doc-two",
      kind: "resource-two",
      title: "Row event key mismatch two",
      context: "Storage kernel",
      text: "Row event key mismatch two Storage kernel"
    }], {
      generatedAt: "2026-06-24T02:12:01.000Z"
    });
    assert.ok(writeProjection);
    let rowEventIndex = 0;
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-key-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      rowEventIndex += 1;
      if (rowEventIndex !== 2) return operation;
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            rowId: writeProjection.rowEvents[0]!.rowId,
            sourcePrimaryKey: writeProjection.rowEvents[0]!.sourcePrimaryKey
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-key-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_key_mismatch");
    assert.deepEqual(read.rowEvents?.map((event) => event.rowId), [
      writeProjection.rowEvents[0]!.rowId,
      writeProjection.rowEvents[0]!.rowId
    ]);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_key_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_key_mismatch"]
    );
  });

  it("marks governed reads attention when row-event temporal cursor is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-event-temporal-mismatch",
      generatedAt: "2026-06-24T02:24:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-event-temporal-mismatch-doc",
      id: "row-event-temporal-mismatch-doc",
      kind: "resource",
      title: "Row event temporal mismatch document",
      context: "Storage kernel",
      text: "Row event temporal mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T02:24:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "row-event-temporal-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.row_event"
      ) {
        return operation;
      }
      return {
        ...operation,
        record: {
          ...operation.record,
          payload: {
            ...(operation.record.payload as Record<string, unknown>),
            committedAt: "2026-06-24T02:24:02.000Z"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-row-event-temporal-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "row_event_temporal_mismatch");
    assert.equal(read.rowEvents?.[0]?.committedAt, "2026-06-24T02:24:02.000Z");
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "row_event_temporal_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_row_event_temporal_mismatch"]
    );
  });

});
