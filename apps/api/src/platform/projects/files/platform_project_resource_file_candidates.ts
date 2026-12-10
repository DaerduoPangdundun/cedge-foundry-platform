import { randomUUID } from "node:crypto";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceFileCandidateResponse,
  PlatformProjectResourceFileStageRequest
} from "../platform_project_contract.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import { projectAccessIsElevated } from "../access/platform_project_access_elevation.js";
import {
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  assertResourceFilesAvailable,
  assertSafeId,
  projectActor,
  withoutInlineResourceFiles
} from "../model/platform_project_model.js";
import {
  PROJECTS_AREA,
  assertResourceProjectPermission,
  projectNamespace,
  projectTenant,
  readResourceRecord,
  requireProjectPersistence,
  requireProjectResourceFilePersistence,
  stageProjectResourceFileBlobs
} from "../model/platform_projects_helpers.js";
import { withProjectResourceFileBlobFence } from "./platform_project_resource_blobs.js";

interface CandidateContext {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export async function stageProjectResourceFileCandidate(input: CandidateContext & {
  projectId: string;
  resourceId: string;
  request: PlatformProjectResourceFileStageRequest & PlatformProjectAccessOptions;
}): Promise<PlatformProjectResourceFileCandidateResponse> {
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
  const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
  if (!resource) throw new PlatformProjectError("resource not found", 404);
  if (resource.status === "archived") throw new PlatformProjectError("resource is archived", 410);
  assertResourceFilesAvailable(resource);
  if (!request.expectedUpdatedAt) {
    throw new PlatformProjectError("expectedUpdatedAt is required", 400);
  }
  if (request.expectedUpdatedAt !== resource.updatedAt) {
    throw new PlatformProjectError("project resource changed since it was loaded", 409);
  }

  const committedAt = new Date().toISOString();
  const transactionId = `candidate-${randomUUID()}`;
  const branchName = `candidate/${transactionId}`;
  const uploadedFiles = normalizeUploadedProjectResourceFiles(
    request.files,
    projectId,
    resourceId,
    actor,
    committedAt
  );
  if (!uploadedFiles.length) throw new PlatformProjectError("uploaded files are required", 400);
  const persistenceService = requireProjectPersistence(persistence);
  requireProjectResourceFilePersistence(persistenceService);
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(request);
  const blobScope = { namespace, projectId, resourceId, ...tenant };
  const stagedFiles = await withProjectResourceFileBlobFence(persistenceService, blobScope, async () => {
    const staged = await stageProjectResourceFileBlobs(
      appRoot, storage, uploadedFiles, projectId, resourceId, request, resource.resourceType
    );
    try {
      await persistenceService.writeBatch([
        {
          kind: "project-resource.upsert",
          namespace,
          ...tenant,
          resource: withoutInlineResourceFiles(resource),
          expectedUpdatedAt: request.expectedUpdatedAt
        },
        {
          kind: "project-resource-files.stage",
          namespace,
          ...tenant,
          projectId,
          resourceId,
          transactionId,
          committedAt,
          branchName,
          files: staged
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...tenant,
            area: PROJECTS_AREA,
            eventType: "project.resource.files.candidate_staged",
            recordId: resourceId,
            payload: {
              event: "project.resource.files.candidate_staged",
              projectId,
              resourceId,
              transactionId,
              branchName,
              baseUpdatedAt: resource.updatedAt,
              fileCount: staged.length,
              stagedAt: committedAt,
              stagedBy: actor
            }
          }
        }
      ]);
    } catch (error) {
      if (isConflict(error)) {
        throw new PlatformProjectError("project resource changed since it was loaded", 409);
      }
      throw error;
    }
    return staged;
  });
  return {
    ok: true,
    kind: "platform_project_resource_file_candidate",
    generatedAt: committedAt,
    projectId,
    resourceId,
    baseUpdatedAt: resource.updatedAt,
    branchName,
    transaction: {
      projectId,
      resourceId,
      transactionId,
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt,
      createdAt: committedAt,
      createdBy: actor,
      fileCount: stagedFiles.length
    },
    files: stagedFiles.map(projectResourceFileMetadata)
  };
}

function isConflict(error: unknown): boolean {
  return error instanceof Error
    && (
      error.name === "PlatformPersistenceConflictError"
      || (error as Error & { status?: number }).status === 409
    );
}
