import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformProjectResourceFileBlob } from "./platform_project_resource_file_persistence.js";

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
