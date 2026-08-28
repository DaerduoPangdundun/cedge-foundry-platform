import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { createPlatformBlobStore } from "../../apps/api/src/core/persistence/platform_blob_store.js";
import { createBoundedPlatformS3Client } from "../../apps/api/src/core/persistence/platform_s3_client.js";
import { createPlatformMaterializationWorkerService } from "../../apps/api/src/core/persistence/platform_materialization_worker.js";
import type { PlatformMaterializationJobRecord } from "../../apps/api/src/core/persistence/platform_materialization_persistence.js";
import { createMemoryPlatformPersistence } from "../../apps/api/src/core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformStorageOptions } from "../../apps/api/src/core/persistence/platform_storage.js";
import type { PlatformObjectBlobStoreConfig } from "../../apps/api/src/core/persistence/platform_storage.js";
import {
  foundryRuntimeId,
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../apps/api/src/core/runtime/runtime_env.js";
import {
  projectResourceFileBlobCleanupMaterializationHandler
} from "../../apps/api/src/platform/projects/platform_project_resource_file_materialization.js";
import { createPlatformProjectService } from "../../apps/api/src/platform/projects/platform_projects.js";
import { projectResourceFileBlobCollection } from "../../apps/api/src/platform/projects/platform_projects_helpers.js";

const REQUIRE_CONFIG = process.argv.includes("--require-config");
const TENANT = { organizationId: "org-object-store", spaceId: "space-object-store" };
const ACTOR = "storage-project-resource-object-store-harness";

async function main() {
  const payloadBytes = harnessPayloadBytes();
  const payload = makePayload(payloadBytes);
  const payloadSha256 = createHash("sha256").update(payload).digest("hex");
  const backend = platformBlobBackendConfig();
  const objectStore = platformBlobObjectStoreConfig(backend);
  if (backend === "local-fs" || !objectStore?.bucket) {
    const result = {
      ok: true,
      kind: "storage_project_resource_object_store_harness",
      skipped: true,
      backend,
      reason: backend === "local-fs"
        ? "PLATFORM_BLOB_BACKEND is local-fs"
        : `PLATFORM_BLOB_${backend.toUpperCase()}_BUCKET is not configured`,
      payloadBytes
    };
    if (REQUIRE_CONFIG) {
      console.error(JSON.stringify({ ...result, ok: false }, null, 2));
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const appRoot = await mkdtemp(join(tmpdir(), "foundry-project-object-store-"));
  const namespace = foundryRuntimeId();
  const storage: PlatformStorageOptions = {
    blobBackend: backend,
    blobObjectStore: objectStore,
    namespace
  };
  try {
    const persistence = createMemoryPlatformPersistence();
    const projects = createPlatformProjectService(appRoot, storage, persistence);
    const project = (await projects.createProject({
      name: "Object Store Project Resource Harness",
      actor: ACTOR,
      ...TENANT
    })).project;
    const uploadResult = await timed(() => projects.createResource(project.projectId, {
      name: "Object Store Upload",
      resourceType: "upload-files",
      kind: "file",
      actor: ACTOR,
      ...TENANT,
      files: [{
        fileName: "object-store-resource.txt",
        mimeType: "text/plain",
        contentBase64: payload.toString("base64")
      }]
    }));
    const upload = uploadResult.value;
    const file = upload.resource.files?.[0];
    assert.ok(file);
    assert.equal("content" in file, false);
    const persisted = await persistence.projectResourceFiles?.readFile(
      namespace,
      project.projectId,
      upload.resource.resourceId,
      file.fileId,
      TENANT
    );
    assert.ok(persisted);
    assert.equal(persisted.storage?.kind, "blob-ref");
    assert.equal(persisted.storage?.metadata?.backend, backend);
    assert.equal(persisted.sha256, payloadSha256);
    assert.equal(persisted.sizeBytes, payload.byteLength);
    assert.match(persisted.storage?.blobRef ?? "", new RegExp(`^${backend}://platform-blobs/`));
    const head = await timed(() => readObjectMetadata(objectStore, String(persisted.storage?.metadata?.key)));
    const objectMetadata = assertObjectMetadata(head.value, {
      sha256: payloadSha256,
      sizeBytes: payload.byteLength,
      storageArea: "blobs",
      projectId: project.projectId,
      resourceId: upload.resource.resourceId,
      fileId: file.fileId
    });

    const downloadedResult = await timed(() => projects.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, {
      actor: ACTOR,
      ...TENANT
    }));
    const downloaded = downloadedResult.value;
    assert.equal(createHash("sha256").update(downloaded.content).digest("hex"), payloadSha256);
    assert.ok(projects.streamResourceFile);
    const streamed = await timed(() => projects.streamResourceFile!(project.projectId, upload.resource.resourceId, file.fileId, {
      actor: ACTOR,
      ...TENANT
    }));
    const streamedContentResult = await timed(() => collectStream(streamed.value.contentStream));
    const streamedContent = streamedContentResult.value;
    assert.equal(streamedContent.sha256, payloadSha256);

    const collection = projectResourceFileBlobCollection(project.projectId, upload.resource.resourceId, TENANT);
    const blobStore = createPlatformBlobStore(appRoot, storage);
    const beforeArchiveList = await timed(() => blobStore.list({ collection }));
    assert.deepEqual(beforeArchiveList.value.map((blob) => blob.blobRef), [persisted.storage?.blobRef]);

    const archivedResult = await timed(() => projects.archiveResource(project.projectId, upload.resource.resourceId, {
      actor: ACTOR,
      ...TENANT
    }));
    const archived = archivedResult.value;
    assert.equal(archived.resource.status, "archived");
    assert.equal(archived.activeView?.fileCount, 0);
    await persistence.materializations?.upsertMaterializationJob(
      namespace,
      projectResourceBlobCleanupJob(project.projectId, upload.resource.resourceId),
      TENANT
    );
    const worker = createPlatformMaterializationWorkerService(persistence, {
      project_resource_blob_cleanup: projectResourceFileBlobCleanupMaterializationHandler({
        appRoot,
        persistence,
        storage
      })
    });
    const cleanupResult = await timed(() => worker.runOnce({
      namespace,
      workerId: "storage-project-resource-object-store-cleanup-worker",
      kinds: ["project_resource_blob_cleanup"],
      ...TENANT
    }));
    const cleanup = cleanupResult.value;
    assert.equal(cleanup.status, "completed");
    assert.equal(cleanup.job?.status, "succeeded");
    assert.equal(diagnosticNumber(cleanup.job?.diagnostics, "deletedBlobs"), 1);
    const finalList = await timed(() => blobStore.list({ collection }));
    assert.deepEqual(finalList.value, []);

    console.log(JSON.stringify({
      ok: true,
      kind: "storage_project_resource_object_store_harness",
      skipped: false,
      backend,
      namespace,
      bucket: objectStore.bucket,
      endpointConfigured: Boolean(objectStore.endpoint),
      prefix: objectStore.prefix ?? "",
      project: {
        projectId: project.projectId,
        resourceId: upload.resource.resourceId,
        fileId: file.fileId
      },
      blob: {
        blobRef: persisted.storage?.blobRef,
        collection,
        key: persisted.storage?.metadata?.key,
        objectMetadata,
        metadataHasContent: "content" in file,
        sha256: payloadSha256,
        sizeBytes: payload.byteLength
      },
      readback: {
        downloadedBytes: downloaded.content.byteLength,
        streamedBytes: streamedContent.content.byteLength,
        streamedChunks: streamedContent.chunks,
        sha256: streamedContent.sha256
      },
      payload: {
        bytes: payloadBytes
      },
      timings: {
        createResourceMs: uploadResult.ms,
        headObjectMs: head.ms,
        readResourceFileMs: downloadedResult.ms,
        streamResourceFileOpenMs: streamed.ms,
        streamResourceFileReadMs: streamedContentResult.ms,
        listBeforeArchiveMs: beforeArchiveList.ms,
        archiveResourceMs: archivedResult.ms,
        cleanupWorkerMs: cleanupResult.ms,
        finalListMs: finalList.ms,
        createBytesPerSecond: bytesPerSecond(payloadBytes, uploadResult.ms),
        readBytesPerSecond: bytesPerSecond(downloaded.content.byteLength, downloadedResult.ms),
        streamBytesPerSecond: bytesPerSecond(streamedContent.content.byteLength, streamedContentResult.ms)
      },
      cleanup: {
        workerStatus: cleanup.status,
        jobStatus: cleanup.job?.status,
        deletedBlobs: diagnosticNumber(cleanup.job?.diagnostics, "deletedBlobs"),
        remainingBlobs: 0
      }
    }, null, 2));
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

async function timed<T>(task: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  const value = await task();
  return {
    ms: Number((performance.now() - start).toFixed(3)),
    value
  };
}

function bytesPerSecond(bytes: number, ms: number): number {
  return ms <= 0 ? bytes : Math.round(bytes / (ms / 1000));
}

async function readObjectMetadata(
  config: PlatformObjectBlobStoreConfig,
  key: string
): Promise<Record<string, string>> {
  const client = createBoundedPlatformS3Client({
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    region: config.region ?? "us-east-1",
    connectionTimeoutMs: config.connectionTimeoutMs,
    requestTimeoutMs: config.requestTimeoutMs,
    socketTimeoutMs: config.socketTimeoutMs,
    maxAttempts: config.maxAttempts,
    maxSockets: config.maxSockets,
    ...(config.accessKeyId && config.secretAccessKey
      ? { credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } }
      : {})
  });
  try {
    const response = await client.send(new HeadObjectCommand({
      Bucket: config.bucket,
      Key: key
    }));
    return response.Metadata ?? {};
  } finally {
    client.destroy();
  }
}

function assertObjectMetadata(
  metadata: Record<string, string>,
  expected: {
    sha256: string;
    sizeBytes: number;
    storageArea: string;
    projectId: string;
    resourceId: string;
    fileId: string;
  }
): Record<string, string> {
  assert.equal(objectMetadataValue(metadata, "sha256"), expected.sha256);
  assert.equal(objectMetadataValue(metadata, "sizeBytes"), String(expected.sizeBytes));
  assert.equal(objectMetadataValue(metadata, "storageArea"), expected.storageArea);
  assert.equal(objectMetadataValue(metadata, "projectId"), expected.projectId);
  assert.equal(objectMetadataValue(metadata, "resourceId"), expected.resourceId);
  assert.equal(objectMetadataValue(metadata, "fileId"), expected.fileId);
  return {
    fileId: objectMetadataValue(metadata, "fileId") ?? "",
    projectId: objectMetadataValue(metadata, "projectId") ?? "",
    resourceId: objectMetadataValue(metadata, "resourceId") ?? "",
    sha256: objectMetadataValue(metadata, "sha256") ?? "",
    sizeBytes: objectMetadataValue(metadata, "sizeBytes") ?? "",
    storageArea: objectMetadataValue(metadata, "storageArea") ?? ""
  };
}

function objectMetadataValue(metadata: Record<string, string>, key: string): string | undefined {
  return metadata[key] ?? metadata[key.toLowerCase()];
}

function projectResourceBlobCleanupJob(projectId: string, resourceId: string): PlatformMaterializationJobRecord {
  return {
    jobId: `project-resource-files:object-store-cleanup:harness:${projectId}:${resourceId}`,
    materializationId: `project-resource-files:object-store-cleanup:project:${projectId}:resource:${resourceId}`,
    kind: "project_resource_blob_cleanup",
    status: "queued",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId,
      resourceId
    },
    trigger: "retention",
    requestedAt: new Date().toISOString(),
    queuedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function harnessPayloadBytes(): number {
  const configured = Number(process.env.PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES);
  if (!Number.isFinite(configured) || configured <= 0) return 1024 * 1024;
  const max = Number(process.env.PLATFORM_STORAGE_OBJECT_STORE_HARNESS_MAX_BYTES);
  const maxBytes = Number.isFinite(max) && max > 0 ? max : 64 * 1024 * 1024;
  if (configured > maxBytes) {
    throw new Error(`PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES must be <= ${maxBytes}`);
  }
  return Math.floor(configured);
}

function makePayload(bytes: number): Buffer {
  const seed = Buffer.from(`foundry-platform project resource object-store harness ${randomUUID()}\n`, "utf8");
  const chunks: Buffer[] = [];
  let size = 0;
  while (size < bytes) {
    chunks.push(seed);
    size += seed.byteLength;
  }
  return Buffer.concat(chunks, size).subarray(0, bytes);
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

function diagnosticNumber(diagnostics: readonly string[] | undefined, key: string): number | undefined {
  const value = diagnostics
    ?.find((item) => item.startsWith(`${key}=`))
    ?.slice(key.length + 1);
  return value === undefined ? undefined : Number(value);
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({
    ok: false,
    kind: "storage_project_resource_object_store_harness",
    error: error instanceof Error ? error.message : String(error)
  }, null, 2));
  process.exitCode = 1;
});
