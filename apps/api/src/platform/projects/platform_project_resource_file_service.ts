import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import type {
  PlatformDatasetKernelProjectionPublishResult
} from "../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { rethrowConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "./platform_project_contract.js";
import { PlatformProjectError } from "./platform_project_errors.js";
import { projectAccessIsElevated } from "./platform_project_access_elevation.js";
import { isOfficialDemoBuiltInFileResource } from "./platform_project_official_demo.js";
import {
  maxUploadedProjectResourceFileBytes,
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  assertResourceFilesAvailable,
  assertSafeId,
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
} from "./platform_project_model.js";
import {
  readProjectResourceFileAtTransaction,
  replaceProjectResourceFiles
} from "./platform_project_resource_file_snapshots.js";
import { stageProjectResourceFileCandidate } from "./platform_project_resource_file_candidates.js";
import {
  PROJECTS_AREA,
  appendedResourceFileCount,
  appendedResourceFileNames,
  assertResourceProjectPermission,
  assertResourceProjectReadPermission,
  BUILT_IN_RESOURCE_PROJECT_IDS,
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
  requireProjectPersistence,
  requireProjectResourceFilePersistence,
  resourceFileCount,
  verifiedProjectResourceFileBlobStream,
  writeResourceRecordWithDatasetKernelProjection
} from "./platform_projects_helpers.js";

type ResourceFileService = Pick<
  PlatformProjectService,
  | "listResourceFiles"
  | "listResourceFileBranches"
  | "createResourceFileBranch"
  | "listResourceFileTransactions"
  | "appendResourceFiles"
  | "replaceResourceFiles"
  | "stageResourceFiles"
  | "compactResourceFiles"
  | "readResourceFile"
  | "readResourceFileAtTransaction"
  | "streamResourceFile"
>;

interface ResourceFileServiceContext {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

function assertResourceVisible(
  resource: PlatformProjectResourceRecord,
  options: PlatformProjectAccessOptions
): void {
  if (!BUILT_IN_RESOURCE_PROJECT_IDS.has(resource.projectId)) return;
  const builtInIds = new Set(
    builtInProjectResourceRecords(resource.projectId).map((candidate) => candidate.resourceId)
  );
  if (!builtInIds.has(resource.resourceId) && !projectAccessIsElevated(options, "resource.files.read", {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType
  })) {
    throw new PlatformProjectError("resource not found", 404);
  }
}

export function createPlatformProjectResourceFileService(
  context: ResourceFileServiceContext
): ResourceFileService {
  const { appRoot, storage, persistence } = context;
  return {
    listResourceFiles: async (projectId, resourceId, options = {}) => {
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
          options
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
          request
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
          options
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

    appendResourceFiles: async (projectId, resourceId, request) => {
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
      const at = nowIso();
      const transactionId = projectResourceFileAppendTransactionId();
      const uploadedFiles = normalizeUploadedProjectResourceFiles(
        request.files,
        projectId,
        resourceId,
        actor,
        at
      );
      if (!uploadedFiles.length) throw new PlatformProjectError("uploaded files are required", 400);
      const appendedFiles = uploadedFiles.map(projectResourceFileMetadata);
      const existingFiles = resourceFileCount(existing)
        ? (existing.files ?? await listAllResourceFileRecords(
            appRoot,
            projectId,
            resourceId,
            storage,
            persistence,
            request
          ))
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
      const writeProjection = resourceFileAppendProjectionPlan({
        projectId,
        resourceId,
        transactionId,
        committedAt: at,
        createdBy: actor,
        appendedFiles,
        activeViewFiles: [...existingFiles, ...appendedFiles]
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
        fileTransaction: { transactionId, committedAt: at },
        writeProjection
      });
      const confirmed = confirmedProjectResourceFileProjectionPublish(projectionPublish, writeProjection);
      return resourceFileWriteResponse({
        files: appendedFiles,
        total: updatedResource.fileCount ?? appendedFiles.length,
        limit: appendedFiles.length
      }, {
        kernelFiles: [...existingFiles, ...appendedFiles],
        transactionId,
        transactionCommittedAt: at,
        writeProjection,
        publishReceipt: confirmed.publishReceipt,
        activeView: confirmed.activeView
      });
    },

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
      request = {}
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
          request
        );
      }
      const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
      if (!existing) throw new PlatformProjectError("resource not found", 404);
      if (existing.status === "archived") throw new PlatformProjectError("resource is archived", 410);
      assertResourceFilesAvailable(existing);

      const persistenceService = requireProjectPersistence(persistence);
      requireProjectResourceFilePersistence(persistenceService);
      const namespace = projectNamespace(storage);
      const tenant = projectTenant(request);
      const transactionId = projectResourceFileCompactionTransactionId();
      const committedAt = nowIso();
      const compactedFiles = resourceFileCount(existing)
        ? (existing.files ?? await listAllResourceFileRecords(
            appRoot,
            projectId,
            resourceId,
            storage,
            persistence,
            request
          ))
        : [];
      const fileCount = compactedFiles.length;
      const writeProjection = resourceFileCompactionProjectionPlan({
        projectId,
        resourceId,
        transactionId,
        committedAt,
        compactedBy: actor,
        files: compactedFiles
      });
      let projectionPublish: PlatformDatasetKernelProjectionPublishResult;
      try {
        projectionPublish = await commitPlatformDatasetKernelProjectionWriteBatch(persistenceService, [
          {
            kind: "project-resource-files.compact",
            namespace,
            ...tenant,
            projectId,
            resourceId,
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
        rethrowConfiguredPersistenceError(
          persistenceService,
          error,
          "Compact platform project resource files"
        );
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
          options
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

    streamResourceFile: async (projectId, resourceId, fileId, options = {}) => {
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
      assertResourceVisible(resource, options);
      assertResourceFilesAvailable(resource);
      if (isOfficialDemoBuiltInFileResource(projectId, resourceId)) {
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
        const maxFileBytes = maxUploadedProjectResourceFileBytes();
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
