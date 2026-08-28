import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../apps/api/src/core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createLocalPlatformBlobStore } from "../../apps/api/src/core/persistence/platform_blob_store.js";
import { createPlatformMaterializationWorkerService } from "../../apps/api/src/core/persistence/platform_materialization_worker.js";
import type { PlatformMaterializationJobRecord } from "../../apps/api/src/core/persistence/platform_materialization_persistence.js";
import { createMemoryPlatformPersistence } from "../../apps/api/src/core/persistence/platform_persistence_memory.test_support.js";
import {
  projectResourceFileBlobCleanupMaterializationHandler,
  projectResourceFileCompactionMaterializationHandler
} from "../../apps/api/src/platform/projects/platform_project_resource_file_materialization.js";
import { createPlatformProjectService } from "../../apps/api/src/platform/projects/platform_projects.js";
import { projectResourceFileBlobCollection } from "../../apps/api/src/platform/projects/platform_projects_helpers.js";

const TENANT = { organizationId: "org-admin", spaceId: "space-admin" };
const NAMESPACE = "foundry-platform";
const ACTOR = "storage-file-harness";
const PAYLOAD = makeLargePayload();
const PAYLOAD_SHA256 = createHash("sha256").update(PAYLOAD).digest("hex");

async function main() {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-storage-files-"));
  try {
    const persistence = createMemoryPlatformPersistence();
    const projects = createPlatformProjectService(appRoot, { namespace: NAMESPACE }, persistence);
    const project = (await projects.createProject({
      name: "Storage File Harness",
      actor: ACTOR,
      ...TENANT
    })).project;
    assert.ok(project);

    const upload = await projects.createResource(project.projectId, {
      name: "Blob-backed Upload",
      resourceType: "upload-files",
      kind: "file",
      actor: ACTOR,
      ...TENANT,
      files: [{
        fileName: "large-payload.bin",
        mimeType: "application/octet-stream",
        contentBase64: PAYLOAD.toString("base64")
      }]
    });
    const uploadedFile = upload.resource.files?.[0];
    assert.ok(uploadedFile);
    assert.equal("content" in uploadedFile, false);
    assert.equal(upload.publishReceipt?.provider, "project_resource_files");
    assert.equal(upload.activeView?.fileCount, 1);
    const persistedBlob = await persistence.projectResourceFiles?.readFile(
      NAMESPACE,
      project.projectId,
      upload.resource.resourceId,
      uploadedFile.fileId,
      TENANT
    );
    assert.ok(persistedBlob);
    assert.equal(persistedBlob.storage?.kind, "blob-ref");
    const scopedBlobCollection = projectResourceFileBlobCollection(project.projectId, upload.resource.resourceId, TENANT);
    assert.match(
      persistedBlob.storage?.blobRef ?? "",
      new RegExp(`^local://platform-blobs/foundry-platform/${escapeRegExp(scopedBlobCollection)}/[a-f0-9]{64}$`)
    );
    assert.equal(persistedBlob.storage?.metadata?.backend, "local-fs");
    assert.equal(persistedBlob.sizeBytes, PAYLOAD.byteLength);
    assert.equal(persistedBlob.sha256, PAYLOAD_SHA256);

    const downloaded = await projects.readResourceFile(project.projectId, upload.resource.resourceId, uploadedFile.fileId, {
      actor: ACTOR,
      ...TENANT
    });
    assert.equal("content" in downloaded.file, false);
    assert.equal(downloaded.content.byteLength, PAYLOAD.byteLength);
    assert.equal(createHash("sha256").update(downloaded.content).digest("hex"), PAYLOAD_SHA256);
    assert.ok(projects.streamResourceFile);
    const streamed = await projects.streamResourceFile(project.projectId, upload.resource.resourceId, uploadedFile.fileId, {
      actor: ACTOR,
      ...TENANT
    });
    assert.equal("content" in streamed.file, false);
    const streamedContent = await collectStream(streamed.contentStream);
    assert.equal(streamedContent.content.byteLength, PAYLOAD.byteLength);
    assert.equal(streamedContent.sha256, PAYLOAD_SHA256);
    assert.ok(streamedContent.chunks > 1);
    const materializationJob = projectResourceCompactionJob(project.projectId, upload.resource.resourceId);
    await persistence.materializations?.upsertMaterializationJob(NAMESPACE, materializationJob, TENANT);
    const worker = createPlatformMaterializationWorkerService(persistence, {
      project_resource_compaction: projectResourceFileCompactionMaterializationHandler(projects),
      project_resource_blob_cleanup: projectResourceFileBlobCleanupMaterializationHandler({
        appRoot,
        persistence,
        storage: { namespace: NAMESPACE }
      })
    });
    const result = await worker.runOnce({
      namespace: NAMESPACE,
      workerId: "storage-project-resource-file-worker",
      kinds: ["project_resource_compaction"],
      ...TENANT
    });
    assert.equal(result.status, "completed");
    assert.equal(result.job?.status, "succeeded");
    assert.equal(result.publishReceipt?.provider, "project_resource_files");
    assert.equal(result.kernelRead?.status, "ready");
    assert.equal(result.kernelRead?.recommendedAction, "serve_current_view");

    const projectionEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: NAMESPACE,
      ...TENANT
    });
    assert.ok(result.activeView);
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: NAMESPACE,
      datasetId: result.activeView.datasetId,
      limit: 10,
      ...TENANT
    });
    assert.equal(projectionEntries.length, 2);
    assert.deepEqual(activeViews.map((record) => record.payload.transactionId), [
      result.publishReceipt?.transactionId
    ]);

    const secondRun = await worker.runOnce({
      namespace: NAMESPACE,
      workerId: "storage-project-resource-file-worker",
      kinds: ["project_resource_compaction"],
      ...TENANT
    });
    assert.equal(secondRun.status, "empty");

    const archived = await projects.archiveResource(project.projectId, upload.resource.resourceId, {
      actor: ACTOR,
      ...TENANT
    });
    assert.equal(archived.resource.status, "archived");
    assert.equal(archived.resource.fileCount, undefined);
    assert.equal(archived.activeView?.fileCount, 0);
    assert.equal(archived.publishReceipt?.provider, "project_resource_files");
    assert.equal(archived.writeProjection?.transactions[0]?.operation, "delete");
    await assert.rejects(
      () => projects.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: ACTOR,
        ...TENANT
      }),
      /resource archived/
    );
    await assert.rejects(
      () => projects.readResourceFile(project.projectId, upload.resource.resourceId, uploadedFile.fileId, {
        actor: ACTOR,
        ...TENANT
      }),
      /resource archived/
    );
    await assert.rejects(
      () => projects.streamResourceFile?.(project.projectId, upload.resource.resourceId, uploadedFile.fileId, {
        actor: ACTOR,
        ...TENANT
      }),
      /resource archived/
    );

    const afterArchiveActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: NAMESPACE,
      datasetId: result.activeView.datasetId,
      limit: 10,
      ...TENANT
    });
    assert.deepEqual(afterArchiveActiveViews.map((record) => record.payload.transactionId), [
      archived.publishReceipt?.transactionId
    ]);
    assert.equal(afterArchiveActiveViews[0]?.payload.fileCount, 0);
    const cleanupBlobRef = persistedBlob.storage?.blobRef;
    assert.ok(cleanupBlobRef);
    await persistence.materializations?.upsertMaterializationJob(
      NAMESPACE,
      projectResourceBlobCleanupJob(project.projectId, upload.resource.resourceId),
      TENANT
    );
    const cleanupRun = await worker.runOnce({
      namespace: NAMESPACE,
      workerId: "storage-project-resource-file-blob-cleanup-worker",
      kinds: ["project_resource_blob_cleanup"],
      ...TENANT
    });
    assert.equal(cleanupRun.status, "completed");
    assert.equal(cleanupRun.job?.status, "succeeded");
    assert.equal(cleanupRun.job?.kind, "project_resource_blob_cleanup");
    assert.equal(cleanupRun.job?.progress?.current, 1);
    assert.equal(cleanupRun.job?.progress?.total, 1);
    assert.ok(cleanupRun.job?.diagnostics?.includes("scannedBlobs=1"));
    assert.ok(cleanupRun.job?.diagnostics?.includes("activeManifestBlobRefs=0"));
    assert.ok(cleanupRun.job?.diagnostics?.includes("orphanCandidates=1"));
    assert.ok(cleanupRun.job?.diagnostics?.includes("deletedBlobs=1"));
    assert.ok(cleanupRun.job?.diagnostics?.includes("remainingBlobs=0"));
    const blobStore = createLocalPlatformBlobStore(appRoot, { namespace: NAMESPACE });
    assert.equal(await blobStore.delete(cleanupBlobRef), false);
    await assert.rejects(
      () => blobStore.read(cleanupBlobRef),
      /ENOENT/
    );
    assert.deepEqual(await blobStore.list({ collection: scopedBlobCollection }), []);

    const tenantIsolation = await runTenantIsolationProof(appRoot, persistence, projects, worker);

    console.log(JSON.stringify({
      ok: true,
      kind: "storage_project_resource_file_harness",
      namespace: NAMESPACE,
      project: {
        projectId: project.projectId,
        resourceId: upload.resource.resourceId,
        fileId: uploadedFile.fileId
      },
      blob: {
        storageKind: persistedBlob.storage?.kind,
        blobRef: persistedBlob.storage?.blobRef,
        collection: scopedBlobCollection,
        backend: persistedBlob.storage?.metadata?.backend,
        metadataHasContent: "content" in uploadedFile
      },
      readback: {
        downloadedBytes: downloaded.content.byteLength,
        streamedBytes: streamedContent.content.byteLength,
        streamedChunks: streamedContent.chunks,
        sha256: PAYLOAD_SHA256
      },
      worker: {
        status: result.status,
        jobStatus: result.job?.status,
        publishStatus: result.publishReceipt?.status,
        kernelReadStatus: result.kernelRead?.status,
        recommendedAction: result.kernelRead?.recommendedAction
      },
      secondWorker: {
        status: secondRun.status
      },
      archive: {
        status: archived.resource.status,
        operation: archived.writeProjection?.transactions[0]?.operation,
        publishStatus: archived.publishReceipt?.status,
        activeViewFileCount: archived.activeView?.fileCount,
        readBlocked: true,
        streamBlocked: true
      },
      cleanup: {
        workerStatus: cleanupRun.status,
        jobStatus: cleanupRun.job?.status,
        scannedBlobs: diagnosticNumber(cleanupRun.job?.diagnostics, "scannedBlobs"),
        activeManifestBlobRefs: diagnosticNumber(cleanupRun.job?.diagnostics, "activeManifestBlobRefs"),
        orphanCandidates: diagnosticNumber(cleanupRun.job?.diagnostics, "orphanCandidates"),
        blobDeleted: diagnosticNumber(cleanupRun.job?.diagnostics, "deletedBlobs") === 1,
        deletedBlobs: diagnosticNumber(cleanupRun.job?.diagnostics, "deletedBlobs"),
        secondDeleteDeleted: false,
        blobReadAfterDelete: "ENOENT",
        remainingBlobs: diagnosticNumber(cleanupRun.job?.diagnostics, "remainingBlobs")
      },
      datasetKernel: {
        projectionTransactions: projectionEntries.map((entry) => entry.transactionId).sort(),
        activeViewTransactions: activeViews.map((record) => record.payload.transactionId),
        afterArchiveActiveViewTransactions: afterArchiveActiveViews.map((record) => record.payload.transactionId)
      },
      tenantIsolation
    }, null, 2));
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

async function runTenantIsolationProof(
  appRoot: string,
  persistence: ReturnType<typeof createMemoryPlatformPersistence>,
  projects: ReturnType<typeof createPlatformProjectService>,
  worker: ReturnType<typeof createPlatformMaterializationWorkerService>
): Promise<Record<string, unknown>> {
  const tenantA = { organizationId: "org-storage-a", spaceId: "space-storage-a" };
  const tenantB = { organizationId: "org-storage-b", spaceId: "space-storage-b" };
  const projectA = (await projects.createProject({
    name: "Storage Isolation A",
    actor: ACTOR,
    ...tenantA
  })).project;
  const projectB = (await projects.createProject({
    name: "Storage Isolation B",
    actor: ACTOR,
    ...tenantB
  })).project;
  const uploadA = await projects.createResource(projectA.projectId, {
    name: "Cleanup Isolation A",
    resourceType: "upload-files",
    kind: "file",
    actor: ACTOR,
    ...tenantA,
    files: [{
      fileName: "tenant-a.bin",
      mimeType: "application/octet-stream",
      contentBase64: Buffer.from("tenant-a-cleanup").toString("base64")
    }]
  });
  const uploadB = await projects.createResource(projectB.projectId, {
    name: "Protected Isolation B",
    resourceType: "upload-files",
    kind: "file",
    actor: ACTOR,
    ...tenantB,
    files: [{
      fileName: "tenant-b.bin",
      mimeType: "application/octet-stream",
      contentBase64: Buffer.from("tenant-b-protected").toString("base64")
    }]
  });
  const fileA = uploadA.resource.files?.[0];
  const fileB = uploadB.resource.files?.[0];
  assert.ok(fileA);
  assert.ok(fileB);
  const persistedA = await persistence.projectResourceFiles?.readFile(
    NAMESPACE,
    projectA.projectId,
    uploadA.resource.resourceId,
    fileA.fileId,
    tenantA
  );
  const persistedB = await persistence.projectResourceFiles?.readFile(
    NAMESPACE,
    projectB.projectId,
    uploadB.resource.resourceId,
    fileB.fileId,
    tenantB
  );
  const blobRefA = persistedA?.storage?.blobRef;
  const blobRefB = persistedB?.storage?.blobRef;
  assert.ok(blobRefA);
  assert.ok(blobRefB);
  assert.notEqual(blobRefA, blobRefB);

  await projects.archiveResource(projectA.projectId, uploadA.resource.resourceId, {
    actor: ACTOR,
    ...tenantA
  });
  await persistence.materializations?.upsertMaterializationJob(
    NAMESPACE,
    projectResourceBlobCleanupJob(projectA.projectId, uploadA.resource.resourceId),
    tenantA
  );
  const cleanupA = await worker.runOnce({
    namespace: NAMESPACE,
    workerId: "storage-project-resource-file-isolation-cleanup-worker",
    kinds: ["project_resource_blob_cleanup"],
    ...tenantA
  });
  assert.equal(cleanupA.status, "completed");
  assert.equal(cleanupA.job?.status, "succeeded");
  assert.equal(diagnosticNumber(cleanupA.job?.diagnostics, "scannedBlobs"), 1);
  assert.equal(diagnosticNumber(cleanupA.job?.diagnostics, "deletedBlobs"), 1);
  assert.equal(diagnosticNumber(cleanupA.job?.diagnostics, "remainingBlobs"), 0);
  const blobStore = createLocalPlatformBlobStore(appRoot, { namespace: NAMESPACE });
  await assert.rejects(
    () => blobStore.read(blobRefA),
    /ENOENT/
  );
  assert.equal((await blobStore.read(blobRefB)).toString("utf8"), "tenant-b-protected");
  const protectedRead = await projects.readResourceFile(projectB.projectId, uploadB.resource.resourceId, fileB.fileId, {
    actor: ACTOR,
    ...tenantB
  });
  assert.equal(protectedRead.content.toString("utf8"), "tenant-b-protected");
  const protectedCollection = projectResourceFileBlobCollection(projectB.projectId, uploadB.resource.resourceId, tenantB);
  assert.deepEqual((await blobStore.list({ collection: protectedCollection })).map((blob) => blob.blobRef), [blobRefB]);
  return {
    cleanupTenant: tenantA,
    protectedTenant: tenantB,
    deletedBlobReadAfterCleanup: "ENOENT",
    protectedBlobReadable: true,
    protectedResourceReadBytes: protectedRead.content.byteLength,
    protectedCollectionRemainingBlobs: 1,
    cleanupDiagnostics: cleanupA.job?.diagnostics
  };
}

function projectResourceCompactionJob(projectId: string, resourceId: string): PlatformMaterializationJobRecord {
  return {
    jobId: `project-resource-files:compact:harness:${projectId}:${resourceId}`,
    materializationId: `project-resource-files:project:${projectId}:resource:${resourceId}`,
    kind: "project_resource_compaction",
    status: "queued",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId,
      resourceId
    },
    trigger: "manual",
    requestedAt: "2026-06-27T10:00:00.000Z",
    queuedAt: "2026-06-27T10:00:00.000Z",
    updatedAt: "2026-06-27T10:00:00.000Z"
  };
}

function projectResourceBlobCleanupJob(projectId: string, resourceId: string): PlatformMaterializationJobRecord {
  return {
    jobId: `project-resource-files:blob-cleanup:harness:${projectId}:${resourceId}`,
    materializationId: `project-resource-files:blob-cleanup:project:${projectId}:resource:${resourceId}`,
    kind: "project_resource_blob_cleanup",
    status: "queued",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId,
      resourceId
    },
    trigger: "retention",
    requestedAt: "2026-06-27T10:05:00.000Z",
    queuedAt: "2026-06-27T10:05:00.000Z",
    updatedAt: "2026-06-27T10:05:00.000Z"
  };
}

function diagnosticNumber(diagnostics: readonly string[] | undefined, key: string): number | undefined {
  const value = diagnostics
    ?.find((item) => item.startsWith(`${key}=`))
    ?.slice(key.length + 1);
  return value === undefined ? undefined : Number(value);
}

function makeLargePayload(): Buffer {
  const chunk = Buffer.from("foundry-platform-storage-large-file-stream-evidence\n", "utf8");
  const targetBytes = 1024 * 1024;
  const chunks: Buffer[] = [];
  let size = 0;
  while (size < targetBytes) {
    chunks.push(chunk);
    size += chunk.byteLength;
  }
  return Buffer.concat(chunks, size).subarray(0, targetBytes);
}

async function collectStream(stream: AsyncIterable<Buffer>): Promise<{ chunks: number; content: Buffer; sha256: string }> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk));
  }
  const content = Buffer.concat(chunks);
  return {
    chunks: chunks.length,
    content,
    sha256: createHash("sha256").update(content).digest("hex")
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
