import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

const FOUNDRY_CONFIG_AREA = "foundry-config";

function configPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

class FoundryConfigWorkspaceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function requireFoundryConfigWorkspacePersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService & { foundryConfig: NonNullable<PlatformPersistenceService["foundryConfig"]> } {
  if (!persistence?.foundryConfig) {
    throw new FoundryConfigWorkspaceError("PostgreSQL persistence is required for Foundry Config workspace storage", 503);
  }
  return persistence as PlatformPersistenceService & { foundryConfig: NonNullable<PlatformPersistenceService["foundryConfig"]> };
}

export function foundryConfigWorkspaceRoot(_appRoot: string, storage: PlatformStorageOptions = {}): string {
  return `postgres://${configPersistenceNamespace(storage)}/${FOUNDRY_CONFIG_AREA}`;
}

export function foundryConfigWorkspaceLatestPublishedOperation(
  latestPublished: Record<string, unknown>,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation {
  return {
    kind: "foundry-config.workspace.set",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    latestPublished,
    updatedAt: new Date().toISOString()
  };
}

export async function setFoundryConfigWorkspaceLatestPublished(
  _appRoot: string,
  latestPublished: Record<string, unknown>,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<void> {
  const persistenceService = requireFoundryConfigWorkspacePersistence(persistence);
  await persistenceService.writeBatch([foundryConfigWorkspaceLatestPublishedOperation(latestPublished, storage)]);
}

export async function getFoundryConfigWorkspaceLatestPublished(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<Record<string, unknown> | undefined> {
  const persistenceService = requireFoundryConfigWorkspacePersistence(persistence);
  return await persistenceService.foundryConfig.getWorkspaceLatestPublished(configPersistenceNamespace(storage), tenant);
}
