import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createPlatformMaterializationWorkerService } from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformProjectService } from "./platform_projects.js";
import {
  projectResourceFileBlobCleanupMaterializationHandler,
  projectResourceFileCompactionMaterializationHandler
} from "./platform_project_resource_file_materialization.js";
import { resourceFileCompactionProjectionPlan } from "./platform_project_model.js";

describe("project resource file materialization", () => {
  it("runs resource file compaction through the materialization worker handler", async () => {
    const calls: Array<{ projectId: string; resourceId: string; actor?: string; unrestricted?: boolean }> = [];
    const writeProjection = resourceFileCompactionProjectionPlan({
      projectId: "project-one",
      resourceId: "resource-one",
      transactionId: "project-resource-files:compact:one",
      committedAt: "2026-06-20T00:00:00.000Z",
      compactedBy: "worker-one",
      files: [{
        fileId: "file-one",
        projectId: "project-one",
        resourceId: "resource-one",
        fileName: "parts.csv",
        mimeType: "text/csv",
        sizeBytes: 128,
        sha256: "sha256:parts",
        createdAt: "2026-06-20T00:00:00.000Z",
        createdBy: "worker-one"
      }]
    });
    const handler = projectResourceFileCompactionMaterializationHandler({
      compactResourceFiles: async (projectId: string, resourceId: string, request: { actor?: string; unrestricted?: boolean } = {}) => {
        calls.push({ projectId, resourceId, actor: request.actor, unrestricted: request.unrestricted });
        return {
          ok: true,
          kind: "platform_project_resource_file_compaction",
          generatedAt: "2026-06-20T00:00:00.000Z",
          projectId,
          resourceId,
          transactionId: "project-resource-files:compact:one",
          fileCount: 42,
          writeProjection,
          activeView: writeProjection.activeView
        };
      }
    } as never);

    const result = await handler(materializationJob(), {
      namespace: "foundry",
      workerId: "worker-one",
      tenant: {
        organizationId: "platform",
        spaceId: "platform-default"
      }
    });

    assert.deepEqual(calls, [{
      projectId: "project-one",
      resourceId: "resource-one",
      actor: "worker-one",
      unrestricted: true
    }]);
    assert.deepEqual(result.output, {
      kind: "project_resource",
      projectId: "project-one",
      resourceId: "resource-one",
      transactionId: "project-resource-files:compact:one"
    });
    assert.equal(result.progress?.phase, "succeeded");
    assert.equal(result.progress?.current, 42);
    const resultWriteProjection = result.writeProjection;
    assert.ok(resultWriteProjection);
    assert.equal(resultWriteProjection.projectionPlan.provider, "project_resource_files");
    assert.equal(resultWriteProjection.transactions[0]?.transactionId, "project-resource-files:compact:one");
    const activeView = result.activeView;
    assert.ok(activeView);
    assert.equal(activeView.transactionId, "project-resource-files:compact:one");
    assert.equal(activeView.fileCount, 1);
    assert.match(result.progress?.message ?? "", /project-resource-files:compact:one/);
    assert.deepEqual(result.diagnostics, [
      "projectId=project-one",
      "resourceId=resource-one",
      "transactionId=project-resource-files:compact:one",
      "fileCount=42"
    ]);
  });

  it("rejects compaction jobs without a concrete project resource target", async () => {
    const handler = projectResourceFileCompactionMaterializationHandler({
      compactResourceFiles: async () => {
        throw new Error("should not run");
      }
    } as never);

    await assert.rejects(
      () => handler(materializationJob({
        target: {
          kind: "project_resource",
          projectId: "project-one",
          stream: "project-resource-files"
        }
      }), {
        namespace: "foundry",
        workerId: "worker-one"
      }),
      /must target a concrete project resource/
    );
  });

  it("rejects compaction results without a DatasetKernel write projection", async () => {
    const handler = projectResourceFileCompactionMaterializationHandler({
      compactResourceFiles: async (projectId: string, resourceId: string) => ({
        ok: true,
        kind: "platform_project_resource_file_compaction",
        generatedAt: "2026-06-20T00:00:00.000Z",
        projectId,
        resourceId,
        transactionId: "project-resource-files:compact:without-kernel",
        fileCount: 1
      })
    } as never);

    await assert.rejects(
      () => handler(materializationJob(), {
        namespace: "foundry",
        workerId: "worker-one"
      }),
      /must return a DatasetKernel write projection/
    );
  });

  it("runs orphan blob cleanup through the materialization worker handler", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "project-file-cleanup-materialization-"));
    try {
      const namespace = "foundry";
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, { namespace }, persistence);
      const project = (await projects.createProject({ name: "Cleanup Materialization", actor: "owner" })).project;
      assert.ok(project);
      const upload = await projects.createResource(project.projectId, {
        name: "Cleanup Files",
        resourceType: "upload-files",
        kind: "file",
        actor: "owner",
        files: [{
          fileName: "cleanup.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("cleanup worker").toString("base64")
        }]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);
      await projects.archiveResource(project.projectId, upload.resource.resourceId, { actor: "owner" });
      await persistence.materializations?.upsertMaterializationJob(namespace, materializationJob({
        jobId: "project-resource-files:blob-cleanup:job-one",
        materializationId: `project-resource-files:blob-cleanup:project:${project.projectId}:resource:${upload.resource.resourceId}`,
        kind: "project_resource_blob_cleanup",
        target: {
          kind: "project_resource",
          stream: "project-resource-files",
          projectId: project.projectId,
          resourceId: upload.resource.resourceId
        }
      }));
      const worker = createPlatformMaterializationWorkerService(persistence, {
        project_resource_blob_cleanup: projectResourceFileBlobCleanupMaterializationHandler({
          appRoot,
          persistence,
          storage: { namespace }
        })
      });
      const result = await worker.runOnce({
        namespace,
        workerId: "cleanup-worker"
      });

      assert.equal(result.status, "completed");
      assert.equal(result.job?.status, "succeeded");
      assert.equal(result.job?.output?.kind, "project_resource");
      assert.equal(result.job?.progress?.current, 1);
      assert.equal(result.job?.progress?.total, 1);
      assert.deepEqual(result.job?.diagnostics?.slice(-5), [
        "scannedBlobs=1",
        "activeManifestBlobRefs=0",
        "orphanCandidates=1",
        "deletedBlobs=1",
        "remainingBlobs=0"
      ]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function materializationJob(overrides: Partial<PlatformMaterializationJobRecord> = {}): PlatformMaterializationJobRecord {
  return {
    jobId: "project-resource-files:compact:job-one",
    materializationId: "project-resource-files:project:project-one:resource:resource-one",
    kind: "project_resource_compaction",
    status: "running",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId: "project-one",
      resourceId: "resource-one"
    },
    trigger: "manual",
    requestedAt: "2026-06-20T00:00:00.000Z",
    queuedAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
    ...overrides
  };
}
