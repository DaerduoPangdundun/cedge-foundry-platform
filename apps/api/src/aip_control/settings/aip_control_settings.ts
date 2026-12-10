import type { AipControlSettings, AipControlSettingsUpdateRequest } from "#shared/aip-control";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { rethrowConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { aipRegisteredModelsFromModelRegistry, defaultModelIdsFromModelRegistry } from "../../platform/model-resources/platform_model_resource_registry.js";
import { requireAipControlPersistence, requirePlatformAipControlPersistence, aipControlNamespace, AIP_CONTROL_AREA } from "./aip_control_storage.js";
import { requireAipTenantScope } from "../access/aip_control_tenant.js";
import { normalizeAipControlSettings, defaultAipControlSettings, AIP_CONTROL_SETTINGS_VERSION } from "./aip_control_normalization.js";
import type { AipControlSettingsWriteOptions, PreparedAipControlSettingsWrite } from "../contracts/aip_control_contracts.js";
import { requiredAipControlActor, nowIso } from "../validation/aip_control_values.js";
import { validateAipControlApiBases } from "../providers/aip_provider_endpoints.js";

export async function readAipControlSettings(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: Pick<PlatformModelResourceRegistryService, "registry">,
  tenantScope?: PlatformTenantScope
): Promise<AipControlSettings> {
  const persistenceService = requireAipControlPersistence(persistence);
  const aipControlPersistence = requirePlatformAipControlPersistence(persistenceService);
  const tenant = requireAipTenantScope(tenantScope, "Read AIP control settings");
  try {
    const persisted = await aipControlPersistence.getSettings(aipControlNamespace(storage), tenant);
    const settings = persisted ? normalizeAipControlSettings(persisted) : defaultAipControlSettings();
    if (!modelResources) return settings;
    return settingsWithModelResourceRegistry(settings, await modelResources.registry(tenant));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read AIP control settings");
    throw error;
  }
}

export async function writeAipControlSettings(
  appRoot: string,
  request: AipControlSettingsUpdateRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  options: AipControlSettingsWriteOptions = {}
): Promise<AipControlSettings> {
  const persistenceService = requireAipControlPersistence(persistence);
  const prepared = await prepareAipControlSettingsWrite(
    appRoot,
    request,
    storage,
    persistenceService,
    modelResources,
    options
  );
  try {
    await persistenceService.writeBatch(prepared.operations);
    return prepared.settings;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist AIP control settings");
    throw error;
  }
}

export async function prepareAipControlSettingsWrite(
  appRoot: string,
  request: AipControlSettingsUpdateRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  options: AipControlSettingsWriteOptions = {}
): Promise<PreparedAipControlSettingsWrite> {
  const tenant = requireAipTenantScope(options.tenant, "Write AIP control settings");
  const current = options.currentSettings
    ?? await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
  const actor = requiredAipControlActor(request.actor, "AIP control settings update");
  const settingsUpdate = options.preserveStoredCredentialRefs
    ? preserveStoredAipCredentialRefs(current, request)
    : request;
  let settings = normalizeAipControlSettings({
    ...current,
    ...settingsUpdate,
    version: AIP_CONTROL_SETTINGS_VERSION,
    updatedAt: nowIso(),
    updatedBy: actor
  });
  validateAipControlApiBases(settings);
  let modelResourceOperations: PlatformPersistenceWriteOperation[] = [];
  if (modelResources) {
    const preparedRegistry = modelResources.prepareReplaceFromAipControlSettings(settings, actor, tenant);
    settings = settingsWithModelResourceRegistry(settings, preparedRegistry.registry);
    modelResourceOperations = preparedRegistry.operations;
  }

  return {
    settings,
    operations: [
      {
        kind: "aip-control.settings.upsert",
        namespace: aipControlNamespace(storage),
        ...tenant,
        settings
      },
      {
        kind: "event.append",
        event: {
          namespace: aipControlNamespace(storage),
          area: AIP_CONTROL_AREA,
          ...tenant,
          eventType: "aip-control.settings.updated",
          recordId: aipControlNamespace(storage),
          payload: {
            defaultChatModelId: settings.defaultChatModelId,
            defaultEmbeddingModelId: settings.defaultEmbeddingModelId,
            providerConnectionCount: settings.providerConnections.length,
            modelCount: settings.registeredModels.length,
            updatedAt: settings.updatedAt,
            updatedBy: actor
          }
        }
      },
      ...modelResourceOperations
    ]
  };
}

function preserveStoredAipCredentialRefs(
  current: AipControlSettings,
  request: AipControlSettingsUpdateRequest
): AipControlSettingsUpdateRequest {
  return {
    ...request,
    ...(request.providerConnections ? {
      providerConnections: request.providerConnections.map((connection) => {
        const stored = current.providerConnections.find((item) => item.id === connection.id);
        const { credentialRefs: _clientCredentialRefs, ...clientConnection } = connection;
        return {
          ...clientConnection,
          ...(stored?.credentialRefs?.length ? { credentialRefs: stored.credentialRefs } : {})
        };
      })
    } : {}),
    ...(request.registeredModels ? {
      registeredModels: request.registeredModels.map((model) => {
        const stored = current.registeredModels.find((item) => item.id === model.id);
        const { credentialRefs: _clientCredentialRefs, ...clientModel } = model;
        return {
          ...clientModel,
          ...(stored?.credentialRefs?.length ? { credentialRefs: stored.credentialRefs } : {})
        };
      })
    } : {})
  };
}

function settingsWithModelResourceRegistry(
  settings: AipControlSettings,
  registry: PlatformModelResourceRegistryResponse
): AipControlSettings {
  const registeredModels = aipRegisteredModelsFromModelRegistry(registry);
  const defaults = defaultModelIdsFromModelRegistry(registry);
  return normalizeAipControlSettings({
    ...settings,
    registeredModels,
    defaultChatModelId: defaults.defaultChatModelId || settings.defaultChatModelId,
    defaultEmbeddingModelId: defaults.defaultEmbeddingModelId || settings.defaultEmbeddingModelId,
    defaultSpeechModelId: defaults.defaultSpeechModelId || settings.defaultSpeechModelId
  });
}
