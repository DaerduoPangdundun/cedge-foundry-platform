import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformAipControlPersistence } from "../platform_aip_control_persistence.js";
import { AipControlSettingsError } from "../aip_control_errors.js";

export const AIP_CONTROL_AREA = "aip-control";

export function aipControlNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export function requireAipControlPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new AipControlSettingsError("PostgreSQL persistence is required for AIP control settings", 503);
  }
  return persistence;
}

export function requirePlatformAipControlPersistence(
  persistence: PlatformPersistenceService
): PlatformAipControlPersistence {
  if (!persistence.aipControl) {
    throw new AipControlSettingsError("PostgreSQL dedicated AIP control persistence is required", 503);
  }
  return persistence.aipControl;
}
