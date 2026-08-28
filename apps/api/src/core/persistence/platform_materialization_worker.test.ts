import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import type { PlatformMaterializationJobRecord } from "./platform_materialization_persistence.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "./platform_dataset_kernel_projection_test_support.js";
import {
  publishPlatformDatasetKernelProjection
} from "./platform_dataset_kernel_projection_writer.js";
import { createPlatformMaterializationWorkerService } from "./platform_materialization_worker.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

const TENANT_A = { organizationId: "org-materialization-a", spaceId: "space-materialization-a" };
const TENANT_B = { organizationId: "org-materialization-b", spaceId: "space-materialization-b" };

describe("platform materialization worker", () => {
  it("claims a queued non-projection job, runs the registered handler, and writes terminal success", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-success", {
      materializationId: "object-export:one",
      kind: "object_export",
      target: {
        kind: "object_type",
        objectTypeId: "Part"
      }
    }));

    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_export: async () => ({
        output: { kind: "blob", blobRef: "blob://exports/parts.csv" },
        progress: { phase: "succeeded", current: 12, total: 12 },
        diagnostics: ["exported object rows"]
      })
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-20T00:01:00.000Z",
      kinds: ["object_export"]
    });
    const jobs = await persistence.materializations?.listMaterializationJobs("foundry", {
      status: "succeeded"
    });

    assert.equal(result.ok, true);
    assert.equal(result.status, "completed");
    assert.equal(result.job?.status, "succeeded");
    assert.equal(result.job?.workerId, "worker-one");
    assert.equal(result.job?.output?.blobRef, "blob://exports/parts.csv");
    assert.equal(result.writeProjection, undefined);
    assert.equal(result.publishReceipt, undefined);
    assert.equal(result.activeView, undefined);
    assert.deepEqual(jobs?.map((job) => job.jobId), ["job-success"]);
  });

  it("commits handler domain and historical-ledger operations atomically with terminal success", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-historical", {
      materializationId: "object-index-history:project-one:set-one",
      kind: "object_index_historical_replay",
      target: { kind: "object_set", objectSetId: "set-one", projectId: "project-one" }
    }));
    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_historical_replay: async () => ({
        output: { kind: "none", transactionId: "history-transaction-one", snapshotId: "snapshot-replay" },
        atomicOperations: [{
          kind: "event.append",
          event: {
            namespace: "foundry",
            area: "dataset-kernel",
            eventType: "dataset-kernel.historical-transaction.committed",
            recordId: "history-transaction-one",
            payload: { transactionId: "history-transaction-one" }
          }
        }]
      })
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-history",
      now: "2026-07-21T00:00:00.000Z",
      kinds: ["object_index_historical_replay"]
    });
    const events = await persistence.listEvents?.({ namespace: "foundry", area: "dataset-kernel" }) ?? [];
    assert.equal(result.status, "completed");
    assert.equal(result.job?.status, "succeeded");
    assert.equal(result.writeProjection, undefined);
    assert.equal(events[0]?.recordId, "history-transaction-one");
  });

  it("fails projection materializations that do not return a DatasetKernel write projection", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-missing-projection"));

    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_rebuild: async () => ({
        output: { kind: "projection", snapshotId: "object-index-snapshot-one" },
        progress: { phase: "succeeded", current: 12, total: 12 },
        diagnostics: ["rebuilt object index"]
      })
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-20T00:01:00.000Z",
      kinds: ["object_index_rebuild"]
    });
    const failed = await persistence.materializations?.listMaterializationJobs("foundry", {
      status: "failed"
    });
    const succeeded = await persistence.materializations?.listMaterializationJobs("foundry", {
      status: "succeeded"
    });
    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /must return a DatasetKernel write projection/);
    assert.deepEqual(failed?.map((job) => job.jobId), ["job-missing-projection"]);
    assert.deepEqual(succeeded, []);
    assert.equal(entries.length, 0);
  });

  it("persists handler write projections into the DatasetKernel projection ledger", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-projection", {
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }));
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

    const worker = createPlatformMaterializationWorkerService(persistence, {
      global_search_rebuild: async () => ({
        output: { kind: "projection", snapshotId: "global-search-snapshot-one" },
        writeProjection,
        atomicOperations: [{
          kind: "materialization-job.upsert",
          namespace: "foundry",
          job: materializationJob("job-projection-followup", {
            materializationId: "global-search:retention",
            kind: "global_search_compaction",
            target: {
              kind: "global_search",
              projectionId: "global-search",
              stream: "global-search"
            },
            trigger: "retention"
          })
        }],
        progress: { phase: "succeeded", current: 1, total: 1 }
      })
    });
    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-22T04:00:02.000Z",
      kinds: ["global_search_rebuild"]
    });
    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "foundry",
      datasetId: "global-search",
      transactionId: "global-search-snapshot-one",
      limit: 1
    });
    const followup = await persistence.materializations?.getMaterializationJob(
      "foundry",
      "job-projection-followup"
    );

    assert.equal(result.ok, true);
    assert.equal(result.status, "completed");
    assert.ok(result.writeProjection);
    assert.equal(result.writeProjection.activeView.transactionId, "global-search-snapshot-one");
    assert.deepEqual(result.activeView, activeViews[0]?.payload);
    const kernelRead = result.kernelRead;
    assert.ok(kernelRead);
    assert.equal(kernelRead.kind, "platform_materialization_dataset_kernel_read_diagnostic");
    assert.equal(kernelRead.status, "ready");
    assert.equal(kernelRead.recommendedAction, "serve_current_view");
    assert.equal(kernelRead.activeViewTransactionId, "global-search-snapshot-one");
    assert.equal(kernelRead.ledgerTransactionId, "dataset-kernel:global_search:global-search-snapshot-one");
    assert.equal(result.publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(result.publishReceipt.status, "published");
    assert.equal(result.publishReceipt.provider, "global_search");
    assert.equal(result.publishReceipt.transactionId, "global-search-snapshot-one");
    assert.equal(result.publishReceipt.ledgerTransactionId, "dataset-kernel:global_search:global-search-snapshot-one");
    assert.equal(result.publishReceipt.rowEventCount, 1);
    const receiptActiveView = result.publishReceipt.activeView;
    assert.ok(receiptActiveView);
    assert.equal(receiptActiveView.transactionId, "global-search-snapshot-one");
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.createdBy, "worker-one");
    assert.equal(entries[0]?.transactionId, "dataset-kernel:global_search:global-search-snapshot-one");
    assert.equal(entries[0]?.payload.provider, "global_search");
    assert.equal(entries[0]?.payload.rowEventCount, 1);
    assert.equal(followup?.status, "queued");
    assert.equal(followup?.kind, "global_search_compaction");
  });

  it("keeps materialized DatasetKernel projections isolated by worker tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-tenant-a", {
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }), TENANT_A);
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-tenant-b", {
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }), TENANT_B);

    const worker = createPlatformMaterializationWorkerService(persistence, {
      global_search_rebuild: async (job) => {
        const snapshotId = job.jobId === "job-tenant-a"
          ? "global-search-tenant-a"
          : "global-search-tenant-b";
        return {
          output: { kind: "projection", snapshotId },
          writeProjection: globalSearchProjection(snapshotId),
          progress: { phase: "succeeded", current: 1, total: 1 }
        };
      }
    });

    const tenantAResult = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-22T04:10:00.000Z",
      kinds: ["global_search_rebuild"],
      ...TENANT_A
    });
    const tenantBResult = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-two",
      now: "2026-06-22T04:11:00.000Z",
      kinds: ["global_search_rebuild"],
      ...TENANT_B
    });
    const tenantAEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry",
      ...TENANT_A
    });
    const tenantBEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry",
      ...TENANT_B
    });
    const tenantAActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "foundry",
      datasetId: "global-search",
      limit: 10,
      ...TENANT_A
    });
    const tenantBActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "foundry",
      datasetId: "global-search",
      limit: 10,
      ...TENANT_B
    });

    assert.equal(tenantAResult.status, "completed");
    assert.equal(tenantBResult.status, "completed");
    assert.equal(tenantAResult.activeView?.transactionId, "global-search-tenant-a");
    assert.equal(tenantBResult.activeView?.transactionId, "global-search-tenant-b");
    assert.deepEqual(tenantAEntries.map((entry) => entry.transactionId), [
      "dataset-kernel:global_search:global-search-tenant-a"
    ]);
    assert.deepEqual(tenantBEntries.map((entry) => entry.transactionId), [
      "dataset-kernel:global_search:global-search-tenant-b"
    ]);
    assert.deepEqual(tenantAActiveViews.map((record) => record.payload.transactionId), [
      "global-search-tenant-a"
    ]);
    assert.deepEqual(tenantBActiveViews.map((record) => record.payload.transactionId), [
      "global-search-tenant-b"
    ]);
  });

  it("completes from service-layer publish proof without retaining the row projection", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-prepublished", {
      kind: "workflow_lineage_rebuild",
      target: {
        kind: "workflow_lineage",
        projectionId: "workflow-lineage",
        stream: "workflow-lineage"
      }
    }));
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "service-published-snapshot",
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
    const prePublishingWorker = createPlatformMaterializationWorkerService(persistence, {
      workflow_lineage_rebuild: async () => {
        const published = await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
          namespace: "foundry",
          actor: "service-layer"
        });
        if (!published.receipt || !published.activeView) throw new Error("expected service-layer publish proof");
        return {
          output: { kind: "projection", snapshotId: "service-published-snapshot" },
          publishedProjection: {
            publishReceipt: published.receipt,
            activeView: published.activeView
          },
          atomicOperations: [{
            kind: "materialization-job.upsert",
            namespace: "foundry",
            job: materializationJob("job-prepublished-followup", {
              materializationId: "workflow-lineage:retention",
              kind: "workflow_lineage_compaction",
              target: {
                kind: "workflow_lineage",
                projectionId: "workflow-lineage",
                stream: "workflow-lineage"
              },
              trigger: "retention"
            })
          }],
          progress: { phase: "succeeded", current: 1, total: 1 }
        };
      }
    });

    const result = await prePublishingWorker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-22T04:00:02.000Z",
      kinds: ["workflow_lineage_rebuild"]
    });
    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });
    const followup = await persistence.materializations?.getMaterializationJob(
      "foundry",
      "job-prepublished-followup"
    );

    assert.equal(result.ok, true);
    assert.equal(result.status, "completed");
    assert.equal(result.writeProjection, undefined);
    const publishReceipt = result.publishReceipt;
    assert.ok(publishReceipt);
    assert.equal(publishReceipt.status, "published");
    assert.equal(publishReceipt.ledgerTransactionId, "dataset-kernel:global_search:service-published-snapshot");
    assert.equal(result.kernelRead, undefined);
    assert.equal(entries.length, 1);
    assert.equal(followup?.status, "queued");
  });

  it("completes projection compaction jobs without requiring a new DatasetKernel active view", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-compaction", {
      materializationId: "object-index:retention",
      kind: "object_index_compaction",
      target: {
        kind: "projection",
        projectionId: "object-index",
        stream: "objects"
      },
      trigger: "retention"
    }));
    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_compaction: async () => ({
        output: { kind: "projection", snapshotId: "object-index-snapshot-current" },
        progress: { phase: "succeeded", current: 5, total: 5 }
      })
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-22T04:20:00.000Z",
      kinds: ["object_index_compaction"]
    });
    const stored = await persistence.materializations?.getMaterializationJob("foundry", "job-compaction");

    assert.equal(result.ok, true);
    assert.equal(result.status, "completed");
    assert.equal(stored?.status, "succeeded");
    assert.equal(stored?.output?.snapshotId, "object-index-snapshot-current");
  });

  it("records an obsolete materialization as canceled without publishing a projection", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob(
      "foundry",
      materializationJob("job-obsolete")
    );
    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_rebuild: async () => ({
        terminalStatus: "canceled",
        output: { kind: "none" },
        progress: { phase: "canceled", message: "newer ontology version is active" },
        diagnostics: ["activeOntologyVersionId=ontology-v2"]
      })
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-22T04:30:00.000Z",
      kinds: ["object_index_rebuild"]
    });
    const stored = await persistence.materializations?.getMaterializationJob("foundry", "job-obsolete");
    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });

    assert.equal(result.ok, true);
    assert.equal(result.status, "canceled");
    assert.equal(stored?.status, "canceled");
    assert.equal(stored?.progress?.phase, "canceled");
    assert.equal(entries.length, 0);
  });

  it("marks unsupported job kinds failed instead of pretending the rebuild ran", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-unsupported", {
      kind: "workflow_lineage_rebuild",
      target: {
        kind: "workflow_lineage",
        projectionId: "workflow-lineage",
        stream: "workflow-lineage"
      }
    }));

    const worker = createPlatformMaterializationWorkerService(persistence);
    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-20T00:01:00.000Z"
    });
    const failed = await persistence.materializations?.listMaterializationJobs("foundry", {
      status: "failed"
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /no materialization worker handler registered/);
    assert.equal(failed?.[0]?.jobId, "job-unsupported");
    assert.equal(failed?.[0]?.progress?.phase, "failed");
  });

  it("returns both handler and terminal persistence failures as structured diagnostics", async () => {
    const persistence = createMemoryPlatformPersistence();
    const materializations = persistence.materializations!;
    await materializations.upsertMaterializationJob("foundry", materializationJob("job-double-failure"));
    persistence.materializations = {
      ...materializations,
      completeMaterializationJob: async () => {
        throw new Error("terminal persistence unavailable");
      }
    };

    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_rebuild: async () => {
        throw new Error("object index rebuild failed");
      }
    });
    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-20T00:01:00.000Z",
      kinds: ["object_index_rebuild"]
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /object index rebuild failed/);
    assert.match(result.error ?? "", /failed to persist terminal state: terminal persistence unavailable/);
    assert.equal(result.job?.status, "failed");
  });

  it("does not write terminal success after another worker reclaims the lease", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-reclaimed"));

    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_rebuild: async (claimed) => {
        await persistence.materializations?.upsertMaterializationJob("foundry", {
          ...claimed,
          workerId: "worker-two",
          leaseToken: "lease-token-two",
          leaseUntil: "2026-06-20T00:03:00.000Z",
          updatedAt: "2026-06-20T00:02:00.000Z"
        });
        return {
          output: { kind: "projection", snapshotId: "stale-worker-output" },
          progress: { phase: "succeeded" }
        };
      }
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-20T00:01:00.000Z",
      kinds: ["object_index_rebuild"]
    });
    const job = await persistence.materializations?.getMaterializationJob("foundry", "job-reclaimed");

    assert.equal(result.ok, false);
    assert.equal(result.status, "lost_lease");
    assert.match(result.error ?? "", /lease was lost/);
    assert.equal(job?.status, "running");
    assert.equal(job?.workerId, "worker-two");
    assert.equal(job?.leaseToken, "lease-token-two");
    assert.equal(job?.output, undefined);
  });

  it("renews a running lease while a long handler is still materializing", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-heartbeat", {
      materializationId: "object-export:heartbeat",
      kind: "object_export",
      target: { kind: "object_type", objectTypeId: "Part" }
    }));
    let reclaimed: PlatformMaterializationJobRecord | null | undefined;
    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_export: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1_250));
        reclaimed = await persistence.materializations?.claimNextMaterializationJob?.("foundry", {
          workerId: "worker-two",
          leaseMs: 1_000,
          kinds: ["object_export"],
          now: new Date().toISOString()
        });
        return {
          output: { kind: "blob", blobRef: "blob://exports/heartbeat.csv" },
          progress: { phase: "succeeded" }
        };
      }
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      leaseMs: 1_000,
      kinds: ["object_export"]
    });

    assert.equal(reclaimed, null);
    assert.equal(result.ok, true);
    assert.equal(result.status, "completed");
    assert.equal(result.job?.status, "succeeded");
  });

  it("does not publish DatasetKernel projections after another worker reclaims the lease", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.materializations?.upsertMaterializationJob("foundry", materializationJob("job-reclaimed-projection", {
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }));

    const worker = createPlatformMaterializationWorkerService(persistence, {
      global_search_rebuild: async (claimed) => {
        await persistence.materializations?.upsertMaterializationJob("foundry", {
          ...claimed,
          workerId: "worker-two",
          leaseToken: "lease-token-two",
          leaseUntil: "2026-06-20T00:03:00.000Z",
          updatedAt: "2026-06-20T00:02:00.000Z"
        });
        return {
          output: { kind: "projection", snapshotId: "stale-worker-output" },
          writeProjection: globalSearchProjection("stale-worker-output"),
          progress: { phase: "succeeded" }
        };
      }
    });

    const result = await worker.runOnce({
      namespace: "foundry",
      workerId: "worker-one",
      now: "2026-06-20T00:01:00.000Z",
      kinds: ["global_search_rebuild"]
    });
    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "foundry",
      datasetId: "global-search",
      limit: 10
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, "lost_lease");
    assert.equal(entries.length, 0);
    assert.equal(activeViews.length, 0);
  });
});

function globalSearchProjection(snapshotId: string) {
  return platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId,
    generatedAt: "2026-06-22T04:00:00.000Z",
    documentCount: 1
  }, [{
    documentId: `${snapshotId}-doc`,
    id: `${snapshotId}-doc`,
    kind: "resource",
    title: "Part catalog",
    context: "Manufacturing",
    text: `Part catalog Manufacturing ${snapshotId}`
  }], {
    generatedAt: "2026-06-22T04:00:01.000Z"
  });
}

function materializationJob(
  jobId: string,
  overrides: Partial<PlatformMaterializationJobRecord> = {}
): PlatformMaterializationJobRecord {
  return {
    jobId,
    materializationId: "object-index:all",
    kind: "object_index_rebuild",
    status: "queued",
    target: {
      kind: "projection",
      projectionId: "object-index",
      stream: "objects"
    },
    trigger: "manual",
    requestedAt: "2026-06-20T00:00:00.000Z",
    queuedAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
    progress: { phase: "queued" },
    ...overrides
  };
}
