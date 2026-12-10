import {
  projectContextFilters,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";

export type WorkflowLineageStorageScope = PlatformProjectContextFilters & PlatformTenantScope;

export function workflowLineageScopePayload(
  scope: WorkflowLineageStorageScope = {}
): WorkflowLineageStorageScope {
  const filters = projectContextFilters(scope);
  const tenant = platformTenantScope(scope);
  return {
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    ...(filters.projectId ? { projectId: filters.projectId } : {}),
    ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
  };
}

export function workflowLineageStorageRuntimeId(
  runtimeId: string,
  scope: WorkflowLineageStorageScope = {}
): string {
  const filters = workflowLineageScopePayload(scope);
  const parts = [
    `org:${filters.organizationId}`,
    `space:${filters.spaceId}`,
    ...(filters.projectId ? [`project:${filters.projectId}`] : []),
    ...(filters.resourceId ? [`resource:${filters.resourceId}`] : []),
    ...(filters.resourceType ? [`type:${filters.resourceType}`] : []),
    `runtime:${runtimeId}`
  ];
  return parts.join("::");
}
