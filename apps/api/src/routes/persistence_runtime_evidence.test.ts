import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../core/persistence/platform_dataset_kernel_projection_test_support.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "../core/persistence/platform_dataset_kernel_projection_write_operations.js";
import {
  createPlatformMaterializationWorkerService
} from "../core/persistence/platform_materialization_worker.js";
import type {
  PlatformMaterializationJobRecord
} from "../core/persistence/platform_materialization_persistence.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  type JsonObject,
  withDatasetKernelRepairReviewApi
} from "./persistence_dataset_kernel_repair_review_test_support.js";

const TENANT = { organizationId: "org-admin", spaceId: "space-admin" };

describe("persistence runtime evidence routes", () => {
  it("dispatches DatasetKernel repair intents through the HTTP route into materialization jobs and receipts", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = globalSearchProjection("route-dispatch-missing-active-view");
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
        namespace: "foundry-platform",
        actor: "route-runtime-evidence",
        ...TENANT
      }).filter((operation) =>
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view
      )
    );

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const response = await request("/api/runtime/persistence/dataset-kernel/repairs/dispatch", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          publishLimit: 5,
          repairReceiptLimit: 5
        }
      });
      const repairDispatchPlan = response.body.repairDispatchPlan as JsonObject;
      const execution = repairDispatchPlan.execution as JsonObject;
      const repairReceiptInventory = response.body.repairReceiptInventory as JsonObject;
      const jobs = await persistence.materializations?.listMaterializationJobs("foundry-platform", TENANT);

      assert.equal(response.status, 202);
      assert.equal(response.body.kind, "platform_dataset_kernel_repair_dispatch_result");
      assert.equal(repairDispatchPlan.kind, "platform_dataset_kernel_repair_dispatch_plan");
      assert.deepEqual([
        repairDispatchPlan.queuedCount,
        repairDispatchPlan.manualReviewCount
      ], [1, 0]);
      assert.deepEqual([
        execution.materializationQueuedCount,
        execution.manualReviewCount
      ], [1, 0]);
      assert.equal(repairReceiptInventory.materializationQueuedCount, 1);
      assert.equal(jobs?.[0]?.kind, "global_search_rebuild");
      assert.equal(jobs?.[0]?.materializationId, "dataset-kernel:global_search:global-search");
      assert.deepEqual(jobs?.[0]?.diagnostics, ["active_view_missing"]);
    });
  });

  it("runs a materialization worker through the HTTP route and publishes DatasetKernel projection evidence", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob(
      "foundry-platform",
      materializationJob("route-worker-global-search"),
      TENANT
    );
    const writeProjection = globalSearchProjection("route-worker-global-search");
    const materializationWorker = createPlatformMaterializationWorkerService(persistence, {
      global_search_rebuild: async () => ({
        output: { kind: "projection", snapshotId: "route-worker-global-search" },
        writeProjection,
        progress: { phase: "succeeded", current: 1, total: 1 }
      })
    });

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const response = await request("/api/runtime/persistence/materializations/worker/run", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          workerId: "route-materialization-worker",
          kinds: ["global_search_rebuild"]
        }
      });
      const job = response.body.job as JsonObject;
      const publishReceipt = response.body.publishReceipt as JsonObject;
      const activeView = response.body.activeView as JsonObject;
      const kernelRead = response.body.kernelRead as JsonObject;
      const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
        namespace: "foundry-platform",
        ...TENANT
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_materialization_worker_run");
      assert.equal(response.body.status, "completed");
      assert.equal(job.status, "succeeded");
      assert.equal(job.workerId, "route-materialization-worker");
      assert.equal(publishReceipt.status, "published");
      assert.equal(publishReceipt.transactionId, "route-worker-global-search");
      assert.equal(activeView.transactionId, "route-worker-global-search");
      assert.deepEqual([kernelRead.status, kernelRead.recommendedAction], ["ready", "serve_current_view"]);
      assert.equal(entries.length, 1);
      assert.equal(entries[0]?.transactionId, "dataset-kernel:global_search:route-worker-global-search");
    }, { materializationWorker });
  });

  it("dispatches a repair intent and consumes the queued job through the materialization worker route", async () => {
    const persistence = createMemoryPlatformPersistence();
    const staleProjection = globalSearchProjection("route-e2e-missing-active-view");
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(staleProjection, {
        namespace: "foundry-platform",
        actor: "route-runtime-e2e",
        ...TENANT
      }).filter((operation) =>
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view
      )
    );
    const repairedProjection = globalSearchProjection("route-e2e-repaired-active-view");
    let consumedJob: PlatformMaterializationJobRecord | undefined;
    const materializationWorker = createPlatformMaterializationWorkerService(persistence, {
      global_search_rebuild: async (job) => {
        consumedJob = job;
        return {
          output: { kind: "projection", snapshotId: "route-e2e-repaired-active-view" },
          writeProjection: repairedProjection,
          inputSnapshotId: job.inputSnapshotId,
          progress: { phase: "succeeded", current: 1, total: 1 }
        };
      }
    });

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const dispatchResponse = await request("/api/runtime/persistence/dataset-kernel/repairs/dispatch", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          publishLimit: 5,
          repairReceiptLimit: 5
        }
      });
      const dispatchPlan = dispatchResponse.body.repairDispatchPlan as JsonObject;
      const dispatches = dispatchPlan.dispatches as JsonObject[];
      const materializationJob = dispatches[0]?.materializationJob as JsonObject;

      assert.equal(dispatchResponse.status, 202);
      assert.equal(dispatchPlan.queuedCount, 1);
      assert.equal(materializationJob.jobId, "dataset-kernel-repair:dataset-kernel:global_search:route-e2e-missing-active-view:refresh_materialization");
      assert.equal(materializationJob.inputSnapshotId, "route-e2e-missing-active-view");

      const workerResponse = await request("/api/runtime/persistence/materializations/worker/run", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          workerId: "route-e2e-materialization-worker",
          kinds: ["global_search_rebuild"]
        }
      });
      const workerJob = workerResponse.body.job as JsonObject;
      const publishReceipt = workerResponse.body.publishReceipt as JsonObject;
      const kernelRead = workerResponse.body.kernelRead as JsonObject;
      const receiptInventoryResponse = await request(
        "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&publishLimit=5&repairReceiptLimit=5"
      );
      const repairReceiptInventory = receiptInventoryResponse.body.repairReceiptInventory as JsonObject;
      const projectionEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
        namespace: "foundry-platform",
        ...TENANT
      });
      const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        namespace: "foundry-platform",
        datasetId: "global-search",
        limit: 10,
        ...TENANT
      });

      assert.equal(workerResponse.status, 200);
      assert.equal(workerJob.jobId, materializationJob.jobId);
      assert.equal(workerJob.status, "succeeded");
      assert.equal(workerJob.inputSnapshotId, "route-e2e-missing-active-view");
      assert.equal(consumedJob?.jobId, materializationJob.jobId);
      assert.equal(consumedJob?.inputSnapshotId, "route-e2e-missing-active-view");
      assert.equal(publishReceipt.status, "published");
      assert.equal(publishReceipt.transactionId, "route-e2e-repaired-active-view");
      assert.deepEqual([kernelRead.status, kernelRead.recommendedAction], ["ready", "serve_current_view"]);
      assert.equal(receiptInventoryResponse.status, 200);
      assert.equal(repairReceiptInventory.materializationQueuedCount, 1);
      assert.deepEqual(projectionEntries.map((entry) => entry.transactionId).sort(), [
        "dataset-kernel:global_search:route-e2e-missing-active-view",
        "dataset-kernel:global_search:route-e2e-repaired-active-view"
      ]);
      assert.deepEqual(activeViews.map((record) => record.payload.transactionId), [
        "route-e2e-repaired-active-view"
      ]);
    }, { materializationWorker });
  });
});

function globalSearchProjection(snapshotId: string) {
  return platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId,
    generatedAt: "2026-06-27T10:00:00.000Z",
    documentCount: 1
  }, [{
    documentId: `${snapshotId}-doc`,
    id: `${snapshotId}-doc`,
    kind: "resource",
    title: "Runtime evidence document",
    context: "Platform storage",
    text: `Runtime evidence document ${snapshotId}`
  }], {
    generatedAt: "2026-06-27T10:00:01.000Z"
  });
}

function materializationJob(jobId: string): PlatformMaterializationJobRecord {
  return {
    jobId,
    materializationId: "global-search:all",
    kind: "global_search_rebuild",
    status: "queued",
    target: {
      kind: "global_search",
      projectionId: "global-search",
      stream: "global-search"
    },
    trigger: "manual",
    requestedAt: "2026-06-27T10:00:00.000Z",
    queuedAt: "2026-06-27T10:00:00.000Z",
    updatedAt: "2026-06-27T10:00:00.000Z",
    progress: { phase: "queued" }
  };
}
