import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import type {PlatformStorageOptions} from "../../../core/persistence/platform_storage.js";
import type {PlatformProjectAccessOptions, PlatformProjectResourceFileStreamResponse} from "../platform_project_contract.js";
import {PlatformProjectError} from "../model/platform_project_errors.js";
import {assertProjectResourceFileVisible} from "./platform_project_resource_file_access.js";
import {assertResourceFilesAvailable, assertSafeId} from "../model/platform_project_model.js";
import {projectAccessIsElevated} from "../access/platform_project_access_elevation.js";
import {readProjectResourceFileHistoryStorage} from "./platform_project_resource_file_history.js";
import {maxStoredProjectResourceFileBytes} from "./platform_project_resource_file_model.js";
import {assertResourceProjectReadPermission, readResourceRecord, requireProjectPersistence, requireProjectResourceFilePersistence,
  projectNamespace, projectTenant, localBlobStoreForProjectFiles, projectResourceFileMetadataFromStorageManifest,
  verifiedProjectResourceFileBlobStream} from "../model/platform_projects_helpers.js";

async function* streamHistoricalBytea(content: Buffer): AsyncIterable<Buffer> {
  const chunkSize = 64 * 1024;
  for (let offset = 0; offset < content.length; offset += chunkSize) {
    yield content.subarray(offset, offset + chunkSize);
  }
}

/** Immutable transaction manifest streaming; never falls back to an unbounded historical Buffer read. */
export async function streamProjectResourceFileAtTransaction(input: {
  appRoot: string; storage: PlatformStorageOptions; persistence?: PlatformPersistenceService;
  projectId: string; resourceId: string; transactionId: string; fileId: string; options: PlatformProjectAccessOptions
}): Promise<PlatformProjectResourceFileStreamResponse> {
  const {appRoot, storage, persistence, projectId, resourceId, transactionId, fileId, options} = input;
  for (const [id, name] of [[projectId, "project"], [resourceId, "resource"], [transactionId, "transaction"], [fileId, "file"]]) assertSafeId(id, `invalid ${name} id`);
  if (!projectAccessIsElevated(options, "resource.files.read", {projectId, resourceId}))
    await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options, resourceId);
  const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
  if (!resource) throw new PlatformProjectError("resource not found", 404);
  assertProjectResourceFileVisible(resource, options);
  assertResourceFilesAvailable(resource);
  const files = requireProjectResourceFilePersistence(requireProjectPersistence(persistence));
  if (!files.readFileStorageAtTransaction && !files.getFileStorageReferenceAtTransaction) {
    throw new PlatformProjectError("historical streaming manifest is unavailable", 501);
  }
  const history = await readProjectResourceFileHistoryStorage(
    files, projectNamespace(storage), projectId, resourceId, transactionId, fileId, projectTenant(options)
  );
  if (!history) throw new PlatformProjectError("historical resource file not found", 404);
  const { manifest, sharedContent } = history;
  const maxFileBytes = maxStoredProjectResourceFileBytes();
  if (manifest.projectId !== projectId || manifest.resourceId !== resourceId || manifest.fileId !== fileId
    || !Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes < 0 || manifest.sizeBytes > maxFileBytes
    || !/^[a-f0-9]{64}$/.test(manifest.sha256)) throw new PlatformProjectError("resource file integrity check failed", 500);
  const file = projectResourceFileMetadataFromStorageManifest(manifest);
  if (sharedContent !== undefined) return { file, contentStream: streamHistoricalBytea(sharedContent) };
  let stream: AsyncIterable<Buffer>;
  if (manifest.storage.kind === "blob-ref" && manifest.storage.blobRef) {
    stream = localBlobStoreForProjectFiles(appRoot, storage).stream(manifest.storage.blobRef);
  } else if (manifest.storage.kind === "postgres-bytea" && typeof manifest.storage.metadata?.inlineContentBase64 === "string") {
    const encoded = manifest.storage.metadata.inlineContentBase64, maxInline = 2 * 1024 * 1024;
    if (manifest.sizeBytes > maxInline) throw new PlatformProjectError("historical bytea requires a native streaming port", 501);
    if (encoded.length > Math.ceil(maxInline / 3) * 4 || encoded.length % 4 !== 0
      || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new PlatformProjectError("resource file integrity check failed", 500);
    const content = Buffer.from(encoded, "base64");
    if (content.toString("base64") !== encoded) throw new PlatformProjectError("resource file integrity check failed", 500);
    stream = streamHistoricalBytea(content);
  } else throw new PlatformProjectError("historical file requires an immutable streaming manifest", 501);
  return { file, contentStream: verifiedProjectResourceFileBlobStream(stream, manifest.sizeBytes, maxFileBytes, manifest.sha256) };
}
