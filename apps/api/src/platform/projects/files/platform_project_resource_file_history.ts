import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformProjectResourceFileContentResponse } from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import {
  assertProjectResourceFileContentIntegrity,
  maxStoredProjectResourceFileBytes,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES,
  type PlatformProjectResourceFilePersistence,
  type PlatformProjectResourceFileStorageRead
} from "./platform_project_resource_file_persistence.js";
import { assertSafeId } from "../model/platform_project_model.js";
import type { ProjectTenantScope } from "../model/platform_projects_helpers.js";
import {
  localBlobStoreForProjectFiles,
  projectNamespace,
  projectResourceFileMetadataFromStorageManifest,
  projectTenant,
  readExactProjectResourceFileBlob,
  requireProjectPersistence,
  requireProjectResourceFilePersistence
} from "../model/platform_projects_helpers.js";

export async function readProjectResourceFileHistoryStorage(
  files: PlatformProjectResourceFilePersistence,
  namespace: string,
  projectId: string,
  resourceId: string,
  transactionId: string,
  fileId: string,
  tenant: PlatformTenantScope
): Promise<PlatformProjectResourceFileStorageRead | null> {
  if (files.readFileStorageAtTransaction) {
    const result = await files.readFileStorageAtTransaction(namespace, projectId, resourceId, transactionId, fileId, tenant);
    if (result?.sharedContent !== undefined) {
      const { manifest, sharedContent } = result;
      if (manifest.projectId !== projectId || manifest.resourceId !== resourceId || manifest.fileId !== fileId
        || manifest.storage.kind !== "postgres-bytea" || manifest.storage.blobRef !== undefined
        || Object.hasOwn(manifest.storage.metadata ?? {}, "inlineContentBase64")
        || !Buffer.isBuffer(sharedContent) || sharedContent.byteLength > MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES) {
        throw new PlatformProjectError("resource file integrity check failed", 500);
      }
      assertProjectResourceFileContentIntegrity(manifest, sharedContent);
    }
    return result;
  }
  const manifest = await files.getFileStorageReferenceAtTransaction?.(namespace, projectId, resourceId, transactionId, fileId, tenant);
  return manifest ? { manifest } : null;
}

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
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  const history = await readProjectResourceFileHistoryStorage(filePersistence, namespace, projectId, resourceId, transactionId, fileId, tenant);
  const manifest = history?.manifest;
  if (history?.sharedContent !== undefined) {
    return { file: projectResourceFileMetadataFromStorageManifest(history.manifest), content: history.sharedContent };
  }
  if (manifest?.storage.kind === "blob-ref") {
    const blobRef = manifest.storage.blobRef;
    if (!blobRef) throw new PlatformProjectError("resource file blob reference is missing", 500);
    const maxFileBytes = maxStoredProjectResourceFileBytes();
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
  if (manifest?.storage.kind === "postgres-bytea" && typeof manifest.storage.metadata?.inlineContentBase64 === "string") {
    const encoded = manifest.storage.metadata.inlineContentBase64;
    const maxInlineBytes = 2 * 1024 * 1024;
    if (!Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes <= 0 || manifest.sizeBytes > maxInlineBytes
      || encoded.length > Math.ceil(maxInlineBytes / 3) * 4 || encoded.length % 4 !== 0
      || !/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded)) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    const content = Buffer.from(encoded, "base64");
    if (content.toString("base64") !== encoded) throw new PlatformProjectError("resource file integrity check failed", 500);
    assertProjectResourceFileContentIntegrity(manifest, content);
    return { file: projectResourceFileMetadataFromStorageManifest(manifest), content };
  }
  if (!filePersistence.readFileAtTransaction) return null;
  const file = await filePersistence.readFileAtTransaction(
    namespace,
    projectId,
    resourceId,
    transactionId,
    fileId,
    tenant
  );
  if (!file) return null;
  assertProjectResourceFileContentIntegrity(file, file.content);
  return { file: projectResourceFileMetadata(file), content: file.content };
}
