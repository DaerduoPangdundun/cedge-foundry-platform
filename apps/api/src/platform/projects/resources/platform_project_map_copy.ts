import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformProjectService } from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import { applyProjectUpdate, projectActor, resourceResponse } from "../model/platform_project_model.js";
import { projectNamespace, projectTenant, readProjectRecordForWrite, requireProjectPersistence } from "../model/platform_projects_helpers.js";
import { normalizeProjectResourceReadAccess } from "./platform_project_resource_read_access.js";

export function createProjectMapCopy(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  projects: () => PlatformProjectService
): NonNullable<PlatformProjectService["copyMapResource"]> {
  return async (projectId, sourceResourceId, request) => {
    const service = projects();
    if (!service.getResource || !service.getResourceCreateOperations) {
      throw new PlatformProjectError("Map copy is unavailable", 503);
    }
    const { project, expectedUpdatedAt } = await readProjectRecordForWrite(appRoot, projectId, storage, persistence, request);
    if (!project) throw new PlatformProjectError("project not found", 404);
    const { resource: source } = await service.getResource(projectId, sourceResourceId, request);
    if (source.resourceType !== "runtime-map") throw new PlatformProjectError("only saved Maps can be copied", 400);

    const actor = projectActor(request.actor);
    const parentFolderId = source.metadata?.parentFolderId;
    const { resource, operations } = await service.getResourceCreateOperations(projectId, {
      ...request,
      actor,
      name: request.name,
      kind: "workspace",
      resourceType: "runtime-map",
      status: "active",
      section: "map",
      icon: "map",
      tags: ["map"],
      metadata: {
        source: "map",
        mapState: request.mapState,
        ...(typeof parentFolderId === "string" ? { parentFolderId } : {})
      }
    });
    const policies = normalizeProjectResourceReadAccess(project.resourceReadAccess);
    const inheritedPolicy = policies.find((policy) => policy.resourceId === source.resourceId);
    const updatedProject = inheritedPolicy ? applyProjectUpdate(project, {
      actor,
      expectedUpdatedAt: project.updatedAt,
      resourceReadAccess: [...policies, { ...inheritedPolicy, resourceId: resource.resourceId }]
    }) : project;
    try {
      await requireProjectPersistence(persistence).writeBatch([
        {
          kind: "project.upsert",
          namespace: projectNamespace(storage),
          ...projectTenant(request),
          project: updatedProject,
          expectedUpdatedAt,
          ...(expectedUpdatedAt === null ? {} : { expectedProject: project })
        },
        ...operations
      ]);
    } catch (error) {
      if (error instanceof PlatformPersistenceConflictError) {
        throw new PlatformProjectError("project access changed before the Map copy was saved; retry", 409);
      }
      throw error;
    }
    return resourceResponse(resource);
  };
}
