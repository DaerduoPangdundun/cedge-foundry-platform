import {assertProjectResourceFileVisible} from "./platform_project_resource_file_access.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileReplacement,
  PlatformProjectResourceFileWriteResponse
} from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import { projectAccessIsElevated } from "../access/platform_project_access_elevation.js";
import {
  normalizeUploadedProjectResourceFiles,
  FREE_APPLICATION_SOURCE_UPLOAD_LIMITS,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  assertResourceFilesAvailable,
  assertSafeId,
  nextProjectUpdateTimestamp,
  nowIso,
  projectActor,
  resourceFileReplaceProjectionPlan,
  resourceFileWriteResponse,
  withoutResourceFileReferences
} from "../model/platform_project_model.js";
import {
  assertResourceProjectPermission,
  assertResourceProjectReadPermission,
  confirmedProjectResourceFileProjectionPublish,
  projectResourceFileSnapshotTransactionId,
  readResourceRecord,
  resourceWriteOperations,
  writeResourceRecordWithDatasetKernelProjection
} from "../model/platform_projects_helpers.js";
import { withProjectResourceFileBlobFence } from "./platform_project_resource_blobs.js";
import { readResourceFileContentAtTransaction } from "./platform_project_resource_file_history.js";
import {projectObjectEditTransactionId, projectObjectEditJournalOperation, requirePreparedProjectObjectEditWrite} from "../model/platform_project_object_edit_journal.js";
import {listResourceFileTransactionRecords, projectNamespace, projectTenant} from "../model/platform_projects_helpers.js";

interface ProjectResourceFileSnapshotContext {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export async function replaceProjectResourceFiles(input: ProjectResourceFileSnapshotContext & {
  projectId: string;
  resourceId: string;
  request: PlatformProjectResourceFileReplacement;
}): Promise<PlatformProjectResourceFileWriteResponse> {
  const { appRoot, storage, persistence, projectId, resourceId, request } = input;
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const actor = projectActor(request.actor);
  if (!projectAccessIsElevated(request, "resource.files.write", { projectId, resourceId })) {
    await assertResourceProjectPermission(
      appRoot,
      projectId,
      actor,
      "update",
      request.actorGroups,
      storage,
      persistence,
      request,
      resourceId
    );
  }
  const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
  if (!existing) throw new PlatformProjectError("resource not found", 404);
  if (existing.status === "archived") throw new PlatformProjectError("resource is archived", 410);
  assertResourceFilesAvailable(existing);
  if (request.expectedUpdatedAt && request.expectedUpdatedAt !== existing.updatedAt) {
    throw new PlatformProjectError("project resource changed since it was loaded", 409);
  }
  const { objectEdit, freeApplicationSource } = request;
  if (freeApplicationSource && (existing.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE
    || !request.expectedUpdatedAt || objectEdit || request.activationEvidence)) {
    throw new PlatformProjectError("Free App source replacement requires a matching resource revision", 409);
  }
  const sourceHead = freeApplicationSource?.expectedHead;
  const at = existing.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE
    ? nextProjectUpdateTimestamp(existing.updatedAt, sourceHead ? nextProjectUpdateTimestamp(sourceHead.committedAt) : undefined)
    : nowIso();
  if (objectEdit) {
    requirePreparedProjectObjectEditWrite(objectEdit);
    if (!request.expectedUpdatedAt) throw new PlatformProjectError("Object edit journaling requires the source resource revision", 409);
    if (request.activationEvidence) throw new PlatformProjectError("Object edits and generated-resource activation require distinct governed commits", 422);
  }
  const journalScope = {namespace:projectNamespace(storage), ...projectTenant(request), projectId, resourceId};
  const transactionId = objectEdit ? projectObjectEditTransactionId(journalScope, objectEdit.idempotencyKey)
    : request.transactionId ?? projectResourceFileSnapshotTransactionId();
  if (objectEdit && request.transactionId && request.transactionId !== transactionId)
    throw new PlatformProjectError("Object edit transaction identity differs from the execution key", 409);
  const previousTransactions = objectEdit
    ? await listResourceFileTransactionRecords(appRoot, projectId, resourceId, storage, persistence, {...request, limit:1}) : undefined;
  assertSafeId(transactionId, "invalid resource file transaction id");
  // Source snapshots have their own count and byte budget. Ordinary resource
  // uploads retain the existing ten-file limit.
  const uploadedFiles = normalizeUploadedProjectResourceFiles(request.files, projectId, resourceId, actor, at,
    existing.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE ? FREE_APPLICATION_SOURCE_UPLOAD_LIMITS : undefined);
  if (!uploadedFiles.length) throw new PlatformProjectError("uploaded files are required", 400);
  const replacementFiles = uploadedFiles.map(projectResourceFileMetadata);
  const draft = freeApplicationSource?.draft;
  const updatedResource = {
    ...withoutResourceFileReferences(existing),
    ...(draft !== undefined ? { metadata: { ...existing.metadata, freeApplicationDraft: draft } } : {}),
    ...(objectEdit ? {metadata:{...existing.metadata, ...objectEdit.metadataPatch}} : {}),
    ...(request.activationEvidence ? {
      metadata: {
        ...(existing.metadata ?? {}),
        generatedJoinTableActivation: request.activationEvidence
      }
    } : {}),
    fileCount: replacementFiles.length,
    fileNames: replacementFiles.map((file) => file.fileName),
    updatedAt: at,
    updatedBy: actor
  };
  const additionalOperations = objectEdit
    ? [projectObjectEditJournalOperation(journalScope, objectEdit, actor, at, previousTransactions?.transactions[0]?.transactionId ?? null)]
    : draft !== undefined
      ? resourceWriteOperations(updatedResource, "project.resource.updated", storage, [], false, request)
        .filter((operation) => operation.kind === "event.append")
      : undefined;
  const writeProjection = resourceFileReplaceProjectionPlan({
    projectId,
    resourceId,
    transactionId,
    committedAt: at,
    createdBy: actor,
    files: replacementFiles
  });
  const blobScope = { namespace: projectNamespace(storage), projectId, resourceId, ...projectTenant(request) };
  const projectionPublish = await withProjectResourceFileBlobFence(persistence, blobScope, () =>
    writeResourceRecordWithDatasetKernelProjection({
      appRoot,
      resource: updatedResource,
      eventType: "project.resource.files.replaced",
      storage,
      persistence,
      uploadedFiles,
      tenantScope: request,
      fileWriteMode: "replace",
      fileTransaction: {
        transactionId,
        committedAt: at,
        ...(sourceHead ? {
          expectedSourceTransactionId: sourceHead.transactionId,
          expectedSourceTransactionCommittedAt: sourceHead.committedAt
        } : {})
      },
      writeProjection,
      additionalOperations,
      expectedUpdatedAt: existing.updatedAt
    })
  );
  const confirmed = confirmedProjectResourceFileProjectionPublish(projectionPublish, writeProjection);
  return resourceFileWriteResponse({
    files: replacementFiles,
    total: replacementFiles.length,
    limit: replacementFiles.length
  }, {
    kernelFiles: replacementFiles,
    transactionId,
    transactionCommittedAt: at,
    writeProjection,
    publishReceipt: confirmed.publishReceipt,
    activeView: confirmed.activeView
  });
}

export async function readProjectResourceFileAtTransaction(
  input: ProjectResourceFileSnapshotContext & {
    projectId: string;
    resourceId: string;
    transactionId: string;
    fileId: string;
    options: PlatformProjectAccessOptions;
  }
): Promise<PlatformProjectResourceFileContentResponse> {
  const { appRoot, storage, persistence, projectId, resourceId, transactionId, fileId, options } = input;
  if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
    await assertResourceProjectReadPermission(
      appRoot,
      projectId,
      options.actor,
      options.actorGroups,
      storage,
      persistence,
      options,
      resourceId
    );
  }
  const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
  if (!resource) throw new PlatformProjectError("resource not found", 404);
  assertProjectResourceFileVisible(resource, options);
  assertResourceFilesAvailable(resource);
  const file = await readResourceFileContentAtTransaction(
    appRoot,
    projectId,
    resourceId,
    transactionId,
    fileId,
    storage,
    persistence,
    options
  );
  if (!file) throw new PlatformProjectError("historical resource file not found", 404);
  return file;
}
