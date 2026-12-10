import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  CODE_AREA,
  codeEventType,
  codePersistenceNamespace,
  FoundryCodeError,
  nowIso,
  stringValue,
  type FoundryCodeBuildRecord
} from "../core/foundry_code_model.js";

export async function appendAudit(
  _appRoot: string,
  event: Record<string, unknown>,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  const metadata = requireCodePersistence(persistence);
  const payload = { at: nowIso(), ...event };
  try {
    await metadata.appendEvent({
      namespace: codePersistenceNamespace(storage),
      area: CODE_AREA,
      eventType: codeEventType(event.event),
      recordId: stringValue(event.repoId) || stringValue(event.buildId) || stringValue(event.proposalId) || undefined,
      payload,
      ...tenant
    });
  } catch (error) {
    rethrowConfiguredPersistenceError(metadata, error, "Persist Code audit event");
  }
}

export function buildMetadata(build: FoundryCodeBuildRecord): FoundryCodeBuildRecord {
  return {
    ...build
  };
}

export async function readBuildFromPersistence(
  buildId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeBuildRecord> {
  const metadata = requireCodePersistence(persistence);
  try {
    const record = await metadata.code!.getBuild(codePersistenceNamespace(storage), buildId, tenant);
    if (!record) throw new FoundryCodeError("foundry code build not found", 404);
    return record;
  } catch (error) {
    if (error instanceof FoundryCodeError) throw error;
    rethrowConfiguredPersistenceError(metadata, error, "Read Code build");
    throw error;
  }
}

export async function listBuildsFromPersistence(
  options: { repoId?: string; branch?: string; limit?: number } = {},
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeBuildRecord[]> {
  const metadata = requireCodePersistence(persistence);
  try {
    const records = await metadata.code!.listBuilds(codePersistenceNamespace(storage), options.limit ?? 20, {
      ...tenant,
      ...(options.repoId ? { repoId: options.repoId } : {}),
      ...(options.branch ? { branch: options.branch } : {})
    });
    return records
      .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt))
      .slice(0, options.limit ?? 20);
  } catch (error) {
    rethrowConfiguredPersistenceError(metadata, error, "List Code builds");
    throw error;
  }
}

export function requireCodePersistence(
  persistence: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence.code) {
    throw new Error("PostgreSQL dedicated Code persistence is required");
  }
  return persistence;
}
