import type { LogicFunctionDefinition } from "#shared/logic";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import type { LogicProjectExecutionCredential } from "../functions/platform_logic_function_execution_access.js";

const PROJECT_CREDENTIAL_TTL_MS = 5 * 60 * 1_000;
const PROJECT_IMPORT_PAGE_LIMIT = 500;
const PROJECT_IMPORT_MAX_PAGES = 20;

export interface LogicProjectExecutionRuntimeAuthority {
  principal: PlatformObjectSetPrincipal;
  objectAccess: PlatformObjectSetAccessRequest;
  projectCredential: LogicProjectExecutionCredential;
}

/**
 * Mints a short-lived in-process project authority from current Project state.
 * The initiating principal is used only to authorize minting; none of its
 * groups, roles, permissions, markings, or classifications flow into the
 * project runtime principal.
 */
export async function issueLogicProjectExecutionRuntimeAuthority(options: {
  definition: LogicFunctionDefinition;
  projects: PlatformProjectService | undefined;
  initiatingPrincipal: PlatformObjectSetPrincipal;
  tenant: PlatformTenantScope;
  now?: Date;
}): Promise<LogicProjectExecutionRuntimeAuthority> {
  const binding = options.definition.projectBinding;
  if (!binding?.projectId || !binding.resourceId) {
    throw new LogicServiceError("project-scoped Function execution requires a complete project binding", 409);
  }
  if (!options.projects?.getResource) {
    throw new LogicServiceError("project runtime credential issuer is unavailable", 503);
  }
  const organizationId = options.tenant.organizationId?.trim();
  const spaceId = options.tenant.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new LogicServiceError("project runtime credentials require explicit tenant scope", 409);
  }
  const initiatingActor = options.initiatingPrincipal.id?.trim();
  if (!initiatingActor || options.initiatingPrincipal.source !== "verified_session") {
    throw new LogicServiceError("project runtime credentials require a verified initiating session", 401);
  }
  const accessOptions = {
    actor: initiatingActor,
    actorGroups: options.initiatingPrincipal.groups,
    actorPermissions: options.initiatingPrincipal.permissions,
    actorMarkingIds: options.initiatingPrincipal.markingIds,
    organizationId,
    spaceId
  };
  const [projectResponse, resourceResponse, importedResourceIds] = await Promise.all([
    options.projects.getProject(binding.projectId, accessOptions),
    options.projects.getResource(binding.projectId, binding.resourceId, accessOptions),
    listActiveProjectImportIds(options.projects, binding.projectId, accessOptions)
  ]);
  const project = projectResponse.project;
  if (!project || project.status !== "active") {
    throw new LogicServiceError("project runtime credential requires an active authorized project", 403);
  }
  const resource = resourceResponse.resource;
  if (!resource || resource.status !== "active" || resource.projectId !== binding.projectId) {
    throw new LogicServiceError("project runtime credential requires an active imported Function repository", 409);
  }
  if (binding.resourceType && resource.resourceType !== binding.resourceType) {
    throw new LogicServiceError("project runtime Function repository type does not match its binding", 409);
  }
  if (!importedResourceIds.includes(binding.resourceId)) {
    throw new LogicServiceError("project runtime Function repository is not an active project import", 409);
  }

  const now = options.now ?? new Date();
  const issuedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + PROJECT_CREDENTIAL_TTL_MS).toISOString();
  const principalId = logicProjectRuntimePrincipalId(
    organizationId,
    spaceId,
    binding.projectId
  );
  const principal: PlatformObjectSetPrincipal = {
    id: principalId,
    displayName: `${project.name} project runtime`,
    roles: [],
    groups: [],
    permissions: [],
    organizationIds: [organizationId],
    markingIds: [],
    classificationIds: [],
    attributes: {
      organizationId,
      spaceId,
      projectId: binding.projectId,
      authority: "project_scope"
    },
    source: "function_runtime"
  };
  return {
    principal,
    objectAccess: {
      organizationId,
      spaceId,
      mode: "use",
      scope: "project",
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: binding.resourceType ?? resource.resourceType,
      principal,
      datasourceAccess: {
        source: "project_acl",
        projectIds: [binding.projectId],
        verifiedAt: issuedAt
      }
    },
    projectCredential: {
      kind: "project_scope",
      projectId: binding.projectId,
      principalId,
      importedResourceIds,
      issuedAt,
      expiresAt
    }
  };
}

async function listActiveProjectImportIds(
  projects: PlatformProjectService,
  projectId: string,
  access: Parameters<PlatformProjectService["listResources"]>[1]
): Promise<string[]> {
  const resourceIds = new Set<string>();
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < PROJECT_IMPORT_MAX_PAGES; pageIndex += 1) {
    const page = await projects.listResources(projectId, {
      ...access,
      status: "active",
      limit: PROJECT_IMPORT_PAGE_LIMIT,
      ...(cursor ? { cursor } : {})
    });
    for (const resource of page.items) {
      if (resource.projectId === projectId && resource.status === "active" && resource.resourceId.trim()) {
        resourceIds.add(resource.resourceId);
      }
    }
    const nextCursor = page.page.nextCursor?.trim();
    if (!nextCursor) return [...resourceIds].sort();
    if (nextCursor === cursor) {
      throw new LogicServiceError("project runtime import pagination did not advance", 503);
    }
    cursor = nextCursor;
  }
  throw new LogicServiceError("project runtime import set exceeds the supported 10000-resource boundary", 409);
}

export function logicProjectRuntimePrincipalId(
  organizationId: string,
  spaceId: string,
  projectId: string
): string {
  return `project_runtime:${encodeURIComponent(organizationId)}:${encodeURIComponent(spaceId)}:${encodeURIComponent(projectId)}`;
}
