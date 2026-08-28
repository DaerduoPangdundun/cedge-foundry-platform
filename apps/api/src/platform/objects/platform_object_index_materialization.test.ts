import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import {
  platformDatasetKernelWriteProjectionFromObjectIndexRebuild
} from "#shared/platform-dataset-kernel";
import {
  objectIndexCompactionMaterializationHandler,
  objectIndexRebuildMaterializationHandler
} from "./platform_object_index_materialization.js";
import { platformDatasetKernelProjectionPublishReceiptFromActiveView } from "../../core/persistence/platform_dataset_kernel_projection_receipt.js";

describe("object index materialization", () => {
  it("runs object index compaction through the materialization worker handler", async () => {
    const handler = objectIndexCompactionMaterializationHandler({
      compactIndex: async () => ({
        ok: true,
        kind: "platform_object_index_compaction",
        generatedAt: "2026-06-19T00:00:00.000Z",
        latestSnapshotId: "snapshot-latest",
        retainedSnapshots: 3,
        staleSnapshotIds: ["snapshot-old-1", "snapshot-old-2"],
        deferredSnapshotIds: ["snapshot-oversized"],
        stalePrimitiveTransactionIds: ["snapshot-old-1", "snapshot-old-2"],
        deferredPrimitiveTransactionIds: ["snapshot-primitive-oversized"],
        snapshotRowsDeleted: 2,
        objectRowsDeleted: 20,
        linkRowsDeleted: 5,
        providerRowsDeleted: 2,
        primitiveRowsDeleted: 42,
        referenceRowsWritten: 0,
        providerReferenceRowsWritten: 6,
        linkReferenceRowsWritten: 4,
        storageSegmentsRetained: 0,
        deltaSquashDeferred: true,
        mutationRowLimit: 25_000,
        committedTransactions: 4,
        transactionStatementTimeoutMs: 30_000
      })
    } as never);

    const result = await handler(materializationJob({
      kind: "object_index_compaction",
      target: {
        kind: "projection",
        projectionId: "object-index",
        stream: "objects"
      }
    }), {
      namespace: "foundry",
      workerId: "worker-one"
    });

    assert.deepEqual(result.output, {
      kind: "projection",
      snapshotId: "snapshot-latest"
    });
    assert.equal(result.progress?.phase, "succeeded");
    assert.equal(result.progress?.current, 71);
    assert.equal(result.progress?.total, 71);
    assert.match(result.progress?.message ?? "", /2 providers, and 42 Dataset Kernel primitives/);
    assert.deepEqual(result.diagnostics, [
      "retainedSnapshots=3",
      "staleSnapshots=2",
      "stalePrimitiveTransactions=2",
      "deferredSnapshots=1",
      "deferredPrimitiveTransactions=1",
      "providerReferencesWritten=6",
      "linkReferencesWritten=4",
      "deltaSquashDeferred=true",
      "mutationRowLimit=25000",
      "committedTransactions=4",
      "transactionStatementTimeoutMs=30000"
    ]);
  });

  it("rejects scoped object index compaction jobs", async () => {
    const handler = objectIndexCompactionMaterializationHandler({
      compactIndex: async () => {
        throw new Error("should not run");
      }
    } as never);

    await assert.rejects(
      () => handler(materializationJob({
        kind: "object_index_compaction",
        target: {
          kind: "projection",
          projectionId: "object-index",
          stream: "objects",
          projectId: "project-one"
        }
      }), {
        namespace: "foundry",
        workerId: "worker-one"
      }),
      /project-scoped object index compaction requires a dedicated projection target/
    );
  });

  it("keeps object index rebuild target validation unchanged", async () => {
    const writeProjection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "snapshot-latest",
      indexedAt: "2026-06-19T00:00:00.000Z",
      totalObjects: 0,
      totalLinks: 0,
      objectTypes: {}
    }, [], {
      generatedAt: "2026-06-19T00:00:00.000Z"
    });
    const handler = objectIndexRebuildMaterializationHandler({
      rebuildIndex: async () => ({
        ok: true,
        kind: "platform_object_index_rebuild",
        generatedAt: "2026-06-19T00:00:00.000Z",
        snapshotId: "snapshot-latest",
        totalObjects: 4,
        totalLinks: 2,
        providers: 1,
        objectTypes: { Part: 4 },
        writeProjection,
        publishReceipt: platformDatasetKernelProjectionPublishReceiptFromActiveView(
          writeProjection,
          writeProjection.activeView,
          "published"
        ),
        activeView: writeProjection.activeView
      })
    } as never);

    const result = await handler(materializationJob({
      kind: "object_index_rebuild",
      target: {
        kind: "projection",
        projectionId: "object-index",
        stream: "objects"
      }
    }), {
      namespace: "foundry",
      workerId: "worker-one"
    });

    assert.deepEqual(result.output, {
      kind: "projection",
      snapshotId: "snapshot-latest"
    });
    assert.equal(result.writeProjection, undefined);
    assert.equal(result.publishedProjection?.publishReceipt.provider, "object_index");
    assert.equal(result.publishedProjection?.publishReceipt.transactionId, "snapshot-latest");
    const activeView = result.activeView;
    assert.ok(activeView);
    assert.equal(activeView.transactionId, "snapshot-latest");
    assert.equal(result.progress?.current, 4);
    assert.equal(result.atomicOperations?.length, 1);
    const compactionOperation = result.atomicOperations?.[0];
    assert.equal(compactionOperation?.kind, "materialization-job.upsert");
    if (compactionOperation?.kind !== "materialization-job.upsert") {
      throw new Error("expected automatic Object Index compaction materialization");
    }
    assert.equal(compactionOperation.namespace, "foundry");
    assert.equal(compactionOperation.job.kind, "object_index_compaction");
    assert.equal(compactionOperation.job.status, "queued");
    assert.equal(compactionOperation.job.trigger, "retention");
    assert.equal(compactionOperation.job.inputSnapshotId, "snapshot-latest");
    assert.equal(compactionOperation.job.priority, 110);
  });

  it("cancels an obsolete ontology-version rebuild before reading providers", async () => {
    let rebuildCalled = false;
    const handler = objectIndexRebuildMaterializationHandler({
      rebuildIndex: async () => {
        rebuildCalled = true;
        throw new Error("obsolete rebuild should not run");
      }
    } as never, {
      ontologyDefinitions: {
        getActiveVersion: async () => ({
          versionId: "ontology-v2",
          activatedAt: "2026-06-19T00:01:00.000Z",
          activatedBy: "publisher"
        })
      }
    });

    const job = materializationJob({
      kind: "object_index_rebuild",
      target: {
        kind: "projection",
        projectionId: "object-index",
        stream: "objects"
      }
    });
    job.inputSnapshotId = "ontology-v1";
    const result = await handler(job, {
      namespace: "foundry",
      workerId: "worker-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" }
    });

    assert.equal(rebuildCalled, false);
    assert.equal(result.terminalStatus, "canceled");
    assert.equal(result.output?.kind, "none");
    assert.deepEqual(result.diagnostics, [
      "supersededOntologyVersionId=ontology-v1",
      "activeOntologyVersionId=ontology-v2"
    ]);
  });

  it("does not queue compaction when an ontology binding reuses the current snapshot", async () => {
    const writeProjection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "snapshot-reused",
      indexedAt: "2026-08-09T00:00:00.000Z",
      totalObjects: 4,
      totalLinks: 0,
      objectTypes: { Part: 4 }
    }, [], { generatedAt: "2026-08-09T00:01:00.000Z" });
    const handler = objectIndexRebuildMaterializationHandler({
      rebuildIndex: async () => ({
        ok: true,
        kind: "platform_object_index_rebuild",
        generatedAt: "2026-08-09T00:01:00.000Z",
        snapshotId: "snapshot-reused",
        totalObjects: 4,
        totalLinks: 0,
        providers: 1,
        objectTypes: { Part: 4 },
        writeMode: "ontology_bind",
        writeProjection,
        activeView: writeProjection.activeView
      })
    } as never);

    const result = await handler(materializationJob({
      kind: "object_index_rebuild",
      target: { kind: "projection", projectionId: "object-index", stream: "objects" }
    }), { namespace: "foundry", workerId: "worker-one" });

    assert.equal(result.output?.snapshotId, "snapshot-reused");
    assert.equal(result.atomicOperations, undefined);
    assert.ok(result.diagnostics?.includes("writeMode=ontology_bind"));
  });

  it("rejects object index rebuild results without a DatasetKernel write projection", async () => {
    const handler = objectIndexRebuildMaterializationHandler({
      rebuildIndex: async () => ({
        ok: true,
        kind: "platform_object_index_rebuild",
        generatedAt: "2026-06-19T00:00:00.000Z",
        snapshotId: "snapshot-without-kernel",
        totalObjects: 0,
        totalLinks: 0,
        providers: 0,
        objectTypes: {}
      })
    } as never);

    await assert.rejects(
      () => handler(materializationJob({
        kind: "object_index_rebuild",
        target: {
          kind: "projection",
          projectionId: "object-index",
          stream: "objects"
        }
      }), {
        namespace: "foundry",
        workerId: "worker-one"
      }),
      /must return a DatasetKernel write projection/
    );
  });

  it("runs an approved project-isolated rebuild with its immutable base and idempotency key", async () => {
    const writeProjection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "snapshot-project-new",
      indexedAt: "2026-07-21T00:00:00.000Z",
      totalObjects: 8,
      totalLinks: 2,
      objectTypes: { Vessel: 8 }
    }, [], { generatedAt: "2026-07-21T00:00:00.000Z" });
    const calls: unknown[] = [];
    const handler = objectIndexRebuildMaterializationHandler({
      rebuildProjectIndex: async (options: unknown, access: unknown) => {
        calls.push({ options, access });
        return {
          ok: true,
          kind: "platform_object_index_rebuild",
          generatedAt: "2026-07-21T00:00:00.000Z",
          snapshotId: "snapshot-project-new",
          totalObjects: 8,
          totalLinks: 2,
          providers: 1,
          objectTypes: { Vessel: 8 },
          writeProjection,
          activeView: writeProjection.activeView
        };
      }
    } as never, {
      resolveObjectSecurityPrincipal: async (principalId) => ({
        id: principalId,
        groups: ["object-index-reviewers"],
        markingIds: ["operations"],
        source: "verified_session"
      })
    });

    const result = await handler(materializationJob({
      kind: "object_index_rebuild",
      target: {
        kind: "projection",
        projectionId: "object-index",
        projectId: "project-singapore",
        expectedSnapshotId: "snapshot-base",
        idempotencyKey: "plan-123",
        approvalId: "approval-456"
      }
    }), { namespace: "foundry", workerId: "worker-one" });

    assert.deepEqual(calls, [{
      options: {
        projectId: "project-singapore",
        expectedLatestSnapshotId: "snapshot-base",
        idempotencyKey: "plan-123",
        approvalId: "approval-456"
      },
      access: {
        mode: "read",
        projectId: "project-singapore",
        scope: "project",
        principal: {
          id: "reviewer-one",
          groups: ["object-index-reviewers"],
          markingIds: ["operations"],
          source: "verified_session"
        }
      }
    }]);
    assert.equal(result.output?.snapshotId, "snapshot-project-new");
    assert.equal(result.atomicOperations?.length, 1);
    const compactionOperation = result.atomicOperations?.[0];
    assert.equal(compactionOperation?.kind, "materialization-job.upsert");
    if (compactionOperation?.kind !== "materialization-job.upsert") {
      throw new Error("expected project rebuild to queue Object Index compaction");
    }
    assert.equal(compactionOperation.job.kind, "object_index_compaction");
    assert.equal(compactionOperation.job.inputSnapshotId, "snapshot-project-new");
  });

  it("rejects a project rebuild without the approval and idempotency contract", async () => {
    const handler = objectIndexRebuildMaterializationHandler({ rebuildProjectIndex: async () => { throw new Error("should not run"); } } as never);
    await assert.rejects(
      handler(materializationJob({
        kind: "object_index_rebuild",
        target: { kind: "projection", projectionId: "object-index", projectId: "project-one" }
      }), { namespace: "foundry", workerId: "worker-one" }),
      /requires approved base snapshot and idempotency contract/
    );
  });

  it("rejects a project rebuild when its requester is no longer active", async () => {
    const handler = objectIndexRebuildMaterializationHandler({
      rebuildProjectIndex: async () => { throw new Error("should not run"); }
    } as never, {
      resolveObjectSecurityPrincipal: async () => null
    });
    await assert.rejects(
      handler(materializationJob({
        kind: "object_index_rebuild",
        target: {
          kind: "projection",
          projectionId: "object-index",
          projectId: "project-one",
          expectedSnapshotId: "snapshot-base",
          idempotencyKey: "plan-123",
          approvalId: "approval-456"
        }
      }), { namespace: "foundry", workerId: "worker-one" }),
      /requester is no longer active/
    );
  });
});

function materializationJob(
  options: Pick<PlatformMaterializationJobRecord, "kind" | "target">
): PlatformMaterializationJobRecord {
  return {
    jobId: `${options.kind}:job-one`,
    materializationId: `${options.kind}:materialization-one`,
    kind: options.kind,
    status: "running",
    target: options.target,
    createdBy: "reviewer-one",
    trigger: "manual",
    requestedAt: "2026-06-19T00:00:00.000Z",
    queuedAt: "2026-06-19T00:00:00.000Z",
    updatedAt: "2026-06-19T00:00:00.000Z"
  };
}
