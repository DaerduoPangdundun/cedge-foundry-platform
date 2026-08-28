import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectResourceFileContentResponse } from "./platform_project_contract.js";
import { PlatformProjectError } from "./platform_project_errors.js";
import {
  assertProjectResourceFileContentIntegrity,
  maxUploadedProjectResourceFileBytes,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import { assertSafeId } from "./platform_project_model.js";
import type { ProjectTenantScope } from "./platform_projects_helpers.js";
import {
  localBlobStoreForProjectFiles,
  projectNamespace,
  projectResourceFileMetadataFromStorageManifest,
  projectTenant,
  readExactProjectResourceFileBlob,
  requireProjectPersistence,
  requireProjectResourceFilePersistence
} from "./platform_projects_helpers.js";

export async function readResourceFileContentAtTransaction(
  appRoot: string,
  projectId: string,
  resourceId: string,
  transactionId: string,
  fileId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectResourceFileContentResponse | null> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  assertSafeId(transactionId, "invalid transaction id");
  assertSafeId(fileId, "invalid file id");
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  const manifest = filePersistence.getFileStorageReferenceAtTransaction
    ? await filePersistence.getFileStorageReferenceAtTransaction(
        projectNamespace(storage),
        projectId,
        resourceId,
        transactionId,
        fileId,
        projectTenant(tenantScope)
      )
    : null;
  if (manifest?.storage.kind === "blob-ref") {
    const blobRef = manifest.storage.blobRef;
    if (!blobRef) throw new PlatformProjectError("resource file blob reference is missing", 500);
    const maxFileBytes = maxUploadedProjectResourceFileBytes();
    if (!Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes < 0 || manifest.sizeBytes > maxFileBytes) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    const content = await readExactProjectResourceFileBlob(
      localBlobStoreForProjectFiles(appRoot, storage).stream(blobRef),
      manifest.sizeBytes,
      maxFileBytes
    );
    assertProjectResourceFileContentIntegrity(manifest, content);
    return { file: projectResourceFileMetadataFromStorageManifest(manifest), content };
  }
  if (!filePersistence.readFileAtTransaction) return null;
  const file = await filePersistence.readFileAtTransaction(
    projectNamespace(storage),
    projectId,
    resourceId,
    transactionId,
    fileId,
    projectTenant(tenantScope)
  );
  if (!file) return null;
  assertProjectResourceFileContentIntegrity(file, file.content);
  return { file: projectResourceFileMetadata(file), content: file.content };
}
