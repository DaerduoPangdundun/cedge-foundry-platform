import { randomUUID } from "node:crypto";
import type {
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerResult
} from "../../core/persistence/platform_materialization_worker.js";
import {
  GLOBAL_SEARCH_SCOPED_DEFINITIONS_SNAPSHOT_PREFIX,
  type PlatformGlobalSearchPersistence
} from "../../platform/search/platform_global_search_persistence.js";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  buildGlobalSearchProjectionDocuments,
  type PlatformCoreSystemSearchSources
} from "./platform_core_runtime_system.js";
import { projectServiceAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

interface GlobalSearchMaterializationOptions {
  persistence?: PlatformGlobalSearchPersistence;
  sources: PlatformCoreSystemSearchSources;
}

export function globalSearchRebuildMaterializationHandler(
  options: GlobalSearchMaterializationOptions
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!options.persistence?.replaceSnapshot) {
      throw new Error("global search persistence does not expose snapshot replacement");
    }
    if (job.target.kind !== "global_search" || job.target.projectionId !== "global-search") {
      throw new Error("global search rebuild job must target the global-search projection");
    }
    if (job.target.projectId || job.target.resourceId || job.target.resourceType) {
      throw new Error("project-scoped global search rebuild requires a dedicated projection target");
    }
    const generatedAt = new Date().toISOString();
    const snapshotId = `${GLOBAL_SEARCH_SCOPED_DEFINITIONS_SNAPSHOT_PREFIX}${generatedAt}:${randomUUID()}`;
    const { diagnostics, documents } = await buildGlobalSearchProjectionDocuments(options.sources, {
      ...(context.tenant ?? {}),
      namespace: context.namespace,
      ...projectServiceAccessElevation("global-search-materialization", "rebuild global search projection"),
      actor: context.workerId
    });
    await options.persistence.replaceSnapshot(context.namespace, {
      snapshotId,
      generatedAt,
      documentCount: documents.length,
      diagnostics,
      documents
    }, {
      actor: context.workerId,
      tenant: platformTenantScope(context.tenant)
    });
    return {
      output: {
        kind: "projection",
        snapshotId,
        transactionId: snapshotId
      },
      writeProjection: platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
        snapshotId,
        generatedAt,
        documentCount: documents.length
      }, documents, { generatedAt }),
      progress: {
        phase: "succeeded",
        current: documents.length,
        total: documents.length,
        message: `rebuilt global search projection with ${documents.length} documents`
      },
      diagnostics: [
        `documents=${documents.length}`,
        ...diagnostics
      ].slice(0, 20)
    };
  };
}

export function globalSearchCompactionMaterializationHandler(
  persistence?: PlatformGlobalSearchPersistence
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!persistence?.compactSnapshots) {
      throw new Error("global search persistence does not expose snapshot compaction");
    }
    if (job.target.kind !== "global_search" || job.target.projectionId !== "global-search") {
      throw new Error("global search compaction job must target the global-search projection");
    }
    if (job.target.projectId || job.target.resourceId || job.target.resourceType) {
      throw new Error("project-scoped global search compaction requires a dedicated projection target");
    }
    const result = await persistence.compactSnapshots(context.namespace, context.tenant);
    const deletedRows = result.snapshotRowsDeleted + result.documentRowsDeleted;
    return {
      output: {
        kind: "projection",
        ...(result.latestSnapshotId ? { snapshotId: result.latestSnapshotId } : {})
      },
      progress: {
        phase: "succeeded",
        current: deletedRows,
        total: deletedRows,
        message: `compacted global search snapshots, deleted ${result.snapshotRowsDeleted} snapshots and ${result.documentRowsDeleted} documents`
      },
      diagnostics: [
        `retainedSnapshots=${result.retainedSnapshots}`,
        `staleSnapshots=${result.staleSnapshotIds.length}`
      ]
    };
  };
}
