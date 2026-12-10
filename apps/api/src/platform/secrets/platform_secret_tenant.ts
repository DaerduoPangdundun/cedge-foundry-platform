import {
  platformTenantScope,
  type PlatformTenantScope,
  type ResolvedPlatformTenantScope,
} from "../tenancy/platform_tenant_scope.js";

/** Explicit Vault tenant fields may never be completed from an ambient test scope. */
export function platformSecretTenantScope(scope: PlatformTenantScope = {}): ResolvedPlatformTenantScope {
  const explicit = Object.hasOwn(scope, "organizationId") || Object.hasOwn(scope, "spaceId")
    || scope.organizationId !== undefined || scope.spaceId !== undefined;
  if (explicit && (typeof scope.organizationId !== "string" || !scope.organizationId.trim()
    || typeof scope.spaceId !== "string" || !scope.spaceId.trim())) {
    throw new Error("tenant scope requires both organizationId and spaceId");
  }
  return platformTenantScope(scope);
}
