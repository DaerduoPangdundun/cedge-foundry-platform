import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export function withProjectResourceMutationLock<T>(
  persistence: PlatformPersistenceService | undefined,
  namespace: string,
  scope: PlatformTenantScope & { projectId: string; resourceId: string },
  mutate: () => Promise<T>
): Promise<T> {
  if (!persistence?.withAdvisoryLock) return mutate();
  const { organizationId, spaceId } = platformTenantScope(scope);
  const key = JSON.stringify([namespace, organizationId, spaceId, scope.projectId, scope.resourceId]);
  return persistence.withAdvisoryLock(`project-resource-mutation:${key}`, mutate);
}
