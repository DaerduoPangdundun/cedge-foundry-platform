import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

function configPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function nowIso(): string {
  return new Date().toISOString();
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

class FoundryConfigAuditError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function requireFoundryConfigAuditPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence?.foundryConfig) {
    throw new FoundryConfigAuditError("PostgreSQL persistence is required for Foundry Config audit storage", 503);
  }
  return persistence;
}

export async function appendFoundryConfigAuditEvent(
  _appRoot: string,
  event: Record<string, unknown>,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  const persistenceService = requireFoundryConfigAuditPersistence(persistence);
  await persistenceService.writeBatch([foundryConfigAuditEventOperation(event, storage, tenant)]);
}

export function foundryConfigAuditEventOperation(
  event: Record<string, unknown>,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation {
  const payload = foundryConfigAuditEventPayload(event);
  return {
    kind: "foundry-config.audit.append",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    eventType: stringValue(event.event) || "foundry_config.event",
    draftId: stringValue(event.draftId) || undefined,
    payload,
    createdAt: stringValue(payload.at) || nowIso()
  };
}

function foundryConfigAuditEventPayload(event: Record<string, unknown>): Record<string, unknown> {
  return { at: nowIso(), ...event };
}
