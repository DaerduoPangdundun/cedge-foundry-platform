import type { AipControlSettings, AipModelCredentialUpdateRequest, AipProviderConnection, AipRegisteredModel, PlatformSecretMetadata, PlatformSecretScope } from "#shared/aip-control";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { rethrowConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { createPlatformSecretStore, preparePlatformSecretDelete, preparePlatformSecretPut, safeSecretRefSegment, type PlatformSecretOwner } from "../../platform/secrets/platform_secret_store.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import type { AipCredentialActor, AipModelCredentialWriteResult, AipProviderCredentialWriteOptions, AipProviderCredentialWriteResult, AipModelCredentialListOptions } from "../contracts/aip_control_contracts.js";
import { requireAipControlPersistence } from "../settings/aip_control_storage.js";
import { requireAipTenantScope } from "../access/aip_control_tenant.js";
import { requiredString, requiredAipControlActor, nowIso } from "../validation/aip_control_values.js";
import { readAipControlSettings, prepareAipControlSettingsWrite } from "../settings/aip_control_settings.js";
import { normalizeCredentialScope, ownerFromActor, upsertModelCredentialRef, modelCredentialRefs, credentialRefIdentity, upsertCredentialRef, providerConnectionCredentialRefs, isAipCredentialVisibleToActor } from "./aip_credential_policy.js";
import { normalizeProviderConnection, providerConnectionKindByModelId } from "../settings/aip_control_normalization.js";
import { providerFromId, displayNameFromProvider } from "../providers/aip_provider_defaults.js";

export async function writeAipModelCredential(
  appRoot: string,
  modelId: string,
  request: AipModelCredentialUpdateRequest,
  actor?: AipCredentialActor | null,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService
): Promise<AipModelCredentialWriteResult> {
  const persistenceService = requireAipControlPersistence(persistence);
  const tenant = requireAipTenantScope(actor, "Write AIP model credential");
  const apiKey = requiredString(request.apiKey, "apiKey");
  const settings = await readAipControlSettings(appRoot, storage, persistenceService, modelResources, tenant);
  const targetIndex = settings.registeredModels.findIndex((model) => model.id === modelId || model.model === modelId);
  if (targetIndex < 0) {
    throw new AipControlSettingsError(`AIP model is not registered: ${modelId}`, 404);
  }

  const targetModel = settings.registeredModels[targetIndex];
  const scope = normalizeCredentialScope(request.scope);
  const owner = scope === "user" ? ownerFromActor(actor) : undefined;
  const updatedBy = requiredAipControlActor(
    cleanOptionalString(actor?.username) ?? cleanOptionalString(actor?.displayName) ?? cleanOptionalString(actor?.userId),
    "AIP model credential update"
  );
  const preparedSecret = await preparePlatformSecretPut({
    ref: aipModelCredentialSecretRef(targetModel, scope, owner),
    scope,
    purpose: "aip_model_api_key",
    value: apiKey,
    label: cleanOptionalString(request.label) ?? `${targetModel.displayName} API key`,
    owner,
    actor: actor ?? undefined
  }, storage, persistenceService, tenant);
  const credentialRef = preparedSecret.credentialRef;

  const credentialRefs = upsertModelCredentialRef(modelCredentialRefs(targetModel), credentialRef);
  const nextModels = settings.registeredModels.map((model, index) =>
    index === targetIndex
      ? {
          ...model,
          credentialRefs,
          updatedAt: nowIso(),
          updatedBy
        }
      : model
  );
  const preparedSettings = await prepareAipControlSettingsWrite(appRoot, {
    registeredModels: nextModels,
    actor: updatedBy
  }, storage, persistenceService, modelResources, { currentSettings: settings, tenant });
  const model = preparedSettings.settings.registeredModels.find((item) => item.id === targetModel.id || item.model === targetModel.model);
  if (!model?.credentialRefs?.some((ref) => credentialRefIdentity(ref) === credentialRefIdentity(credentialRef))) {
    throw new AipControlSettingsError("AIP model credential reference could not be prepared", 500);
  }
  try {
    await persistenceService.writeBatch([
      ...preparedSecret.operations,
      ...preparedSettings.operations
    ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist AIP model credential and settings");
    throw error;
  }
  return {
    settings: preparedSettings.settings,
    model,
    credentialRef
  };
}

export async function writeAipProviderCredential(
  appRoot: string,
  providerConnectionId: string,
  request: AipModelCredentialUpdateRequest,
  actor?: AipCredentialActor | null,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  options: AipProviderCredentialWriteOptions = {}
): Promise<AipProviderCredentialWriteResult> {
  const persistenceService = requireAipControlPersistence(persistence);
  const tenant = requireAipTenantScope(actor, "Write AIP provider credential");
  const apiKey = requiredString(request.apiKey, "apiKey");
  const settings = await readAipControlSettings(appRoot, storage, persistenceService, modelResources, tenant);
  const target = providerCredentialTarget(
    settings,
    providerConnectionId,
    request.providerConnection,
    options
  );
  if (!target) {
    throw new AipControlSettingsError(`AIP provider connection is not registered: ${providerConnectionId}`, 404);
  }

  const targetConnection = target.connection;
  const scope = normalizeCredentialScope(request.scope);
  const owner = scope === "user" ? ownerFromActor(actor) : undefined;
  const updatedBy = requiredAipControlActor(
    cleanOptionalString(actor?.username) ?? cleanOptionalString(actor?.displayName) ?? cleanOptionalString(actor?.userId),
    "AIP provider credential update"
  );
  const preparedSecret = await preparePlatformSecretPut({
    ref: aipProviderCredentialSecretRef(targetConnection, scope, owner),
    scope,
    purpose: "aip_model_api_key",
    value: apiKey,
    label: cleanOptionalString(request.label) ?? `${targetConnection.displayName} API key`,
    owner,
    actor: actor ?? undefined
  }, storage, persistenceService, tenant);
  const credentialRef = preparedSecret.credentialRef;

  const credentialRefs = upsertCredentialRef(providerConnectionCredentialRefs(targetConnection), credentialRef);
  const nextProviderConnections = target.providerConnections.map((connection) =>
    connection.id === targetConnection.id
      ? {
          ...connection,
          credentialRefs,
          updatedAt: nowIso(),
          updatedBy
        }
      : connection
  );
  const preparedSettings = await prepareAipControlSettingsWrite(appRoot, {
    providerConnections: nextProviderConnections,
    actor: updatedBy
  }, storage, persistenceService, undefined, { currentSettings: settings, tenant });
  const providerConnection = findProviderConnection(preparedSettings.settings.providerConnections, targetConnection.id)
    ?? preparedSettings.settings.providerConnections.find((item) => item.provider === targetConnection.provider && item.kind === targetConnection.kind);
  if (!providerConnection?.credentialRefs?.some((ref) => credentialRefIdentity(ref) === credentialRefIdentity(credentialRef))) {
    throw new AipControlSettingsError("AIP provider credential reference could not be prepared", 500);
  }
  try {
    await persistenceService.writeBatch([
      ...preparedSecret.operations,
      ...preparedSettings.operations
    ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist AIP provider credential and settings");
    throw error;
  }
  return {
    settings: preparedSettings.settings,
    providerConnection,
    credentialRef
  };
}

function providerCredentialTarget(
  settings: AipControlSettings,
  providerConnectionId: string,
  requestConnection: AipProviderConnection | undefined,
  options: AipProviderCredentialWriteOptions
): { connection: AipProviderConnection; providerConnections: AipProviderConnection[] } | undefined {
  const existing = findProviderConnection(settings.providerConnections, providerConnectionId);
  if (existing) return { connection: existing, providerConnections: settings.providerConnections };

  if (!options.allowProviderConfiguration) return undefined;

  const restored = providerConnectionFromCredentialRequest(settings, providerConnectionId, requestConnection)
    ?? inferProviderConnectionForCredential(settings, providerConnectionId);
  if (!restored) return undefined;

  return {
    connection: restored,
    providerConnections: [
      ...settings.providerConnections.filter((connection) => connection.id !== restored.id),
      restored
    ]
  };
}

function findProviderConnection(
  connections: readonly AipProviderConnection[],
  providerConnectionId: string
): AipProviderConnection | undefined {
  return connections.find((connection) => connection.id === providerConnectionId)
    ?? connections.find((connection) => connection.provider === providerConnectionId);
}

function providerConnectionFromCredentialRequest(
  settings: AipControlSettings,
  providerConnectionId: string,
  value?: AipProviderConnection
): AipProviderConnection | undefined {
  if (!value) return undefined;
  const connection = normalizeProviderConnection(value, settings.providerConnections.length, providerConnectionKindByModelId(settings.registeredModels));
  if (!connection) return undefined;
  if (connection.id !== providerConnectionId && connection.provider !== providerConnectionId) return undefined;
  return connection;
}

function inferProviderConnectionForCredential(
  settings: AipControlSettings,
  providerConnectionId: string
): AipProviderConnection | undefined {
  const model = settings.registeredModels.find((item) => item.providerConnectionId === providerConnectionId)
    ?? settings.registeredModels.find((item) => item.provider === providerConnectionId);
  const provider = model?.provider ?? providerFromId(providerConnectionId);
  if (!provider) return undefined;
  const kind = model?.kind ?? (provider === "local" ? "embedding" : "chat");
  const apiBase = cleanOptionalString(model?.apiBase);
  return {
    id: cleanOptionalString(model?.providerConnectionId) ?? providerConnectionId,
    kind,
    provider,
    displayName: displayNameFromProvider(provider),
    status: "enabled",
    ...(apiBase ? { apiBase } : {}),
    updatedAt: model?.updatedAt ?? nowIso(),
    ...(model?.updatedBy ? { updatedBy: model.updatedBy } : {})
  };
}

export async function listAipModelCredentials(
  appRoot: string,
  actor?: AipCredentialActor | null,
  options: AipModelCredentialListOptions = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<PlatformSecretMetadata[]> {
  const tenant = requireAipTenantScope(actor, "List AIP model credentials");
  const credentials = await createPlatformSecretStore(appRoot, storage, persistence).listSecrets({
    purpose: "aip_model_api_key"
  }, tenant);
  if (options.includeAll) return credentials;
  return credentials.filter((credential) =>
    (options.includePlatform && credential.scope === "platform")
    || isAipCredentialVisibleToActor(credential, actor)
  );
}

export async function deleteAipModelCredential(
  appRoot: string,
  credentialRefInput: string,
  actor?: AipCredentialActor | null,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService
): Promise<{ settings: AipControlSettings; credentialRef: PlatformSecretMetadata }> {
  const tenant = requireAipTenantScope(actor, "Delete AIP model credential");
  const credentialRef = safeSecretRefSegment(requiredString(credentialRefInput, "credential ref"));
  const secretStore = createPlatformSecretStore(appRoot, storage, persistence);
  const credential = (await secretStore.listSecrets({ purpose: "aip_model_api_key" }, tenant))
    .find((item) => item.ref === credentialRef);
  if (!credential) {
    throw new AipControlSettingsError(`AIP model credential was not found: ${credentialRef}`, 404);
  }

  const settings = await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
  const updatedBy = cleanOptionalString(actor?.username) ?? cleanOptionalString(actor?.displayName) ?? cleanOptionalString(actor?.userId);
  const nextProviderConnections = settings.providerConnections.map((connection) => {
    const credentialRefs = providerConnectionCredentialRefs(connection).filter((ref) => ref.ref !== credential.ref);
    if (credentialRefs.length === providerConnectionCredentialRefs(connection).length) return connection;
    return {
      ...connection,
      credentialRefs,
      updatedAt: nowIso(),
      ...(updatedBy ? { updatedBy } : {})
    };
  });
  const nextModels = settings.registeredModels.map((model) => {
    const credentialRefs = modelCredentialRefs(model).filter((ref) => ref.ref !== credential.ref);
    if (credentialRefs.length === modelCredentialRefs(model).length) return model;
    return {
      ...model,
      credentialRefs,
      updatedAt: nowIso(),
      ...(updatedBy ? { updatedBy } : {})
    };
  });
  const settingsChanged = nextModels.some((model, index) => model !== settings.registeredModels[index])
    || nextProviderConnections.some((connection, index) => connection !== settings.providerConnections[index]);
  const persistenceService = requireAipControlPersistence(persistence);
  const preparedSettings = settingsChanged
    ? await prepareAipControlSettingsWrite(appRoot, {
        providerConnections: nextProviderConnections,
        registeredModels: nextModels,
        ...(updatedBy ? { actor: updatedBy } : {})
      }, storage, persistenceService, modelResources, { currentSettings: settings, tenant })
    : { settings, operations: [] };
  await persistenceService.writeBatch([
    ...preparePlatformSecretDelete(credential, storage, tenant),
    ...preparedSettings.operations
  ]);
  return {
    settings: preparedSettings.settings,
    credentialRef: credential
  };
}

function aipModelCredentialSecretRef(
  model: Pick<AipRegisteredModel, "id" | "model">,
  scope: PlatformSecretScope,
  owner?: PlatformSecretOwner
): string {
  const ownerSegment = scope === "user"
    ? safeSecretRefSegment(owner?.userId ?? owner?.username ?? "unknown-user")
    : "platform";
  return safeSecretRefSegment(`aip-control:${scope}:${ownerSegment}:model:${model.id || model.model}:api-key`);
}

function aipProviderCredentialSecretRef(
  providerConnection: Pick<AipProviderConnection, "id" | "provider">,
  scope: PlatformSecretScope,
  owner?: PlatformSecretOwner
): string {
  const ownerSegment = scope === "user"
    ? safeSecretRefSegment(owner?.userId ?? owner?.username ?? "unknown-user")
    : "platform";
  return safeSecretRefSegment(`aip-control:${scope}:${ownerSegment}:provider:${providerConnection.id || providerConnection.provider}:api-key`);
}
