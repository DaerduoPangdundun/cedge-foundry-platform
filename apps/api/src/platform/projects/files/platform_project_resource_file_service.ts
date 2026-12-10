import {assertProjectResourceFileVisible as assertResourceVisible} from "./platform_project_resource_file_access.js";
import {streamProjectResourceFileAtTransaction} from "./platform_project_resource_file_history_stream.js";
import {
  PlatformMaterializationJobLeaseLostError,
  type PlatformMaterializationJobCompleteOperation
} from "../../../core/persistence/platform_materialization_persistence.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import type {
  PlatformDatasetKernelProjectionPublishResult
} from "../../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { PlatformPersistenceConflictError, rethrowConfiguredPersistenceError } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE, type PlatformFreeApplicationPublication } from "#shared/applications";
import type { PlatformProjectResourceFileAppendRequest } from "#shared/projects";
import { freeApplicationPublication } from "../../applications/publication/free_application_publication.js";
import { boundedFreeApplicationPublicationHistory } from "../../applications/publication/free_application_publication_history.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectFreeApplicationPublishRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileCompactionRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileLookupResponse,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceFileWriteResponse,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import { projectAccessIsElevated } from "../access/platform_project_access_elevation.js";
import { freeApplicationHasPublicationFiles } from "../resources/platform_free_application_publication_guard.js";
import { validateProjectResourceParentFolder } from "../resources/platform_project_resource_hierarchy.js";
import { platformBuiltInContent } from "../../../core/runtime/platform_builtin_content.js";
import {
  maxStoredProjectResourceFileBytes,
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  assertResourceFilesAvailable,
  assertSafeId,
  nextProjectUpdateTimestamp,
  nowIso,
  projectActor,
  resourceFileAppendProjectionPlan,
  resourceFileBranchListResponse,
  resourceFileBranchResponse,
  resourceFileCompactionProjectionPlan,
  resourceFileCompactionResponse,
  resourceFileListResponse,
  resourceFileTransactionListResponse,
  resourceFileWriteResponse,
  withoutResourceFileReferences
} from "../model/platform_project_model.js";
import {
  readProjectResourceFileAtTransaction,
  replaceProjectResourceFiles
} from "./platform_project_resource_file_snapshots.js";
import { stageProjectResourceFileCandidate } from "./platform_project_resource_file_candidates.js";
import { withProjectResourceFileBlobFence } from "./platform_project_resource_blobs.js";
import {
  commitPipelineDatasetOutputFiles,
  pipelineDatasetManifestSha256,
  readPipelineDatasetOutputCommit
} from "./platform_project_pipeline_dataset_output.js";
import {readProjectObjectEditCommit, listProjectObjectEditCommits} from "../model/platform_project_object_edit_journal.js";
import {
  PROJECTS_AREA,
  appendedResourceFileCount,
  appendedResourceFileNames,
  assertResourceProjectPermission,
  assertResourceProjectReadPermission,
  builtInProjectResourceRecords,
  confirmedProjectResourceFileProjectionPublish,
  createResourceFileBranchRecord,
  listAllResourceFileRecords,
  listResourceFileBranchRecords,
  listResourceFileRecords,
  listResourceFileTransactionRecords,
  localBlobStoreForProjectFiles,
  projectNamespace,
  projectResourceFileAppendTransactionId,
  projectResourceFileCompactionTransactionId,
  projectResourceFileDatasetKernelRead,
  projectResourceFileMetadataFromStorageManifest,
  projectTenant,
  readResourceFileContent,
  readResourceFileMetadata,
  readResourceFileStorageManifest,
  readResourceRecord,
  readManageableProjectForUpdate,
  requireProjectPersistence,
  requireProjectResourceFilePersistence,
  resourceFileCount,
  resourceWriteOperations,
  verifiedProjectResourceFileBlobStream,
  writeResourceRecordWithDatasetKernelProjection
} from "../model/platform_projects_helpers.js";

type ResourceFileService = Pick<
  PlatformProjectService,
  | "getResourceFileMetadata"
  | "listResourceFiles"
  | "listResourceFileBranches"
  | "createResourceFileBranch"
  | "listResourceFileTransactions"
  | "findResourceFileBySha256"
  | "appendResourceFiles"
  | "commitFreeApplicationPublication"
  | "commitPipelineDatasetOutputFiles"
  | "readPipelineDatasetOutputCommit"
  | "replaceResourceFiles"
  | "getResourceObjectEditCommit"
  | "listResourceObjectEditCommits"
  | "stageResourceFiles"
  | "compactResourceFiles"
  | "readResourceFile"
  | "readResourceFileAtTransaction"
  | "streamResourceFileAtTransaction"
  | "streamResourceFile"
>;

interface ResourceFileServiceContext {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export type ProjectResourceFileCompactionDetails = Pick<PlatformProjectResourceFileCompactionResponse,
  "projectId" | "resourceId" | "transactionId" | "fileCount">;

export const PREPARE_PROJECT_RESOURCE_FILE_COMPACTION_COMPLETION = Symbol("prepare project file compaction completion");

interface ResourceFileCompactionRequest extends PlatformProjectResourceFileCompactionRequest, PlatformProjectAccessOptions {
  [PREPARE_PROJECT_RESOURCE_FILE_COMPACTION_COMPLETION]?: (compaction: ProjectResourceFileCompactionDetails) =>
    PlatformMaterializationJobCompleteOperation;
}

async function nextFileTransactionTimestamp(
  persistence: PlatformPersistenceService | undefined,
  { namespace, projectId, resourceId, ...tenant }: ReturnType<typeof projectTenant> & {
    namespace: string;
    projectId: string;
    resourceId: string;
  },
  resourceUpdatedAt: string
): Promise<string> {
  const latest = await persistence?.projectResourceFiles?.listTransactions?.(namespace, projectId, resourceId, { ...tenant, limit: 1 });
  const timestamp = nextProjectUpdateTimestamp(resourceUpdatedAt);
  const previous = latest?.transactions[0]?.committedAt;
  return previous ? nextProjectUpdateTimestamp(previous, timestamp) : timestamp;
}

export function createPlatformProjectResourceFileService(
  context: ResourceFileServiceContext
): ResourceFileService {
  const { appRoot, storage, persistence } = context;
  type AppendRequest = PlatformProjectResourceFileAppendRequest & PlatformProjectAccessOptions;

  function appendFiles(projectId: string, resourceId: string, request: AppendRequest): Promise<PlatformProjectResourceFileWriteResponse>;
  function appendFiles(projectId: string, resourceId: string, request: AppendRequest,
    release: PlatformProjectFreeApplicationPublishRequest): Promise<PlatformFreeApplicationPublication>;
  async function appendFiles(
    projectId: string, resourceId: string, request: AppendRequest, release?: PlatformProjectFreeApplicationPublishRequest
  ): Promise<PlatformProjectResourceFileWriteResponse | PlatformFreeApplicationPublication> {
    assertSafeId(projectId, "invalid project id");
    assertSafeId(resourceId, "invalid resource id");
    const actor = projectActor(request.actor);
    if (!projectAccessIsElevated(request, "resource.files.write", { projectId, resourceId })) {
      await assertResourceProjectPermission(appRoot, projectId, actor, "update", request.actorGroups, storage, persistence, request, resourceId);
    }
    const blobScope = { namespace: projectNamespace(storage), projectId, resourceId, ...projectTenant(request) };
    return withProjectResourceFileBlobFence(persistence, blobScope, async () => {
      const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
      if (!existing) throw new PlatformProjectError("resource not found", 404);
      if (existing.status === "archived") throw new PlatformProjectError("resource is archived", 410);
      assertResourceFilesAvailable(existing);
      if (release) {
        if (existing.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE) throw new PlatformProjectError("resource is not a free application", 409);
        await readManageableProjectForUpdate(appRoot, projectId, actor, request.actorGroups,
          projectAccessIsElevated(request, "project.manage", { projectId }), storage, persistence, request);
        if (existing.updatedAt !== release.expectedUpdatedAt) throw new PlatformProjectError("application source changed during build", 409);
      }
      const at = await nextFileTransactionTimestamp(persistence, blobScope, existing.updatedAt);
      const transactionId = projectResourceFileAppendTransactionId();
      const uploadedFiles = normalizeUploadedProjectResourceFiles(request.files, projectId, resourceId, actor, at);
      if (!uploadedFiles.length) throw new PlatformProjectError("uploaded files are required", 400);
      const appendedFiles = uploadedFiles.map(projectResourceFileMetadata);
      const existingFiles = resourceFileCount(existing)
        ? (existing.files ?? await listAllResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, request))
        : [];
      const updatedResource: PlatformProjectResourceRecord = {
        ...withoutResourceFileReferences(existing),
        fileCount: appendedResourceFileCount(existing, appendedFiles),
        updatedAt: at,
        updatedBy: actor
      };
      const fileNames = appendedResourceFileNames(existing, appendedFiles);
      if (fileNames) updatedResource.fileNames = fileNames;
      else delete updatedResource.fileNames;

      let publication: PlatformFreeApplicationPublication | undefined;
      if (release) {
        const previous = freeApplicationPublication(existing);
        if (release.publication.version !== (previous?.version ?? 0) + 1) {
          throw new PlatformProjectError("application publication changed during build", 409);
        }
        const byFileId = new Map(existingFiles.map((file) => [file.fileId, file]));
        const sources = release.publication.sourceFiles;
        if (existingFiles.length !== resourceFileCount(existing) || !sources.length || sources.some(({ fileId, path, sha256 }) => {
          const file = byFileId.get(fileId);
          return !file || file.fileName !== path || file.sha256 !== sha256;
        })) {
          throw new PlatformProjectError("application source changed during build", 409);
        }
        const artifact = appendedFiles[0]!;
        if (artifact.sha256 !== release.artifact.sha256) throw new PlatformProjectError("application build artifact integrity check failed", 409);
        publication = {
          ...release.publication,
          artifact: { fileId: artifact.fileId, transactionId, sha256: artifact.sha256 },
          publishedAt: at,
          publishedBy: actor
        };
        updatedResource.status = "active";
        updatedResource.metadata = {
          ...(existing.metadata ?? {}),
          freeApplicationPublication: publication,
          freeApplicationPublicationHistory: boundedFreeApplicationPublicationHistory(existing.metadata?.freeApplicationPublicationHistory, previous)
        };
        if (!freeApplicationPublication(updatedResource)) throw new PlatformProjectError("application publication is invalid", 409);
        await validateProjectResourceParentFolder(updatedResource, (parentFolderId) =>
          readResourceRecord(appRoot, projectId, parentFolderId, storage, persistence, request));
      }

      const activeViewFiles = [...existingFiles, ...appendedFiles];
      const writeProjection = resourceFileAppendProjectionPlan({
        projectId, resourceId, transactionId, committedAt: at, createdBy: actor, appendedFiles, activeViewFiles
      });
      const projectionPublish = await writeResourceRecordWithDatasetKernelProjection({
        appRoot,
        resource: updatedResource,
        eventType: "project.resource.files.appended",
        storage,
        persistence,
        uploadedFiles,
        tenantScope: request,
        fileWriteMode: "append",
        fileTransaction: {
          transactionId,
          committedAt: at,
          ...(release ? {
            expectedSourceTransactionId: release.publication.sourceTransactionId,
            expectedSourceTransactionCommittedAt: release.sourceTransactionCommittedAt
          } : {})
        },
        writeProjection,
        ...(release ? {
          expectedUpdatedAt: release.expectedUpdatedAt,
          additionalOperations: resourceWriteOperations(updatedResource, "project.resource.updated", storage, [], false, request)
            .filter((operation) => operation.kind === "event.append"),
          // The atomic write persists the known artifact seal and active view. No readback is needed to form the receipt.
          confirmActiveView: false
        } : {})
      });
      if (publication) return publication;
      const confirmed = confirmedProjectResourceFileProjectionPublish(projectionPublish, writeProjection);
      return resourceFileWriteResponse({
        files: appendedFiles,
        total: updatedResource.fileCount ?? appendedFiles.length,
        limit: appendedFiles.length
      }, {
        kernelFiles: activeViewFiles,
        transactionId,
        transactionCommittedAt: at,
        writeProjection,
        publishReceipt: confirmed.publishReceipt,
        activeView: confirmed.activeView
      });
    });
  }

  return {
    listResourceObjectEditCommits: async (projectId, resourceId, options) => {
      if (!projectAccessIsElevated(options, "resource.files.read", {projectId,resourceId})) {
        await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options, resourceId);
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      return listProjectObjectEditCommits(requireProjectPersistence(persistence), {
        namespace:projectNamespace(storage), ...projectTenant(options), projectId, resourceId
      }, options.afterSequence);
    },
    getResourceObjectEditCommit: async (projectId, resourceId, idempotencyKey, options) => {
      if (!projectAccessIsElevated(options, "resource.files.read", {projectId,resourceId})) {
        await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options, resourceId);
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      const commit = await readProjectObjectEditCommit(requireProjectPersistence(persistence), {
        namespace:projectNamespace(storage), ...projectTenant(options), projectId, resourceId
      }, idempotencyKey);
      if (commit && commit.actor !== options.actor) throw new PlatformProjectError("Object commit belongs to a different execution principal", 403);
      return commit;
    },
    getResourceFileMetadata: async (projectId, resourceId, fileId, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(resourceId, "invalid resource id");
      assertSafeId(fileId, "invalid file id");
      const access = { ...options };
      if (access.actorGroups) access.actorGroups = [...access.actorGroups];
      if (access.actorPermissions) access.actorPermissions = [...access.actorPermissions];
      if (access.actorMarkingIds) access.actorMarkingIds = [...access.actorMarkingIds];
      if (!projectAccessIsElevated(access, "resource.files.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(
          appRoot, projectId, access.actor, access.actorGroups, storage, persistence, access, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, access);
      if (!resource || resource.projectId !== projectId || resource.resourceId !== resourceId)
        throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, access);
      assertResourceFilesAvailable(resource);
      const file = await readResourceFileMetadata(appRoot, projectId, resourceId, fileId, storage, persistence, access);
      if (file && (file.projectId !== projectId || file.resourceId !== resourceId || file.fileId !== fileId
        || typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(file.sha256)
        || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0))
        throw new PlatformProjectError("resource file identity changed", 409);
      return file ? structuredClone(file) : null;
    },

    listResourceFiles: async (projectId, resourceId, options = {}) => {
      if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(
          appRoot,
          projectId,
          options.actor,
          options.actorGroups,
          storage,
          persistence,
          options, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      const page = await listResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, options);
      const datasetKernelRead = await projectResourceFileDatasetKernelRead(
        persistence,
        storage,
        projectId,
        resourceId,
        options
      );
      return resourceFileListResponse(page, datasetKernelRead ? {
        ...(datasetKernelRead.activeView ? { activeView: datasetKernelRead.activeView } : {}),
        kernelRead: datasetKernelRead.kernelRead
      } : {});
    },

    findResourceFileBySha256: async (
      projectId,
      sha256,
      options = {}
    ): Promise<PlatformProjectResourceFileLookupResponse> => {
      assertSafeId(projectId, "invalid project id");
      const normalizedSha256 = sha256.trim().toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(normalizedSha256)) {
        throw new PlatformProjectError("invalid sha256", 400);
      }
      if (!projectAccessIsElevated(options, "resource.files.read", { projectId })) {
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
      const candidates = await requireProjectResourceFilePersistence(requireProjectPersistence(persistence))
        .findFilesBySha256(projectNamespace(storage), projectId, normalizedSha256, projectTenant(options));
      let item = null;
      for (const candidate of candidates) {
        const resource = await readResourceRecord(appRoot, projectId, candidate.resourceId, storage, persistence, options);
        if (!resource || resource.status === "archived") continue;
        try {
          if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId: candidate.resourceId })) {
            await assertResourceProjectReadPermission(
              appRoot,
              projectId,
              options.actor,
              options.actorGroups,
              storage,
              persistence,
              options,
              candidate.resourceId
            );
          }
          assertResourceVisible(resource, options);
          item = candidate;
          break;
        } catch (error) {
          if (error instanceof PlatformProjectError && (error.status === 403 || error.status === 404)) continue;
          throw error;
        }
      }
      return {
        ok: true,
        kind: "platform_project_resource_file_lookup",
        generatedAt: nowIso(),
        sha256: normalizedSha256,
        item
      };
    },

    listResourceFileBranches: async (
      projectId,
      resourceId,
      options = {}
    ): Promise<PlatformProjectResourceFileBranchListResponse> => {
      if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(
          appRoot,
          projectId,
          options.actor,
          options.actorGroups,
          storage,
          persistence,
          options, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      return resourceFileBranchListResponse(
        await listResourceFileBranchRecords(appRoot, projectId, resourceId, storage, persistence, options)
      );
    },

    createResourceFileBranch: async (
      projectId,
      resourceId,
      request
    ): Promise<PlatformProjectResourceFileBranchResponse> => {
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
          request, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      if (resource.status === "archived") throw new PlatformProjectError("resource is archived", 410);
      assertResourceFilesAvailable(resource);
      return resourceFileBranchResponse(await createResourceFileBranchRecord(
        projectId,
        resourceId,
        { ...request, actor },
        storage,
        persistence
      ));
    },

    listResourceFileTransactions: async (
      projectId,
      resourceId,
      options = {}
    ): Promise<PlatformProjectResourceFileTransactionResponse> => {
      if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(
          appRoot,
          projectId,
          options.actor,
          options.actorGroups,
          storage,
          persistence,
          options, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      return resourceFileTransactionListResponse(
        await listResourceFileTransactionRecords(appRoot, projectId, resourceId, storage, persistence, options)
      );
    },

    commitPipelineDatasetOutputFiles: (projectId, resourceId, request) =>
      commitPipelineDatasetOutputFiles(context, projectId, resourceId, request),

    readPipelineDatasetOutputCommit: (projectId, resourceId, transactionId, options) =>
      readPipelineDatasetOutputCommit(context, projectId, resourceId, transactionId, options),

    appendResourceFiles: appendFiles,

    commitFreeApplicationPublication: (projectId, resourceId, request) =>
      appendFiles(projectId, resourceId, {
        ...request,
        files: [{
          fileName: `.free-app/publications/${request.publication.version}-${request.artifact.sha256.slice(0, 12)}.html`,
          mimeType: "text/html",
          content: Buffer.from(request.artifact.html, "utf8")
        }]
      }, request),

    replaceResourceFiles: async (projectId, resourceId, request) => {
      return replaceProjectResourceFiles({
        appRoot,
        storage,
        persistence,
        projectId,
        resourceId,
        request
      });
    },

    stageResourceFiles: async (projectId, resourceId, request) => {
      return stageProjectResourceFileCandidate({
        appRoot,
        storage,
        persistence,
        projectId,
        resourceId,
        request
      });
    },

    compactResourceFiles: async (
      projectId,
      resourceId,
      request: ResourceFileCompactionRequest = {}
    ): Promise<PlatformProjectResourceFileCompactionResponse> => {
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
          request, resourceId
        );
      }
      const namespace = projectNamespace(storage);
      const tenant = projectTenant(request);
      const blobScope = { namespace, projectId, resourceId, ...tenant };
      return withProjectResourceFileBlobFence(persistence, blobScope, async () => {
        const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
        if (!existing) throw new PlatformProjectError("resource not found", 404);
        if (existing.status === "archived") throw new PlatformProjectError("resource is archived", 410);
        assertResourceFilesAvailable(existing);

        if (existing.resourceType === "runtime-free-application" && freeApplicationHasPublicationFiles(existing.metadata)) {
          throw new PlatformProjectError("published free application file history must be retained", 409);
        }

        const persistenceService = requireProjectPersistence(persistence);
        requireProjectResourceFilePersistence(persistenceService);
        const transactionId = projectResourceFileCompactionTransactionId();
        const committedAt = await nextFileTransactionTimestamp(persistenceService, blobScope, existing.updatedAt);
        const compactedFiles = resourceFileCount(existing)
          ? (existing.files ?? await listAllResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, request))
          : [];
        const pipelineOutput = existing.resourceType === "dataset"
          ? existing.metadata?.pipelineOutput as { executionId?: unknown; fileTransactionId?: unknown; fileManifestSha256?: unknown } | undefined
          : undefined;
        // A later Pipeline write needs to be able to verify the replacement head against the published manifest.
        if (typeof pipelineOutput?.executionId === "string" && (
          typeof pipelineOutput.fileTransactionId !== "string" || !pipelineOutput.fileTransactionId.trim()
          || pipelineOutput.fileManifestSha256 !== pipelineDatasetManifestSha256(compactedFiles)
        )) {
          throw new PlatformProjectError("Pipeline Dataset file history requires a verified manifest before compaction", 409);
        }
        const fileCount = compactedFiles.length;
        const writeProjection = resourceFileCompactionProjectionPlan({
          projectId,
          resourceId,
          transactionId,
          committedAt,
          compactedBy: actor,
          files: compactedFiles
        });
        const completion = request[PREPARE_PROJECT_RESOURCE_FILE_COMPACTION_COMPLETION]?.({
          projectId, resourceId, transactionId, fileCount
        });
        if (completion && completion.namespace !== namespace) {
          throw new Error("project resource file compaction must use the job's storage namespace");
        }
        let projectionPublish: PlatformDatasetKernelProjectionPublishResult;
        try {
          projectionPublish = await commitPlatformDatasetKernelProjectionWriteBatch(persistenceService, [
            // Check the lease before changing history so losing it aborts the batch.
            ...(completion ? [completion] : []),
            {
              kind: "project-resource-files.compact",
              namespace,
              ...tenant,
              projectId,
              resourceId,
              expectedResourceUpdatedAt: existing.updatedAt,
              transactionId,
              committedAt,
              compactedBy: actor
            },
            {
              kind: "event.append",
              event: {
                namespace,
                ...tenant,
                area: PROJECTS_AREA,
                eventType: "project.resource.files.compacted",
                recordId: resourceId,
                payload: {
                  event: "project.resource.files.compacted",
                  projectId,
                  resourceId,
                  transactionId,
                  fileCount,
                  compactedAt: committedAt,
                  compactedBy: actor
                }
              }
            }
          ], writeProjection, {
            namespace,
            ...tenant
          });
        } catch (error) {
          if (error instanceof PlatformMaterializationJobLeaseLostError) throw error;
          if (error instanceof PlatformPersistenceConflictError) throw new PlatformProjectError(error.message, 409);
          rethrowConfiguredPersistenceError(persistenceService, error, "Compact platform project resource files");
          throw error;
        }
        return resourceFileCompactionResponse({
          projectId,
          resourceId,
          transactionId,
          committedAt,
          createdBy: actor,
          fileCount,
          writeProjection,
          ...confirmedProjectResourceFileProjectionPublish(projectionPublish, writeProjection)
        });
      });
    },

    readResourceFile: async (projectId, resourceId, fileId, options = {}) => {
      if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(
          appRoot,
          projectId,
          options.actor,
          options.actorGroups,
          storage,
          persistence,
          options, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      const file = await readResourceFileContent(
        appRoot,
        projectId,
        resourceId,
        fileId,
        storage,
        persistence,
        options
      );
      if (!file) throw new PlatformProjectError("resource file not found", 404);
      return file;
    },

    readResourceFileAtTransaction: async (
      projectId,
      resourceId,
      transactionId,
      fileId,
      options = {}
    ) => {
      return readProjectResourceFileAtTransaction({
        appRoot,
        storage,
        persistence,
        projectId,
        resourceId,
        transactionId,
        fileId,
        options
      });
    },

    streamResourceFileAtTransaction: (projectId, resourceId, transactionId, fileId, options = {}) =>
      streamProjectResourceFileAtTransaction({...context, projectId, resourceId, transactionId, fileId, options}),

    streamResourceFile: async (projectId, resourceId, fileId, options = {}) => {
      if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(
          appRoot,
          projectId,
          options.actor,
          options.actorGroups,
          storage,
          persistence,
          options, resourceId
        );
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource) throw new PlatformProjectError("resource not found", 404);
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      if (platformBuiltInContent().project?.isFileResource(projectId, resourceId)) {
        throw new PlatformProjectError("streaming file persistence is not available", 501);
      }
      const fileMetadata = await readResourceFileMetadata(
        appRoot,
        projectId,
        resourceId,
        fileId,
        storage,
        persistence,
        options
      );
      if (!fileMetadata) throw new PlatformProjectError("resource file not found", 404);
      const storageManifest = await readResourceFileStorageManifest(
        appRoot,
        projectId,
        resourceId,
        fileId,
        storage,
        persistence,
        options
      );
      if (storageManifest?.storage.kind === "blob-ref") {
        const blobRef = storageManifest.storage.blobRef;
        if (!blobRef) throw new PlatformProjectError("resource file blob reference is missing", 500);
        const maxFileBytes = maxStoredProjectResourceFileBytes();
        if (
          !Number.isSafeInteger(storageManifest.sizeBytes)
          || storageManifest.sizeBytes < 0
          || storageManifest.sizeBytes > maxFileBytes
        ) {
          throw new PlatformProjectError("resource file integrity check failed", 500);
        }
        return {
          file: projectResourceFileMetadataFromStorageManifest(storageManifest),
          contentStream: verifiedProjectResourceFileBlobStream(
            localBlobStoreForProjectFiles(appRoot, storage).stream(blobRef),
            storageManifest.sizeBytes,
            maxFileBytes,
            storageManifest.sha256
          )
        };
      }

      const persistenceService = requireProjectPersistence(persistence);
      const filePersistence = requireProjectResourceFilePersistence(persistenceService);
      if (!filePersistence.streamFile) {
        throw new PlatformProjectError("streaming file persistence is not available", 501);
      }
      return {
        file: fileMetadata,
        contentStream: filePersistence.streamFile(
          projectNamespace(storage),
          projectId,
          resourceId,
          fileId,
          projectTenant(options)
        )
      };
    }
  };
}
