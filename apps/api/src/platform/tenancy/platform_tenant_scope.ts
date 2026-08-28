export const DEFAULT_PLATFORM_ORGANIZATION_ID = "platform";
export const DEFAULT_PLATFORM_SPACE_ID = "platform-default";

export interface PlatformTenantScope {
  organizationId?: string;
  spaceId?: string;
}

export interface ResolvedPlatformTenantScope {
  organizationId: string;
  spaceId: string;
}

const TEST_TENANT_SCOPE_SYMBOL = Symbol.for("foundry-platform.test-tenant-scope");

function testTenantScope(): ResolvedPlatformTenantScope | undefined {
  if (process.env.FOUNDRY_TEST_TENANT_PRELOAD !== "enabled") return undefined;
  const candidate = (globalThis as typeof globalThis & {
    [TEST_TENANT_SCOPE_SYMBOL]?: ResolvedPlatformTenantScope;
  })[TEST_TENANT_SCOPE_SYMBOL];
  return candidate?.organizationId && candidate.spaceId ? candidate : undefined;
}

export function platformTenantScope(scope: PlatformTenantScope = {}): ResolvedPlatformTenantScope {
  const testScope = testTenantScope();
  const organizationId = scope.organizationId?.trim() || testScope?.organizationId;
  const spaceId = scope.spaceId?.trim() || testScope?.spaceId;
  if (!organizationId || !spaceId) {
    throw new Error("tenant scope requires both organizationId and spaceId");
  }
  return { organizationId, spaceId };
}

export function platformSystemTenantScope(): ResolvedPlatformTenantScope {
  return {
    organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: DEFAULT_PLATFORM_SPACE_ID
  };
}
