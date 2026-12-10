import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAipControlService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import { readAipControlSettings, writeAipControlSettings } from "../settings/aip_control_settings.js";
import { writeAipModelCredential, writeAipProviderCredential, deleteAipModelCredential, listAipModelCredentials } from "../credentials/aip_control_credentials.js";
import { buildEffectiveAipControlSettings } from "../models/aip_model_selection.js";
import { testAipLlmConnection } from "../probes/aip_connection_probes.js";

export function createAipControlService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService
): PlatformAipControlService {
  return {
    readSettings: (tenant) => readAipControlSettings(appRoot, storage, persistence, modelResources, tenant),
    writeSettings: (request, tenant) => writeAipControlSettings(
      appRoot,
      request,
      storage,
      persistence,
      modelResources,
      { preserveStoredCredentialRefs: true, tenant }
    ),
    writeModelCredential: (modelId, request, actor) =>
      writeAipModelCredential(appRoot, modelId, request, actor, storage, persistence, modelResources),
    writeProviderCredential: (providerConnectionId, request, actor, options) =>
      writeAipProviderCredential(
        appRoot,
        providerConnectionId,
        request,
        actor,
        storage,
        persistence,
        modelResources,
        options
      ),
    deleteModelCredential: (credentialRef, actor) =>
      deleteAipModelCredential(appRoot, credentialRef, actor, storage, persistence, modelResources),
    listModelCredentials: (actor, options) =>
      listAipModelCredentials(appRoot, actor, options, storage, persistence),
    effectiveSettings: buildEffectiveAipControlSettings,
    testLlmConnection: (request, actor, modelAccess) => testAipLlmConnection(appRoot, request, actor, storage, persistence, modelResources, modelAccess)
  };
}
