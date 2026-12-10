import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { readAipControlSettings } from "../settings/aip_control_settings.js";
import { selectAipRegisteredModel } from "./aip_model_selection.js";

export async function resolveAipDefaultModelId(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  tenant?: PlatformTenantScope
): Promise<string | null> {
  const settings = await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
  return selectAipRegisteredModel(settings, "runtime-default", "chat")?.id ?? null;
}

export async function resolveAipDefaultEmbeddingModelId(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  tenant?: PlatformTenantScope
): Promise<string | null> {
  const settings = await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
  return selectAipRegisteredModel(settings, "runtime-default", "embedding")?.id ?? null;
}

export async function resolveAipDefaultSpeechModelId(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  tenant?: PlatformTenantScope
): Promise<string | null> {
  const settings = await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
  return selectAipRegisteredModel(settings, "runtime-default", "speech")?.id ?? null;
}
