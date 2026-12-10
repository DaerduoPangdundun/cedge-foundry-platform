import { createPlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import { PlatformMaterializationJobLeaseLostError } from "../../../core/persistence/platform_materialization_persistence.js";
import type {
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerResult
} from "../../../core/persistence/platform_materialization_worker.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformProjectService } from "../platform_project_contract.js";
import {
  projectNamespace,
  projectResourceFileBlobCollection,
  projectTenant,
  requireProjectResourceFilePersistence
} from "../model/platform_projects_helpers.js";
import { projectServiceAccessElevation } from "../access/platform_project_access_elevation.js";
import { cleanupProjectResourceFileOrphanBlobsWithStore } from "./platform_project_resource_blobs.js";
import {
  PREPARE_PROJECT_RESOURCE_FILE_COMPACTION_COMPLETION,
  type ProjectResourceFileCompactionDetails
} from "./platform_project_resource_file_service.js";

export function projectResourceFileCompactionMaterializationHandler(
  projects: PlatformProjectService
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!projects.compactResourceFiles) {
      throw new Error("project service does not expose resource file compaction");
    }
    if (job.kind !== "project_resource_compaction") {
      throw new Error("project resource file compaction handler received an unsupported job kind");
    }
    if (job.target.kind !== "project_resource" || !job.target.projectId || !job.target.resourceId) {
      throw new Error("project resource file compaction job must target a concrete project resource");
    }
    const prepareCompletion = context.prepareCompletion;
    const request = {
      ...projectServiceAccessElevation(
        "project-resource-file-materialization",
        "compact project resource file history",
        { projectId: job.target.projectId, resourceId: job.target.resourceId }
      ),
      actor: context.workerId,
      ...context.tenant,
      ...(prepareCompletion ? {
        [PREPARE_PROJECT_RESOURCE_FILE_COMPACTION_COMPLETION]: (result: ProjectResourceFileCompactionDetails) =>
          prepareCompletion(compactionOutcome(result))
      } : {})
    };
    const result = await projects.compactResourceFiles(job.target.projectId, job.target.resourceId, request);
    const writeProjection = result.writeProjection;
    if (!writeProjection) {
      throw new Error("project resource file compaction must return a DatasetKernel write projection");
    }
    if (!result.activeView) {
      throw new Error("project resource file compaction must return a DatasetKernel active view");
    }
    const publishedProjection = result.publishReceipt
      ? { publishReceipt: result.publishReceipt, activeView: result.activeView }
      : undefined;
    return {
      ...compactionOutcome(result),
      writeProjection,
      activeView: result.activeView,
      ...(publishedProjection ? { publishedProjection } : {})
    };
  };
}

function compactionOutcome(
  { projectId, resourceId, transactionId, fileCount }: ProjectResourceFileCompactionDetails
): PlatformMaterializationWorkerHandlerResult {
  return {
    output: { kind: "project_resource", projectId, resourceId, transactionId },
    progress: {
      phase: "succeeded",
      current: fileCount,
      total: fileCount,
      message: `compacted project resource files into transaction ${transactionId}`
    },
    diagnostics: [`projectId=${projectId}`, `resourceId=${resourceId}`, `transactionId=${transactionId}`, `fileCount=${fileCount}`]
  };
}

export function projectResourceFileBlobCleanupMaterializationHandler(options: {
  appRoot: string;
  persistence: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
}): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (job.kind !== "project_resource_blob_cleanup") {
      throw new Error("project resource file blob cleanup handler received an unsupported job kind");
    }
    if (job.target.kind !== "project_resource" || !job.target.projectId || !job.target.resourceId) {
      throw new Error("project resource file blob cleanup job must target a concrete project resource");
    }
    const storage = { ...options.storage, namespace: options.storage?.namespace ?? context.namespace };
    const namespace = projectNamespace(storage);
    if (namespace !== context.namespace) {
      throw new Error("project resource file blob cleanup must use the job's storage namespace");
    }
    if (!options.persistence.withAdvisoryLock) {
      throw new Error("project resource file blob cleanup requires a persistence advisory lock");
    }
    const { projectId, resourceId } = job.target;
    const tenant = projectTenant(context.tenant);
    const collection = projectResourceFileBlobCollection(projectId, resourceId, tenant);
    const files = requireProjectResourceFilePersistence(options.persistence);
    const leaseMs = Date.parse(job.leaseUntil ?? "") - Date.parse(job.updatedAt);
    const result = await cleanupProjectResourceFileOrphanBlobsWithStore(
      createPlatformBlobStore(options.appRoot, { ...storage, namespace }),
      files, namespace, projectId, resourceId, tenant, collection,
      {
        persistence: options.persistence,
        assertDeletionLease: async () => {
          if (!job.leaseToken || job.workerId !== context.workerId || !await options.persistence.materializations?.renewMaterializationJobLease?.(
            namespace,
            { jobId: job.jobId, workerId: context.workerId, leaseToken: job.leaseToken, leaseMs },
            tenant
          )) {
            throw new PlatformMaterializationJobLeaseLostError(namespace, job.jobId);
          }
        }
      }
    );
    return {
      output: {
        kind: "project_resource",
        projectId: job.target.projectId,
        resourceId: job.target.resourceId
      },
      progress: {
        phase: "succeeded",
        current: result.deletedBlobs,
        total: result.orphanCandidates,
        message: `cleaned ${result.deletedBlobs}/${result.orphanCandidates} orphan project resource file blob(s)`
      },
      diagnostics: [
        `projectId=${job.target.projectId}`,
        `resourceId=${job.target.resourceId}`,
        `scannedBlobs=${result.scannedBlobs}`,
        `activeManifestBlobRefs=${result.activeManifestBlobRefs}`,
        `orphanCandidates=${result.orphanCandidates}`,
        `deletedBlobs=${result.deletedBlobs}`,
        `remainingBlobs=${result.remainingBlobs}`
      ]
    };
  };
}
