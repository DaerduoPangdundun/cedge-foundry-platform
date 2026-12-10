import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { FoundryConfigAuthoringScope, FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";

export function foundryConfigContextTenant(
  context: FoundryConfigValidationContext = {},
): PlatformTenantScope {
  return {
    ...(context.tenant?.organizationId ? { organizationId: context.tenant.organizationId } : {}),
    ...(context.tenant?.spaceId ? { spaceId: context.tenant.spaceId } : {}),
  };
}

/** Use the same tenant and the same registry snapshot for validation and the final merge checks. */
export async function foundryConfigAuthoringContext(
  context: FoundryConfigValidationContext,
  scope: FoundryConfigAuthoringScope
): Promise<FoundryConfigValidationContext> {
  const tenant = { ...foundryConfigTenantFromScope(scope), ...foundryConfigContextTenant(context) };
  const registryScope = {
    ...tenant,
    projectId: scope.projectId,
    resourceId: scope.resourceId,
    resourceType: scope.resourceType,
    ...(scope.projectId ? { scope: "project" as const } : {})
  };
  // An Action referenced by an Object Type can be owned by a different resource in the project.
  const actionScope = { ...tenant, ...(scope.projectId ? { projectId: scope.projectId, scope: "project" as const } : {}) };
  const [ontology, actions] = await Promise.all([
    context.readOntologyForAuthoring ? context.readOntologyForAuthoring(registryScope) : context.ontology?.(registryScope),
    context.readActionsForAuthoring ? context.readActionsForAuthoring(actionScope) : context.actions?.()
  ]);
  return {
    ...context,
    tenant,
    ...(context.readOntologyForAuthoring || context.ontology ? { ontology: () => ontology } : {}),
    ...(context.readActionsForAuthoring || context.actions ? { actions: () => actions } : {})
  };
}

export function foundryConfigTenantFromScope(
  scope: PlatformTenantScope = {},
): PlatformTenantScope {
  return {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
  };
}

export function foundryConfigTenantFromContextOrFilters(
  context: FoundryConfigValidationContext = {},
  filters: PlatformTenantScope = {},
): PlatformTenantScope {
  return {
    ...foundryConfigContextTenant(context),
    ...foundryConfigTenantFromScope(filters),
  };
}
