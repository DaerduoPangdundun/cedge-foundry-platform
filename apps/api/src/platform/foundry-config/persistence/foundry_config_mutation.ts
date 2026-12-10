import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import { FoundryConfigError } from "../contracts/foundry_config_types.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export function configPersistenceNamespace(
  storage: PlatformStorageOptions = {},
): string {
  return persistenceNamespace(storage.namespace);
}

const foundryConfigMutationLocks = new Map<string, Promise<void>>();

export async function withFoundryConfigMutationLock<T>(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  tenantScope: PlatformTenantScope,
  task: () => Promise<T>,
): Promise<T> {
  const tenant = platformTenantScope(tenantScope);
  const key = `foundry-config:${JSON.stringify([
    configPersistenceNamespace(storage),
    tenant.organizationId,
    tenant.spaceId,
  ])}`;
  const previous = foundryConfigMutationLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = previous.catch(() => undefined).then(() => current);
  foundryConfigMutationLocks.set(key, pending);

  await previous.catch(() => undefined);
  try {
    return persistence?.withAdvisoryLock
      ? await persistence.withAdvisoryLock(key, task)
      : await task();
  } finally {
    release();
    if (foundryConfigMutationLocks.get(key) === pending) {
      foundryConfigMutationLocks.delete(key);
    }
  }
}

export async function writeFoundryConfigBatch(
  operations: PlatformPersistenceWriteOperation[],
  persistence?: PlatformPersistenceService,
): Promise<void> {
  if (!persistence) {
    throw new FoundryConfigError(
      "PostgreSQL persistence is required for Foundry Config storage",
      503,
    );
  }
  await persistence.writeBatch(operations);
}
