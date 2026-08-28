import type {
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerResult
} from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectService } from "./platform_project_contract.js";
import { cleanupProjectResourceFileOrphanBlobs } from "./platform_projects_helpers.js";
import { projectServiceAccessElevation } from "./platform_project_access_elevation.js";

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
    const result = await projects.compactResourceFiles(job.target.projectId, job.target.resourceId, {
      ...projectServiceAccessElevation(
        "project-resource-file-materialization",
        "compact project resource file history",
        { projectId: job.target.projectId, resourceId: job.target.resourceId }
      ),
      actor: context.workerId,
      ...context.tenant
    });
    const writeProjection = result.writeProjection;
    if (!writeProjection) {
      throw new Error("project resource file compaction must return a DatasetKernel write projection");
    }
    if (!result.activeView) {
      throw new Error("project resource file compaction must return a DatasetKernel active view");
    }
    return {
      output: {
        kind: "project_resource",
        projectId: result.projectId,
        resourceId: result.resourceId,
        transactionId: result.transactionId
      },
      writeProjection,
      activeView: result.activeView,
      progress: {
        phase: "succeeded",
        current: result.fileCount,
        total: result.fileCount,
        message: `compacted project resource files into transaction ${result.transactionId}`
      },
      diagnostics: [
        `projectId=${result.projectId}`,
        `resourceId=${result.resourceId}`,
        `transactionId=${result.transactionId}`,
        `fileCount=${result.fileCount}`
      ]
    };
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
    const result = await cleanupProjectResourceFileOrphanBlobs(
      options.appRoot,
      job.target.projectId,
      job.target.resourceId,
      options.storage ?? { namespace: context.namespace },
      options.persistence,
      context.tenant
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
