import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest
} from "../platform_project_contract.js";
import { projectAccessIsElevated } from "../access/platform_project_access_elevation.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import { applyResourceUpdate, assertSafeId, projectActor } from "../model/platform_project_model.js";
import { assertResourceProjectPermission, resourceWriteOperations } from "../model/platform_projects_helpers.js";

type ResourceUpdateRequest = PlatformProjectResourceUpdateRequest & PlatformProjectAccessOptions;

export interface PreparedProjectResourceUpdate {
  existing: PlatformProjectResourceRecord;
  resource: PlatformProjectResourceRecord;
  eventType: "project.resource.archived" | "project.resource.updated";
}

export function createProjectResourceUpdatePreparer(dependencies: {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  readResource: (
    projectId: string,
    resourceId: string,
    access: PlatformProjectAccessOptions
  ) => Promise<PlatformProjectResourceRecord | null>;
  assertRenameAllowed: (existing: PlatformProjectResourceRecord, request: ResourceUpdateRequest) => void;
  assertPublicationAuthority: (
    existing: PlatformProjectResourceRecord,
    resource: PlatformProjectResourceRecord,
    access: PlatformProjectAccessOptions
  ) => Promise<void>;
}) {
  const { appRoot, storage, persistence, readResource, assertRenameAllowed, assertPublicationAuthority } = dependencies;
  return async function prepareResourceUpdate(
    projectId: string,
    resourceId: string,
    request: ResourceUpdateRequest,
    fromAgentRenameLifecycle = false
  ): Promise<PreparedProjectResourceUpdate> {
    assertSafeId(projectId, "invalid project id");
    assertSafeId(resourceId, "invalid resource id");
    const actor = projectActor(request.actor);
    if (!projectAccessIsElevated(request, "resource.write", { projectId, resourceId })) {
      const action = request.status === "archived" ? "archive" : "update";
      await assertResourceProjectPermission(appRoot, projectId, actor, action, request.actorGroups, storage, persistence, request, resourceId);
    }
    const existing = await readResource(projectId, resourceId, request);
    if (!existing) throw new PlatformProjectError("resource not found", 404);
    if (!fromAgentRenameLifecycle) assertRenameAllowed(existing, request);
    if (request.expectedUpdatedAt && request.expectedUpdatedAt !== existing.updatedAt) {
      throw new PlatformProjectError("project resource changed since it was loaded", 409);
    }
    const resource = applyResourceUpdate(existing, request);
    await assertPublicationAuthority(existing, resource, request);
    const eventType = resource.status === "archived" ? "project.resource.archived" : "project.resource.updated";
    return { existing, resource, eventType };
  };
}

export function projectResourceUpdateOperations(
  { existing, resource, eventType }: PreparedProjectResourceUpdate,
  storage: PlatformStorageOptions,
  access: PlatformProjectAccessOptions
) {
  return resourceWriteOperations(resource, eventType, storage, [], false, access, "replace", undefined, existing.updatedAt);
}
