import type { PlatformAipControlService } from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerResult
} from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import type { PlatformResourceManagementService } from "./platform_resource_management.js";
import { buildResourceManagementSummary } from "./resource_management_summary.js";
import { projectServiceAccessElevation } from "../projects/platform_project_access_elevation.js";

interface ResourceSummaryMaterializationServices {
  aipControl?: PlatformAipControlService;
  projects?: PlatformProjectService;
  resourceManagement?: PlatformResourceManagementService;
}

export function resourceSummaryRebuildMaterializationHandler(
  services: ResourceSummaryMaterializationServices
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!services.projects) {
      throw new Error("project service is required for resource summary rebuild");
    }
    if (!services.resourceManagement?.replaceSummarySnapshot) {
      throw new Error("resource management service does not expose summary snapshot replacement");
    }
    if (job.target.projectId || job.target.resourceId || job.target.resourceType) {
      throw new Error("project-scoped resource summary rebuild requires a dedicated projection target");
    }
    const generatedAt = new Date().toISOString();
    const summary = await buildResourceManagementSummary({
      generatedAt,
      projects: services.projects,
      aipControl: services.aipControl,
      resourceManagement: services.resourceManagement,
      projectAccess: {
        ...context.tenant,
        ...projectServiceAccessElevation("resource-management-materialization", "rebuild resource management summary"),
        actor: context.workerId
      }
    });
    const snapshot = await services.resourceManagement.replaceSummarySnapshot(summary, context.workerId, context.tenant);
    return {
      output: {
        kind: "projection",
        snapshotId: snapshot.snapshotId
      },
      progress: {
        phase: "succeeded",
        current: summary.inventory.resources,
        total: summary.inventory.resources,
        message: `rebuilt resource summary snapshot with ${summary.inventory.projects} projects and ${summary.inventory.resources} resources`
      },
      diagnostics: [
        `projects=${summary.inventory.projects}`,
        `resources=${summary.inventory.resources}`,
        `activeResources=${summary.inventory.activeResources}`
      ]
    };
  };
}

export function resourceSummaryCompactionMaterializationHandler(
  resourceManagement?: PlatformResourceManagementService
): PlatformMaterializationWorkerHandler {
  return async (job): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!resourceManagement?.compactSummarySnapshots) {
      throw new Error("resource management service does not expose summary snapshot compaction");
    }
    if (job.target.kind !== "resource_summary" || job.target.projectionId !== "resource-summary") {
      throw new Error("resource summary compaction job must target the resource-summary projection");
    }
    if (job.target.projectId || job.target.resourceId || job.target.resourceType) {
      throw new Error("project-scoped resource summary compaction requires a dedicated projection target");
    }
    const result = await resourceManagement.compactSummarySnapshots();
    return {
      output: {
        kind: "projection",
        ...(result.latestSnapshotId ? { snapshotId: result.latestSnapshotId } : {})
      },
      progress: {
        phase: "succeeded",
        current: result.snapshotRowsDeleted,
        total: result.snapshotRowsDeleted,
        message: `compacted resource summary snapshots, deleted ${result.snapshotRowsDeleted} snapshots`
      },
      diagnostics: [
        `retainedSnapshots=${result.retainedSnapshots}`,
        `staleSnapshots=${result.staleSnapshotIds.length}`
      ]
    };
  };
}
