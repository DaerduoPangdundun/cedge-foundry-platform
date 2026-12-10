import type {PlatformProjectAccessOptions, PlatformProjectResourceRecord} from "../platform_project_contract.js";
import {PlatformProjectError} from "../model/platform_project_errors.js";
import {projectAccessIsElevated} from "../access/platform_project_access_elevation.js";
import {isBuiltInResourceProject, builtInProjectResourceRecords} from "../model/platform_projects_helpers.js";

/** Current and historical file access obey the same built-in project visibility policy. */
export function assertProjectResourceFileVisible(resource: PlatformProjectResourceRecord, options: PlatformProjectAccessOptions): void {
  if (!isBuiltInResourceProject(resource.projectId)) return;
  const ids = new Set(builtInProjectResourceRecords(resource.projectId).map(candidate => candidate.resourceId));
  if (!ids.has(resource.resourceId) && !projectAccessIsElevated(options, "resource.files.read", {
    projectId: resource.projectId, resourceId: resource.resourceId, resourceType: resource.resourceType
  })) throw new PlatformProjectError("resource not found", 404);
}
