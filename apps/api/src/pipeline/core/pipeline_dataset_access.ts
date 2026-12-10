import type { PipelineProjectBinding } from "#shared/pipeline";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import { assertProjectAccessElevation, projectServiceAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";

/** Derive one resource capability from the server-issued scheduled Pipeline
 * capability. The persistence layer must still check output ownership. */
export function pipelineDatasetAccess(
  access: PlatformProjectAccessOptions,
  pipeline: PipelineProjectBinding,
  resourceId: string,
  mode: "input" | "output",
  resourceType: string | undefined = mode === "output" ? "dataset" : undefined
): PlatformProjectAccessOptions {
  const elevation = assertProjectAccessElevation(access);
  if (elevation?.kind === "service" && elevation.serviceId === "platform:pipeline-dataset-materializer")
    throw Object.assign(new Error("A derived Dataset capability cannot be delegated again"), { status: 403 });
  if (elevation?.kind !== "service" || elevation.serviceId !== "platform:pipeline-build-scheduler") return access;
  assertProjectAccessElevation(access, "pipeline.execute", pipeline);
  if (access.actor !== elevation.serviceId || !access.organizationId || !access.spaceId)
    throw Object.assign(new Error("Scheduled Dataset access requires its verified service actor and tenant"), { status: 403 });
  return {
    ...access,
    ...projectServiceAccessElevation("platform:pipeline-dataset-materializer",
      mode === "input" ? "read scheduled pipeline input" : "materialize scheduled pipeline output",
      { projectId: pipeline.projectId, resourceId, ...(resourceType ? { resourceType } : {}) }),
    actor: access.actor
  };
}

export function isScheduledPipelineOutputAccess(access: PlatformProjectAccessOptions): boolean {
  const elevation = assertProjectAccessElevation(access);
  return elevation?.kind === "service" && elevation.serviceId === "platform:pipeline-dataset-materializer"
    && elevation.reason === "materialize scheduled pipeline output";
}

/** Catalog discovery needs project metadata, never the ability to read files or
 * mutate all resources in that project. Data reads retain separate capabilities. */
export function pipelineCatalogAccess(access: PlatformProjectContextFilters & DataConnectionProjectScope, pipeline: PipelineProjectBinding): PlatformProjectContextFilters & DataConnectionProjectScope {
  const elevation = assertProjectAccessElevation(access);
  if (elevation?.kind !== "service" || elevation.serviceId !== "platform:pipeline-build-scheduler") return access;
  assertProjectAccessElevation(access, "pipeline.execute", pipeline);
  if (access.actor !== elevation.serviceId || !access.organizationId || !access.spaceId)
    throw Object.assign(new Error("Scheduled catalog access requires its verified service actor and tenant"), { status: 403 });
  return { ...access, sourceAccessMode: "read", ...projectServiceAccessElevation("platform:pipeline-dataset-materializer", "read scheduled pipeline catalog", {
    projectId: pipeline.projectId
  }), actor: access.actor };
}
