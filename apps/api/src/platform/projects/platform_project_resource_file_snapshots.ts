import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileReplaceRequest,
  PlatformProjectResourceFileWriteResponse
} from "./platform_project_contract.js";
import { PlatformProjectError } from "./platform_project_errors.js";
import { projectAccessIsElevated } from "./platform_project_access_elevation.js";
import {
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  assertResourceFilesAvailable,
  assertSafeId,
  nowIso,
  projectActor,
  resourceFileReplaceProjectionPlan,
  resourceFileWriteResponse,
  withoutResourceFileReferences
} from "./platform_project_model.js";
import {
  assertResourceProjectPermission,
  assertResourceProjectReadPermission,
  confirmedProjectResourceFileProjectionPublish,
  projectResourceFileSnapshotTransactionId,
  readResourceRecord,
  writeResourceRecordWithDatasetKernelProjection
} from "./platform_projects_helpers.js";
import { readResourceFileContentAtTransaction } from "./platform_project_resource_file_history.js";

interface ProjectResourceFileSnapshotContext {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export async function replaceProjectResourceFiles(input: ProjectResourceFileSnapshotContext & {
  projectId: string;
  resourceId: string;
  request: PlatformProjectResourceFileReplaceRequest & PlatformProjectAccessOptions;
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
      request
    );
  }
  const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
  if (!existing) throw new PlatformProjectError("resource not found", 404);
  if (existing.status === "archived") throw new PlatformProjectError("resource is archived", 410);
  assertResourceFilesAvailable(existing);
  if (request.expectedUpdatedAt && request.expectedUpdatedAt !== existing.updatedAt) {
    throw new PlatformProjectError("project resource changed since it was loaded", 409);
  }
  const at = nowIso();
  const transactionId = request.transactionId ?? projectResourceFileSnapshotTransactionId();
  assertSafeId(transactionId, "invalid resource file transaction id");
  const uploadedFiles = normalizeUploadedProjectResourceFiles(request.files, projectId, resourceId, actor, at);
  if (!uploadedFiles.length) throw new PlatformProjectError("uploaded files are required", 400);
  const replacementFiles = uploadedFiles.map(projectResourceFileMetadata);
  const updatedResource = {
    ...withoutResourceFileReferences(existing),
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
  const writeProjection = resourceFileReplaceProjectionPlan({
    projectId,
    resourceId,
    transactionId,
    committedAt: at,
    createdBy: actor,
    files: replacementFiles
  });
  const projectionPublish = await writeResourceRecordWithDatasetKernelProjection({
    appRoot,
    resource: updatedResource,
    eventType: "project.resource.files.replaced",
    storage,
    persistence,
    uploadedFiles,
    tenantScope: request,
    fileWriteMode: "replace",
    fileTransaction: { transactionId, committedAt: at },
    writeProjection,
    expectedUpdatedAt: existing.updatedAt
  });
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
      options
    );
  }
  const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
  if (!resource) throw new PlatformProjectError("resource not found", 404);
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
