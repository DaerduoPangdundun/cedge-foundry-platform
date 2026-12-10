import type { PlatformTenantScope, ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { AipControlSettingsError } from "../aip_control_errors.js";

export function requireAipTenantScope(
  scope: PlatformTenantScope | null | undefined,
  operation = "AIP control operation"
): ResolvedPlatformTenantScope {
  const organizationId = scope?.organizationId?.trim();
  const spaceId = scope?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new AipControlSettingsError(`${operation} requires explicit organizationId and spaceId`, 400);
  }
  return { organizationId, spaceId };
}
