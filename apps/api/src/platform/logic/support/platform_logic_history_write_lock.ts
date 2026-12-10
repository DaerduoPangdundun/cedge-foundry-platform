import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export async function withPlatformLogicHistoryWriteLock<T>(
  persistence: PlatformPersistenceService,
  options: {
    namespace: string;
    tenant: PlatformTenantScope;
    projectId?: string;
    resourceId?: string;
  },
  task: () => Promise<T>
): Promise<T> {
  if (!persistence.withAdvisoryLock) return task();
  const tenant = platformTenantScope(options.tenant);
  const key = [
    "logic-history-active-view",
    tenant.organizationId,
    tenant.spaceId,
    options.namespace,
    options.projectId ?? "<global-project>",
    options.resourceId ?? "<global-resource>"
  ].map(lengthPrefixed).join("|");
  return persistence.withAdvisoryLock(key, task);
}

function lengthPrefixed(value: string): string {
  return `${value.length}:${value}`;
}
