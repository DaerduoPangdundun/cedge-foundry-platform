import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "./platform_dataset_kernel_commit_gateway.js";
import {
  listPlatformDatasetKernelProjectionTestEntries
} from "./platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

describe("platform dataset kernel commit gateway", () => {
  it("commits product writes and DatasetKernel projection publish through one batch", async () => {
    const persistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const gatewayPersistence = {
      ...persistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
        batches.push(operations);
        await persistence.writeBatch(operations);
      }
    } satisfies PlatformPersistenceService;
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "commit-gateway-snapshot",
      generatedAt: "2026-06-24T10:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "commit-gateway-doc",
      id: "commit-gateway-doc",
      kind: "resource",
      title: "Commit gateway document",
      context: "Storage kernel",
      text: "Commit gateway document"
    }], {
      generatedAt: "2026-06-24T10:00:01.000Z"
    });
    assert.ok(writeProjection);

    const result = await commitPlatformDatasetKernelProjectionWriteBatch(
      gatewayPersistence,
      [{
        kind: "event.append",
        event: {
          namespace: "foundry",
          area: "dataset-kernel-gateway-test",
          eventType: "product.write",
          recordId: "commit-gateway-doc",
          payload: { ok: true }
        }
      }],
      writeProjection,
      { namespace: "foundry" }
    );

    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });

    assert.equal(batches.length, 1);
    assert.equal(batches[0]?.[0]?.kind, "event.append");
    assert.equal(result.receipt?.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(result.activeView?.dataset.datasetId, "global-search");
    assert.equal(entries.length, 1);
  });

  it("returns already-published receipts without rewriting product operations", async () => {
    const persistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const gatewayPersistence = {
      ...persistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
        batches.push(operations);
        await persistence.writeBatch(operations);
      }
    } satisfies PlatformPersistenceService;
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "commit-gateway-existing-snapshot",
      generatedAt: "2026-06-24T11:00:00.000Z",
      documentCount: 0
    }, [], {
      generatedAt: "2026-06-24T11:00:01.000Z"
    });
    assert.ok(writeProjection);

    const published = await commitPlatformDatasetKernelProjectionWriteBatch(
      gatewayPersistence,
      [],
      writeProjection,
      { namespace: "foundry" }
    );
    assert.ok(published.activeView);

    const alreadyPublished = await commitPlatformDatasetKernelProjectionWriteBatch(
      gatewayPersistence,
      [{
        kind: "event.append",
        event: {
          namespace: "foundry",
          area: "dataset-kernel-gateway-test",
          eventType: "product.write",
          recordId: "should-not-write",
          payload: { ok: false }
        }
      }],
      writeProjection,
      {
        namespace: "foundry",
        alreadyPublishedActiveView: published.activeView
      }
    );

    assert.equal(batches.length, 1);
    assert.equal(alreadyPublished.receipt?.status, "already_published");
    assert.equal(alreadyPublished.activeView?.transactionId, published.activeView.transactionId);
  });

  it("rejects commit-gateway writes without a DatasetKernel projection", async () => {
    const persistence = createMemoryPlatformPersistence();

    await assert.rejects(
      () => commitPlatformDatasetKernelProjectionWriteBatch(
        persistence,
        [{
          kind: "event.append",
          event: {
            namespace: "foundry",
            area: "dataset-kernel-gateway-test",
            eventType: "product.write",
            recordId: "missing-projection",
            payload: { ok: false }
          }
        }],
        undefined as never,
        { namespace: "foundry" }
      ),
      /DatasetKernel projection publish blocked/
    );
  });
});
