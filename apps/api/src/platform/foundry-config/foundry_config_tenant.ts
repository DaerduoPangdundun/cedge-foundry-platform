import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { FoundryConfigValidationContext } from "./foundry_config_types.js";

export function foundryConfigContextTenant(
  context: FoundryConfigValidationContext = {},
): PlatformTenantScope {
  return {
    ...(context.tenant?.organizationId ? { organizationId: context.tenant.organizationId } : {}),
    ...(context.tenant?.spaceId ? { spaceId: context.tenant.spaceId } : {}),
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
