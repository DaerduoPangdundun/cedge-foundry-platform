import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformWorkflowLineageService } from "../core/runtime/platform_runtime_services.js";
import {
  platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild
} from "#shared/platform-dataset-kernel";
import {
  workflowLineageCompactionMaterializationHandler,
  workflowLineageRebuildMaterializationHandler
} from "./workflow_lineage_materialization.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromActiveView
} from "../core/persistence/platform_dataset_kernel_projection_receipt.js";

describe("workflow lineage materialization", () => {
  it("runs workflow lineage projection rebuilds with tenant and project scope", async () => {
    const scopes: unknown[] = [];
    const writeProjection = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
      generatedAt: "2026-06-20T00:00:00.000Z",
      runtimeId: "runtime-1",
      storageRuntimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
      projectId: "project-a",
      snapshotId: "workflow-lineage-snapshot-one",
      relationships: {
        relationships: [{
          id: "relationship-one",
          from: "source-one",
          to: "target-one",
          relationType: "feeds",
          updatedAt: "2026-06-20T00:00:00.000Z"
        }],
        removedEdgeIds: ["generated-edge"],
        updatedAt: "2026-06-20T00:00:00.000Z"
      }
    });
    const handler = workflowLineageRebuildMaterializationHandler({
      rebuildProjection: async (scope, options) => {
        scopes.push({ scope, options });
        return {
          ok: true,
          kind: "workflow_lineage_projection_rebuild",
          generatedAt: "2026-06-20T00:00:00.000Z",
          runtimeId: "runtime-1",
          storageRuntimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
          snapshotId: "workflow-lineage-snapshot-one",
          writeProjection,
          publishReceipt: platformDatasetKernelProjectionPublishReceiptFromActiveView(writeProjection, writeProjection.activeView, "published")!,
          activeView: writeProjection.activeView,
          relationshipCount: 1,
          removedEdgeCount: 1,
          updatedAt: "2026-06-20T00:00:00.000Z"
        };
      }
    } as PlatformWorkflowLineageService);

    const result = await handler({
      jobId: "job-one",
      materializationId: "workflow-lineage:project:project-a:runtime:all",
      kind: "workflow_lineage_rebuild",
      status: "running",
      target: {
        kind: "workflow_lineage",
        projectionId: "workflow-lineage",
        stream: "workflow-lineage",
        projectId: "project-a"
      },
      trigger: "manual",
      requestedAt: "2026-06-20T00:00:00.000Z",
      queuedAt: "2026-06-20T00:00:00.000Z",
      startedAt: "2026-06-20T00:00:01.000Z",
      updatedAt: "2026-06-20T00:00:01.000Z"
    }, {
      namespace: "foundry",
      workerId: "worker-one",
      tenant: {
        organizationId: "platform",
        spaceId: "platform-default"
      }
    });

    assert.deepEqual(scopes, [{
      scope: {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-a"
      },
      options: { actor: "worker-one" }
    }]);
    assert.equal(result.output?.kind, "projection");
    assert.equal(result.output?.snapshotId, "workflow-lineage-snapshot-one");
    assert.equal(result.output?.transactionId, "workflow-lineage-snapshot-one");
    const resultWriteProjection = result.writeProjection;
    assert.ok(resultWriteProjection);
    assert.equal(resultWriteProjection.projectionPlan.status, "ready");
    assert.equal(resultWriteProjection.transactions[0]?.transactionId, "workflow-lineage-snapshot-one");
    const activeView = result.activeView;
    assert.ok(activeView);
    assert.equal(activeView.transactionId, "workflow-lineage-snapshot-one");
    assert.equal(activeView.rowCount, 2);
    assert.equal(result.progress?.current, 2);
    assert.match(result.progress?.message ?? "", /1 relationships and 1 removed edges/);
  });

  it("rejects workflow lineage rebuild results without a DatasetKernel write projection", async () => {
    const handler = workflowLineageRebuildMaterializationHandler({
      rebuildProjection: async () => ({
        ok: true,
        kind: "workflow_lineage_projection_rebuild",
        generatedAt: "2026-06-20T00:00:00.000Z",
        runtimeId: "runtime-1",
        storageRuntimeId: "runtime-1",
        snapshotId: "workflow-lineage-without-kernel",
        relationshipCount: 0,
        removedEdgeCount: 0,
        updatedAt: "2026-06-20T00:00:00.000Z"
      })
    } as unknown as PlatformWorkflowLineageService);

    await assert.rejects(
      () => handler({
        jobId: "job-one",
        materializationId: "workflow-lineage:project:all:runtime:all",
        kind: "workflow_lineage_rebuild",
        status: "running",
        target: {
          kind: "workflow_lineage",
          projectionId: "workflow-lineage",
          stream: "workflow-lineage"
        },
        trigger: "manual",
        requestedAt: "2026-06-20T00:00:00.000Z",
        queuedAt: "2026-06-20T00:00:00.000Z",
        startedAt: "2026-06-20T00:00:01.000Z",
        updatedAt: "2026-06-20T00:00:01.000Z"
      }, {
        namespace: "foundry",
        workerId: "worker-one"
      }),
      /must return a DatasetKernel write projection/
    );
  });

  it("rejects runtime-scoped jobs until worker routing can target specific runtimes", async () => {
    const handler = workflowLineageRebuildMaterializationHandler({
      rebuildProjection: async () => {
        throw new Error("should not rebuild");
      }
    } as unknown as PlatformWorkflowLineageService);

    await assert.rejects(
      () => handler({
        jobId: "job-one",
        materializationId: "workflow-lineage:project:all:runtime:other",
        kind: "workflow_lineage_rebuild",
        status: "running",
        target: {
          kind: "workflow_lineage",
          projectionId: "workflow-lineage",
          stream: "workflow-lineage",
          runtimeId: "other-runtime"
        },
        trigger: "manual",
        requestedAt: "2026-06-20T00:00:00.000Z",
        queuedAt: "2026-06-20T00:00:00.000Z",
        startedAt: "2026-06-20T00:00:01.000Z",
        updatedAt: "2026-06-20T00:00:01.000Z"
      }, {
        namespace: "foundry",
        workerId: "worker-one"
      }),
      /runtime-specific worker routing/
    );
  });

  it("runs workflow lineage overlay compaction with tenant and project scope", async () => {
    const scopes: unknown[] = [];
    const handler = workflowLineageCompactionMaterializationHandler({
      compactProjection: async (scope: unknown, options: unknown) => {
        scopes.push({ scope, options });
        return {
          ok: true,
          kind: "workflow_lineage_projection_compaction",
          generatedAt: "2026-06-20T00:00:00.000Z",
          runtimeId: "runtime-1",
          storageRuntimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
          snapshotId: "workflow-lineage-snapshot-one",
          relationshipRowsDeleted: 8,
          removedEdgeRowsDeleted: 3,
          updatedAtThrough: "2026-06-20T00:00:00.000Z"
        };
      }
    } as unknown as PlatformWorkflowLineageService);

    const result = await handler({
      jobId: "job-one",
      materializationId: "workflow-lineage:project:project-a:resource:all:type:all",
      kind: "workflow_lineage_compaction",
      status: "running",
      target: {
        kind: "workflow_lineage",
        projectionId: "workflow-lineage",
        stream: "workflow-lineage",
        projectId: "project-a"
      },
      trigger: "manual",
      requestedAt: "2026-06-20T00:00:00.000Z",
      queuedAt: "2026-06-20T00:00:00.000Z",
      startedAt: "2026-06-20T00:00:01.000Z",
      updatedAt: "2026-06-20T00:00:01.000Z"
    }, {
      namespace: "foundry",
      workerId: "worker-one",
      tenant: {
        organizationId: "platform",
        spaceId: "platform-default"
      }
    });

    assert.deepEqual(scopes, [{
      scope: {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-a"
      },
      options: { actor: "worker-one" }
    }]);
    assert.equal(result.output?.snapshotId, "workflow-lineage-snapshot-one");
    assert.equal(result.progress?.current, 11);
    assert.match(result.progress?.message ?? "", /deleted 8 relationship rows and 3 removed-edge rows/);
  });
});
