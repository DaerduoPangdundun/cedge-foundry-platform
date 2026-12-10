import {
  platformTenantScope,
  type PlatformTenantScope,
  type ResolvedPlatformTenantScope,
} from "../../platform/tenancy/platform_tenant_scope.js";

/** Connected Hub requests must carry their own complete tenant, including under test preload. */
export function requireMarketplaceConnectedHubTenant(
  tenant: PlatformTenantScope,
): ResolvedPlatformTenantScope {
  const organizationId = typeof tenant?.organizationId === "string" ? tenant.organizationId.trim() : "";
  const spaceId = typeof tenant?.spaceId === "string" ? tenant.spaceId.trim() : "";
  if (!organizationId || !spaceId) {
    throw new Error("tenant scope requires both organizationId and spaceId");
  }
  return platformTenantScope({ organizationId, spaceId });
}
