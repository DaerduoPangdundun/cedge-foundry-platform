import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { PlatformAgentProjectBinding } from "#shared/agents";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceCreateOperationsResult,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import { assertProjectLifecycleOperation, type PlatformProjectLifecycleOperation } from "../../projects/lifecycle/platform_project_lifecycle.js";
import {
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import {
  AGENT_RESOURCE_TYPE,
  normalizeAgentProjectBinding,
  PlatformAgentError,
  stringValue
} from "../models/platform_agent_model.js";
import { requireAgentTenantScope } from "./platform_agent_tenant_scope.js";

export { requireAgentTenantScope } from "./platform_agent_tenant_scope.js";

export const PLATFORM_AGENT_AREA = "agents";
const AGENT_RESOURCE_ICON = "chat";
const AGENT_RESOURCE_SECTION = "agentStudio";

export function requestProjectId(request: { projectId?: string; projectBinding?: { projectId?: string } }): string {
  const projectId = stringValue(request.projectId, "") || stringValue(request.projectBinding?.projectId, "");
  if (!projectId) {
    throw new PlatformAgentError("agent create requires projectId", 400);
  }
  return projectId;
}

export function requestHasResourceId(request: { resourceId?: string; projectBinding?: { resourceId?: string } }): boolean {
  return Boolean(stringValue(request.resourceId, "") || stringValue(request.projectBinding?.resourceId, ""));
}

export function requireVerifiedAgentActor(actor: unknown, action: string): string {
  const value = stringValue(actor, "");
  if (!value) {
    throw new PlatformAgentError(`agent ${action} requires verified actor`, 401);
  }
  return value;
}

export function assertAgentScopeMatchesDraft(
  request: { projectId?: unknown; resourceId?: unknown; resourceType?: unknown; projectBinding?: PlatformAgentProjectBinding },
  draft: Pick<PlatformAgentDraftRecord, "projectId" | "resourceId" | "resourceType">
): PlatformAgentProjectBinding {
  return normalizeAgentProjectBinding(request, { existing: draft });
}

export function projectBindingFromResource(resource: PlatformProjectResourceRecord): PlatformAgentProjectBinding {
  if (resource.resourceType !== AGENT_RESOURCE_TYPE) {
    throw new PlatformAgentError("agent project resource must have resourceType runtime-agent", 409);
  }
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: AGENT_RESOURCE_TYPE
  };
}

async function projectActor(
  projects: PlatformProjectService,
  projectId: string,
  fallbackActor: string,
  tenant: PlatformTenantScope
): Promise<string> {
  await projects.getProject(projectId, requireAgentTenantScope(tenant));
  return fallbackActor;
}

export async function prepareAgentProjectResourceCreate(
  projects: PlatformProjectService,
  projectId: string,
  name: string,
  agentId: string,
  actor: string,
  tenant: PlatformTenantScope,
  resourceId?: string,
  metadata?: Record<string, unknown>,
  projectAccess?: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceCreateOperationsResult> {
  if (!projects.getResourceCreateOperations) {
    throw new PlatformAgentError("atomic agent project resource creation is unavailable", 503);
  }
  const access = projectAccess ?? {
    ...requireAgentTenantScope(tenant),
    actor: await projectActor(projects, projectId, actor, tenant)
  };
  return projects.getResourceCreateOperations(projectId, {
    ...access,
    ...(resourceId ? { resourceId } : {}),
    name,
    kind: "workspace",
    resourceType: AGENT_RESOURCE_TYPE,
    icon: AGENT_RESOURCE_ICON,
    status: "draft",
    section: AGENT_RESOURCE_SECTION,
    actor: access.actor ?? actor,
    tags: ["agent-studio", AGENT_RESOURCE_TYPE],
    metadata: {
      ...(metadata ?? {}),
      artifactType: "agent",
      agentId,
      resourceType: AGENT_RESOURCE_TYPE
    }
  });
}

export async function assertAgentProjectResource(
  projects: PlatformProjectService,
  binding: PlatformAgentProjectBinding,
  actor: string,
  tenant: PlatformTenantScope,
  actorGroups: string[] = [],
  projectAccess?: PlatformProjectAccessOptions,
  operation: PlatformProjectLifecycleOperation = "read"
): Promise<PlatformProjectResourceRecord> {
  if (!projects.getResource) {
    throw new PlatformAgentError("agent project resource lookup is unavailable", 503);
  }
  const tenantAccess = tenant as PlatformProjectAccessOptions;
  const inheritedAccess = tenantAccess.actor === actor
    ? {
        ...requireAgentTenantScope(tenant),
        actor,
        ...(tenantAccess.actorGroups?.length ? { actorGroups: tenantAccess.actorGroups } : {}),
        ...propagatedProjectAccessElevation(tenantAccess)
      }
    : undefined;
  const access = projectAccess
    ? {
        ...projectAccess,
        ...requireAgentTenantScope(tenant)
      }
    : inheritedAccess ?? {
        ...requireAgentTenantScope(tenant),
        actor: await projectActor(projects, binding.projectId, actor, tenant),
        ...(actorGroups.length ? { actorGroups } : {})
      };
  if (projectAccess && projectAccess.actor !== actor) {
    throw new PlatformAgentError("agent project access actor does not match verified actor", 403);
  }
  const resource = await readAgentProjectResourceById(projects, binding, access);
  if (!resource) {
    throw new PlatformAgentError("agent project resource not found", 404);
  }
  if (resource.resourceType !== AGENT_RESOURCE_TYPE) {
    throw new PlatformAgentError("agent project resource must have resourceType runtime-agent", 409);
  }
  if (resource.status === "archived") {
    throw new PlatformAgentError("agent project resource is archived", 410);
  }
  if (operation === "write") {
    const response = await projects.getProject(binding.projectId, access);
    if (!response.project) throw new PlatformAgentError("agent project not found", 404);
    assertProjectLifecycleOperation(response.project, operation);
  }
  return resource;
}

async function readAgentProjectResourceById(
  projects: PlatformProjectService,
  binding: PlatformAgentProjectBinding,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  try {
    return (await projects.getResource!(binding.projectId, binding.resourceId, accessOptions)).resource;
  } catch (error) {
    if (serviceErrorStatus(error) === 404) return null;
    throw error;
  }
}

function serviceErrorStatus(error: unknown): number | null {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : null;
  return typeof status === "number" ? status : null;
}
