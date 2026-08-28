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

describe("platform dataset kernel projection reader schema proof", () => {
  it("marks governed reads attention when active-view schema digest does not match governance", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-digest-mismatch",
      generatedAt: "2026-06-23T06:50:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-mismatch-doc",
      id: "schema-mismatch-doc",
      kind: "resource",
      title: "Schema mismatch document",
      context: "Storage kernel",
      text: "Schema mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-23T06:50:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-digest-mismatch-test"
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
            schemaDigest: "stale-schema-digest"
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-digest-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_digest_mismatch");
    assert.equal(read.activeView?.schemaDigest, "stale-schema-digest");
    assert.notEqual(read.schemaGovernance?.schemaDigest, read.activeView?.schemaDigest);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_digest_mismatch");
    assert.deepEqual(inventory.publishInventory.items[0]?.attentionReasons, ["governed_schema_digest_mismatch"]);
  });

  it("marks governed reads attention when schema field fingerprints do not close", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-fingerprint-mismatch",
      generatedAt: "2026-06-24T03:18:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-fingerprint-mismatch-doc",
      id: "schema-fingerprint-mismatch-doc",
      kind: "resource",
      title: "Schema fingerprint mismatch document",
      context: "Storage kernel",
      text: "Schema fingerprint mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:18:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-fingerprint-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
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
              fieldFingerprint: "stale-field-fingerprint"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-fingerprint-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_fingerprint_mismatch");
    assert.equal(read.datasetTransaction?.schemaGovernance?.schemaDigest, read.schemaGovernance?.schemaDigest);
    assert.equal(read.datasetTransaction?.schemaGovernance?.fieldFingerprint, "stale-field-fingerprint");
    assert.notEqual(
      read.datasetTransaction?.schemaGovernance?.fieldFingerprint,
      read.schemaGovernance?.fieldFingerprint
    );
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_fingerprint_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_schema_fingerprint_mismatch"]
    );
  });

  it("marks governed reads attention when schema versions do not close", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-version-mismatch",
      generatedAt: "2026-06-24T03:24:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-version-mismatch-doc",
      id: "schema-version-mismatch-doc",
      kind: "resource",
      title: "Schema version mismatch document",
      context: "Storage kernel",
      text: "Schema version mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:24:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-version-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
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
              schemaVersion: "global-search.documents.v0"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-version-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_version_mismatch");
    assert.equal(read.datasetTransaction?.schemaGovernance?.schemaDigest, read.schemaGovernance?.schemaDigest);
    assert.equal(
      read.datasetTransaction?.schemaGovernance?.fieldFingerprint,
      read.schemaGovernance?.fieldFingerprint
    );
    assert.equal(read.datasetTransaction?.schemaGovernance?.schemaVersion, "global-search.documents.v0");
    assert.notEqual(
      read.datasetTransaction?.schemaGovernance?.schemaVersion,
      read.schemaGovernance?.schemaVersion
    );
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_version_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_schema_version_mismatch"]
    );
  });

  it("marks governed reads attention when schema review states do not close", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-review-state-mismatch",
      generatedAt: "2026-06-24T03:30:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-review-state-mismatch-doc",
      id: "schema-review-state-mismatch-doc",
      kind: "resource",
      title: "Schema review state mismatch document",
      context: "Storage kernel",
      text: "Schema review state mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:30:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-review-state-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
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
              reviewState: "global_search_schema_review_pending"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-review-state-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_review_state_mismatch");
    assert.equal(read.datasetTransaction?.schemaGovernance?.schemaVersion, read.schemaGovernance?.schemaVersion);
    assert.equal(
      read.datasetTransaction?.schemaGovernance?.fieldFingerprint,
      read.schemaGovernance?.fieldFingerprint
    );
    assert.equal(read.datasetTransaction?.schemaGovernance?.reviewState, "global_search_schema_review_pending");
    assert.notEqual(
      read.datasetTransaction?.schemaGovernance?.reviewState,
      read.schemaGovernance?.reviewState
    );
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_review_state_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_schema_review_state_mismatch"]
    );
  });

  it("marks governed reads attention when schema change statuses do not close", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-change-status-mismatch",
      generatedAt: "2026-06-24T03:36:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-change-status-mismatch-doc",
      id: "schema-change-status-mismatch-doc",
      kind: "resource",
      title: "Schema change status mismatch document",
      context: "Storage kernel",
      text: "Schema change status mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:36:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-change-status-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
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
              changeStatus: "changed"
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-change-status-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_change_status_mismatch");
    assert.equal(read.datasetTransaction?.schemaGovernance?.schemaVersion, read.schemaGovernance?.schemaVersion);
    assert.equal(
      read.datasetTransaction?.schemaGovernance?.fieldFingerprint,
      read.schemaGovernance?.fieldFingerprint
    );
    assert.equal(read.datasetTransaction?.schemaGovernance?.changeStatus, "changed");
    assert.notEqual(
      read.datasetTransaction?.schemaGovernance?.changeStatus,
      read.schemaGovernance?.changeStatus
    );
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_change_status_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_schema_change_status_mismatch"]
    );
  });

  it("marks governed reads attention when schema evidence does not close", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-schema-evidence-mismatch",
      generatedAt: "2026-06-24T03:42:00.000Z",
      documentCount: 1
    }, [{
      documentId: "schema-evidence-mismatch-doc",
      id: "schema-evidence-mismatch-doc",
      kind: "resource",
      title: "Schema evidence mismatch document",
      context: "Storage kernel",
      text: "Schema evidence mismatch document Storage kernel"
    }], {
      generatedAt: "2026-06-24T03:42:01.000Z"
    });
    assert.ok(writeProjection);
    const operations = platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
      namespace: "foundry",
      actor: "schema-evidence-mismatch-test"
    }).map((operation) => {
      if (
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.dataset_transaction"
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
              evidence: []
            }
          }
        }
      };
    });
    await persistence.writeBatch(operations);

    const read = await readPlatformDatasetKernelGovernedDatasetActiveView(
      persistence,
      { datasetId: "global-search" },
      { namespace: "foundry", transactionId: "global-search-schema-evidence-mismatch" }
    );
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace: "foundry"
    });

    assert.equal(read.status, "schema_evidence_mismatch");
    assert.equal(read.datasetTransaction?.schemaGovernance?.schemaVersion, read.schemaGovernance?.schemaVersion);
    assert.equal(
      read.datasetTransaction?.schemaGovernance?.fieldFingerprint,
      read.schemaGovernance?.fieldFingerprint
    );
    assert.deepEqual(read.datasetTransaction?.schemaGovernance?.evidence, []);
    assert.ok((read.schemaGovernance?.evidence.length ?? 0) > 0);
    assert.equal(inventory.publishInventory.items[0]?.governedStatus, "schema_evidence_mismatch");
    assert.deepEqual(
      inventory.publishInventory.items[0]?.attentionReasons,
      ["governed_schema_evidence_mismatch"]
    );
  });

});
