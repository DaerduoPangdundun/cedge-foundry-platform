import type { PlatformBlobListItem, PlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformProjectResourceFileBlob, PlatformProjectResourceFilePersistence } from "./platform_project_resource_file_persistence.js";

const PROJECT_RESOURCE_BLOB_WRITE_CONCURRENCY = 4;

export function stageProjectResourceFileBlobsWithStore(
  store: Pick<PlatformBlobStore, "write">,
  collection: string,
  files: readonly PlatformProjectResourceFileBlob[],
  tenant: PlatformTenantScope = {}
): Promise<PlatformProjectResourceFileBlob[]> {
  return mapWithConcurrency(
    files,
    PROJECT_RESOURCE_BLOB_WRITE_CONCURRENCY,
    async (file) => {
      if (file.storage?.blobRef) return file;
      const stored = await store.write({
        collection,
        content: file.content,
        fileName: file.fileName,
        mediaType: file.mimeType,
        metadata: {
          projectId: file.projectId,
          resourceId: file.resourceId,
          fileId: file.fileId,
          ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
          ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {})
        }
      });
      return {
        ...file,
        storage: {
          kind: "blob-ref",
          blobRef: stored.blobRef,
          metadata: stored.metadata
        }
      };
    }
  );
}

const PROJECT_RESOURCE_FILE_COMPLETE_SCAN_LIMIT = 10_000;
const PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT = 1_000;
const PROJECT_RESOURCE_FILE_BLOB_CLEANUP_SCAN_LIMIT = 50_000;
const PROJECT_RESOURCE_FILE_BLOB_MINIMUM_AGE_MS = 48 * 60 * 60 * 1000;

type BlobMutationScope = PlatformTenantScope & { namespace: string; projectId: string; resourceId: string };
const localBlobMutationTails = new Map<string, Promise<void>>();

export function withProjectResourceFileBlobFence<T>(
  persistence: Pick<PlatformPersistenceService, "withAdvisoryLock"> | undefined,
  scope: BlobMutationScope,
  mutate: () => Promise<T>
): Promise<T> {
  const { organizationId, spaceId } = platformTenantScope(scope);
  const key = `project-resource-file-blobs:${JSON.stringify([
    scope.namespace, organizationId, spaceId, scope.projectId, scope.resourceId
  ])}`;
  const run = async () => {
    // Store-level callers in this process also share the fence when no persistence owner is supplied.
    const previous = localBlobMutationTails.get(key);
    let release!: () => void;
    const current = new Promise<void>(resolve => { release = resolve; });
    localBlobMutationTails.set(key, current);
    try {
      await previous;
      return await mutate();
    } finally {
      if (localBlobMutationTails.get(key) === current) localBlobMutationTails.delete(key);
      release();
    }
  };
  return persistence?.withAdvisoryLock ? persistence.withAdvisoryLock(key, run) : run();
}

export interface ProjectResourceFileBlobCleanupResult {
  activeManifestBlobRefs: number;
  retainedManifestBlobRefs: number;
  skippedRecentOrUnknownAgeBlobs: number;
  deletedBlobRefs: string[];
  deletedBlobs: number;
  orphanCandidates: number;
  remainingBlobs: number;
  scannedBlobs: number;
}

export function nextProjectResourceFilePaginationCursor(
  nextCursor: string | undefined,
  seenCursors: Set<string>,
  subject: string
): string | undefined {
  if (!nextCursor) return undefined;
  if (seenCursors.has(nextCursor)) {
    throw new Error(`${subject} pagination cursor did not advance`);
  }
  seenCursors.add(nextCursor);
  return nextCursor;
}

export async function cleanupProjectResourceFileOrphanBlobsWithStore(
  store: PlatformBlobStore,
  filePersistence: PlatformProjectResourceFilePersistence,
  namespace: string,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  collection: string,
  options: {
    now?: Date;
    persistence?: Pick<PlatformPersistenceService, "withAdvisoryLock">;
    assertDeletionLease?: () => Promise<void>;
  } = {}
): Promise<ProjectResourceFileBlobCleanupResult> {
  if (!store.listPage) throw new Error("paginated platform blob listing is required for orphan cleanup");
  const now = (options.now ?? new Date()).getTime();
  if (!Number.isFinite(now)) throw new Error("invalid orphan cleanup clock");
  const oldestAllowedCreationTime = now - PROJECT_RESOURCE_FILE_BLOB_MINIMUM_AGE_MS;
  const listPage = store.listPage.bind(store);
  const scope = { ...tenant, namespace, projectId, resourceId };
  const outcome = await withProjectResourceFileBlobFence(options.persistence, scope, async () => {
    // Check references and age under the fence that covers uploads from staging through manifest commit.
    const { activeBlobRefs, retainedBlobRefs } = await listProjectResourceFileBlobReferences(filePersistence, scope);
    const orphanBlobRefs = new Set<string>();
    let skippedRecentOrUnknownAgeBlobs = 0;
    const scannedBlobs = await scanProjectResourceBlobCollection(listPage, collection, blob => {
      if (retainedBlobRefs.has(blob.blobRef)) return;
      const createdAt = blob.createdAt ? Date.parse(blob.createdAt) : Number.NaN;
      if (Number.isFinite(createdAt) && createdAt <= oldestAllowedCreationTime) {
        orphanBlobRefs.add(blob.blobRef);
      } else {
        skippedRecentOrUnknownAgeBlobs += 1;
      }
    });
    const deletedBlobRefs: string[] = [];
    for (const blobRef of orphanBlobRefs) {
      await options.assertDeletionLease?.();
      if (await store.delete(blobRef)) deletedBlobRefs.push(blobRef);
    }
    return {
      activeManifestBlobRefs: activeBlobRefs.size,
      retainedManifestBlobRefs: retainedBlobRefs.size,
      skippedRecentOrUnknownAgeBlobs,
      deletedBlobRefs,
      deletedBlobs: deletedBlobRefs.length,
      orphanCandidates: orphanBlobRefs.size,
      scannedBlobs
    };
  });

  const remainingBlobs = await scanProjectResourceBlobCollection(listPage, collection);
  return { ...outcome, remainingBlobs };
}

async function listProjectResourceFileBlobReferences(
  filePersistence: PlatformProjectResourceFilePersistence,
  { namespace, projectId, resourceId, ...tenant }: BlobMutationScope
) {
  if (!filePersistence.getFileStorageReference || !filePersistence.listRetainedBlobReferences) {
    throw new Error("complete retained blob references are required for orphan cleanup");
  }
  const activeBlobRefs = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let filePageCount = 0;
  let scannedFileRecords = 0;
  do {
    filePageCount += 1;
    if (filePageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the file page budget");
    }
    const page = await filePersistence.listFiles(namespace, projectId, resourceId, {
      ...tenant,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    if (scannedFileRecords + page.files.length > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the file record budget");
    }
    scannedFileRecords += page.files.length;
    for (const file of page.files) {
      const manifest = await filePersistence.getFileStorageReference(namespace, projectId, resourceId, file.fileId, tenant);
      const blobRef = manifest?.storage.kind === "blob-ref" ? manifest.storage.blobRef : undefined;
      if (blobRef) activeBlobRefs.add(blobRef);
    }
    cursor = nextProjectResourceFilePaginationCursor(
      page.nextCursor,
      seenCursors,
      "project resource file blob cleanup"
    );
  } while (cursor);

  const retainedBlobRefs = new Set(activeBlobRefs);
  cursor = undefined;
  seenCursors.clear();
  let retainedPageCount = 0;
  let retainedReferenceCount = 0;
  do {
    if (++retainedPageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the retained reference page budget");
    }
    const page = await filePersistence.listRetainedBlobReferences(namespace, projectId, resourceId, {
      ...tenant, limit: 500, ...(cursor ? { cursor } : {})
    });
    retainedReferenceCount += page.blobRefs.length;
    if (retainedReferenceCount > PROJECT_RESOURCE_FILE_BLOB_CLEANUP_SCAN_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the retained reference record budget");
    }
    for (const blobRef of page.blobRefs) retainedBlobRefs.add(blobRef);
    cursor = nextProjectResourceFilePaginationCursor(page.nextCursor, seenCursors, "retained blob reference");
  } while (cursor);

  return { activeBlobRefs, retainedBlobRefs };
}

async function scanProjectResourceBlobCollection(
  listPage: NonNullable<PlatformBlobStore["listPage"]>,
  collection: string,
  visit?: (blob: PlatformBlobListItem) => void
): Promise<number> {
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let blobCount = 0;
  let blobPageCount = 0;
  do {
    blobPageCount += 1;
    if (blobPageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the blob page budget");
    }
    const page = await listPage({
      collection,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    blobCount += page.blobs.length;
    if (blobCount > PROJECT_RESOURCE_FILE_BLOB_CLEANUP_SCAN_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the blob record budget");
    }
    for (const blob of page.blobs) {
      if (blob.collection !== collection) throw new Error("project resource file blob cleanup listed a different collection");
      visit?.(blob);
    }
    cursor = nextProjectResourceFilePaginationCursor(
      page.nextCursor,
      seenCursors,
      "project resource file blob cleanup"
    );
  } while (cursor);
  return blobCount;
}

