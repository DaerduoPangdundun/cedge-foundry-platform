import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformAuthUser } from "#shared/identity";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { serverResolvedPrincipalCanReadProjectScope } from "../access/route_project_access.js";
import { ontologyRegistryWithProjectAccess } from "../ontology/ontology_registry_read_model.js";

export function objectDraftPreviewAccess(
  context: { projects?: PlatformProjectService; persistence?: PlatformPersistenceService },
  url: URL,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope,
  projectId: string,
  objectAccess: PlatformObjectSetAccessRequest
) {
  const { principal } = objectAccess;
  const { projects, persistence } = context;
  return {
    projects,
    objectAccess,
    canReadResource: (resourceId: string) => projects && principal
      ? serverResolvedPrincipalCanReadProjectScope(projects, { ...tenant, projectId, resourceId }, principal)
      : Promise.resolve(false),
    filterRegistry: (registry: OntologyRegistryResponse) =>
      ontologyRegistryWithProjectAccess(registry, url, user, persistence, tenant, projects)
  };
}
