import {
  ensureDirectConnectionForLocalModelEndpoint,
  loadAgentConfig,
  OpenAICompatibleChat
} from "#agent";
import type { ProviderConfig, ProviderKind } from "#agent";
import type {
  AipAccessMode,
  AipAccessPolicy,
  AipControlEffectiveSettings,
  AipControlSettings,
  AipControlSettingsUpdateRequest,
  AipEmbeddingRequestFormat,
  AipLlmConnectionTestRequest,
  AipLlmConnectionTestResponse,
  AipModelCredentialUpdateRequest,
  AipProviderConnection,
  AipRegisteredModelKind,
  AipRegisteredModel,
  AipRegisteredModelProvider,
  AipSpeechModelOptions,
  AipSpeechResponseFormat,
  PlatformSecretMetadata,
  PlatformSecretRef,
  PlatformSecretScope
} from "#shared/aip-control";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformAipControlService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import {
  createPlatformSecretStore,
  preparePlatformSecretDelete,
  preparePlatformSecretPut,
  safeSecretRefSegment,
  type PlatformSecretOwner
} from "../platform/secrets/platform_secret_store.js";
import type { PlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import type {
  PlatformTenantScope,
  ResolvedPlatformTenantScope
} from "../platform/tenancy/platform_tenant_scope.js";
import {
  aipRegisteredModelsFromModelRegistry,
  defaultModelIdsFromModelRegistry
} from "../platform/model-resources/platform_model_resource_registry.js";
import type {
  PlatformAipControlPersistence,
  StoredAipControlSettings
} from "./platform_aip_control_persistence.js";
import {
  AIP_MODEL_ID_RE,
  cleanOptionalString,
  displayNameFromModel,
  finiteNumber,
  normalizeCapabilities,
  normalizeModelId,
  normalizeModelPricing,
  normalizeModelRateLimits,
  normalizeModelStatus,
  normalizeStringList,
  numberFromEnv,
  positiveInteger
} from "./aip_control_model_normalization.js";

const AIP_CONTROL_AREA = "aip-control";
const AIP_CONTROL_SETTINGS_VERSION = 1;
const DEFAULT_CHAT_MAX_OUTPUT_TOKENS = 30_000;
const DEFAULT_SPEECH_API_PATH = "/audio/speech";

function defaultSpeechApiPath(provider: AipRegisteredModelProvider): string {
  return provider === "openai_mimo" ? "/chat/completions" : DEFAULT_SPEECH_API_PATH;
}
const DEFAULT_SPEECH_RESPONSE_FORMAT: AipSpeechResponseFormat = "wav";

export class AipControlSettingsError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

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
    testLlmConnection: (request, actor) => testAipLlmConnection(appRoot, request, actor, storage, persistence, modelResources)
  };
}

export interface AipLlmProviderConfigResolution {
  config: ProviderConfig;
  settings: AipControlSettings | null;
  selectedModel: AipRegisteredModel | null;
  requestedModelId: string | undefined;
}

export interface AipEmbeddingProviderConfig {
  provider: AipRegisteredModelProvider;
  model: string;
  apiBase: string;
  apiPath: string;
  requestFormat: AipEmbeddingRequestFormat;
  apiKey: string;
  authMode?: "api_key" | "api_key_header" | "none";
  timeoutMs: number;
}

export interface AipEmbeddingProviderConfigResolution {
  config: AipEmbeddingProviderConfig;
  settings: AipControlSettings | null;
  selectedModel: AipRegisteredModel | null;
  requestedModelId: string | undefined;
}

export interface AipSpeechProviderConfig {
  provider: AipRegisteredModelProvider;
  model: string;
  apiBase: string;
  apiPath: string;
  apiKey: string;
  authMode?: "api_key" | "api_key_header" | "none";
  defaultVoice: string;
  responseFormat: AipSpeechResponseFormat;
  speed: number;
  timeoutMs: number;
}

export interface AipSpeechProviderConfigResolution {
  config: AipSpeechProviderConfig;
  settings: AipControlSettings;
  selectedModel: AipRegisteredModel;
  requestedModelId: string | undefined;
}

export interface AipSpeechRequestOptions {
  voice?: string;
  responseFormat?: AipSpeechResponseFormat;
  speed?: number;
  signal?: AbortSignal;
}

export interface AipSpeechResult {
  audio: Uint8Array;
  contentType: string;
  model: string;
  voice: string;
  responseFormat: AipSpeechResponseFormat;
}

export interface AipLlmProviderConfigOptions {
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  modelId?: string;
  settingsOverride?: AipControlSettings;
  enforceAccess?: boolean;
  actor?: AipCredentialActor | null;
  tenant: PlatformTenantScope;
  modelResources?: Pick<PlatformModelResourceRegistryService, "registry">;
}

export interface AipLlmConfiguredOptions extends AipLlmProviderConfigOptions {
  anyAccount?: boolean;
}

export interface AipCredentialActor extends PlatformSecretOwner, PlatformTenantScope {}

export interface AipModelCredentialWriteResult {
  settings: AipControlSettings;
  model: AipRegisteredModel;
  credentialRef: PlatformSecretRef;
}

export interface AipProviderCredentialWriteResult {
  settings: AipControlSettings;
  providerConnection: AipProviderConnection;
  credentialRef: PlatformSecretRef;
}

export interface AipProviderCredentialWriteOptions {
  allowProviderConfiguration?: boolean;
}

export interface AipControlSettingsWriteOptions {
  preserveStoredCredentialRefs?: boolean;
  currentSettings?: AipControlSettings;
  tenant?: PlatformTenantScope;
}

export interface PreparedAipControlSettingsWrite {
  settings: AipControlSettings;
  operations: PlatformPersistenceWriteOperation[];
}

export interface AipModelCredentialListOptions {
  includeAll?: boolean;
  includePlatform?: boolean;
}

function aipControlNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function requireAipTenantScope(
  scope: PlatformTenantScope | null | undefined,
  operation = "AIP control operation"
): ResolvedPlatformTenantScope {
  const organizationId = scope?.organizationId?.trim();
  const spaceId = scope?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new AipControlSettingsError(`${operation} requires explicit organizationId and spaceId`, 400);
  }
  return { organizationId, spaceId };
}

function requireAipControlPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new AipControlSettingsError("PostgreSQL persistence is required for AIP control settings", 503);
  }
  return persistence;
}

function requirePlatformAipControlPersistence(
  persistence: PlatformPersistenceService
): PlatformAipControlPersistence {
  if (!persistence.aipControl) {
    throw new AipControlSettingsError("PostgreSQL dedicated AIP control persistence is required", 503);
  }
  return persistence.aipControl;
}

function nowIso(): string {
  return new Date().toISOString();
}

function defaultProviderConnectionId(
  provider: AipRegisteredModelProvider,
  kind: AipRegisteredModelKind = "chat"
): string {
  if (kind === "speech") return `${provider}-speech`;
  if (kind === "omni") return `${provider}-omni`;
  return provider;
}

function isConversationalModelKind(kind: AipRegisteredModelKind): boolean {
  return kind === "chat" || kind === "omni";
}

function modelKindMatches(modelKind: AipRegisteredModelKind, requestedKind: AipRegisteredModelKind): boolean {
  return requestedKind === "chat" ? isConversationalModelKind(modelKind) : modelKind === requestedKind;
}

function displayNameFromProvider(provider: AipRegisteredModelProvider): string {
  switch (provider) {
    case "openai_compatible":
      return "OpenAI-compatible";
    case "openai_mimo":
      return "Xiaomi MiMo";
    case "azure_openai":
      return "Azure OpenAI";
    case "deepseek":
      return "DeepSeek";
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic";
    case "google":
      return "Google";
    case "local":
      return "Local runtime";
    default:
      return displayNameFromModel(String(provider));
  }
}

function defaultEmbeddingApiPath(provider: AipRegisteredModelProvider): string {
  return "/embeddings";
}

function defaultEmbeddingRequestFormat(provider: AipRegisteredModelProvider): AipEmbeddingRequestFormat {
  return provider === "local" ? "input_only" : "openai";
}

function defaultUpdatedAt(): string {
  return new Date(0).toISOString();
}

export function defaultAipControlSettings(actor?: string): AipControlSettings {
  const updatedAt = defaultUpdatedAt();
  return normalizeAipControlSettings({
    version: AIP_CONTROL_SETTINGS_VERSION,
    aipEnabled: true,
    palantirModelAccess: { mode: "everyone", groupIds: [] },
    registeredModelAccess: { mode: "everyone", groupIds: [] },
    allowExperimentalModels: false,
    geoRestriction: process.env.AIP_GEO_RESTRICTION?.trim() ?? "",
    defaultChatModelId: "",
    defaultEmbeddingModelId: "",
    defaultSpeechModelId: "",
    providerConnections: [],
    registeredModels: [],
    updatedAt,
    updatedBy: actor
  });
}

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

async function aipControlSettingsForProbe(
  appRoot: string,
  request: AipLlmConnectionTestRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  modelResources?: PlatformModelResourceRegistryService,
  tenant?: ResolvedPlatformTenantScope
): Promise<AipControlSettings> {
  const current = await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
  if (!request.settings) return current;
  const { actor: _actor, ...draft } = request.settings;
  return normalizeAipControlSettings({
    ...current,
    ...draft,
    version: AIP_CONTROL_SETTINGS_VERSION,
    updatedAt: current.updatedAt,
    updatedBy: current.updatedBy
  });
}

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

export function buildEffectiveAipControlSettings(settings: AipControlSettings): AipControlEffectiveSettings {
  const enabledModels = settings.registeredModels.filter((model) => model.status === "enabled");
  const chatModels = enabledModels.filter((model) => isConversationalModelKind(model.kind));
  const embeddingModels = enabledModels.filter((model) => model.kind === "embedding");
  const speechModels = enabledModels.filter((model) => model.kind === "speech");
  const defaultChatModel = selectAipRegisteredModel(settings, "runtime-default", "chat")?.id ?? null;
  const defaultEmbeddingModel = selectAipRegisteredModel(settings, "runtime-default", "embedding")?.id ?? null;
  const defaultSpeechModel = selectAipRegisteredModel(settings, "runtime-default", "speech")?.id ?? null;
  const configuredProviderConnectionCount = settings.providerConnections.filter((connection) =>
    connection.authMode === "none"
    || providerConnectionCredentialRefs(connection).some((ref) => ref.status !== "missing")
  ).length;
  return {
    chatModelOptions: chatModels.map((model) => model.id),
    embeddingModelOptions: embeddingModels.map((model) => model.id),
    speechModelOptions: speechModels.map((model) => model.id),
    defaultChatModel,
    defaultEmbeddingModel,
    defaultSpeechModel,
    providerConnectionCount: settings.providerConnections.length,
    configuredProviderConnectionCount,
    registeredModelCount: settings.registeredModels.length,
    enabledModelCount: enabledModels.length,
    enabledChatModelCount: chatModels.length,
    enabledEmbeddingModelCount: embeddingModels.length,
    enabledSpeechModelCount: speechModels.length,
    registeredModelAccess: settings.registeredModelAccess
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

async function resolveAipModelSecretApiKey(
  appRoot: string,
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null,
  actor: AipCredentialActor | null | undefined,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope?: PlatformTenantScope
): Promise<string | undefined> {
  const credentialRef = selectAipModelCredentialRef(settings, selectedModel, actor);
  if (!credentialRef) return undefined;
  try {
    return await createPlatformSecretStore(appRoot, storage, persistence)
      .getSecret(
        credentialRef,
        requireAipTenantScope(tenantScope, "Read AIP model credential")
      ) ?? undefined;
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? Number((error as { status?: unknown }).status)
      : 503;
    throw new AipControlSettingsError(
      error instanceof Error ? error.message : "Failed to resolve AIP model credential",
      Number.isFinite(status) ? status : 503
    );
  }
}

export async function createAipLlmProviderConfig(
  options: AipLlmProviderConfigOptions
): Promise<AipLlmProviderConfigResolution> {
  const agentConfig = loadAgentConfig().provider;
  const tenant = requireAipTenantScope(options.tenant, "Resolve AIP LLM provider");
  const settings = options.settingsOverride ??
    await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
  const selectedModel = settings ? selectAipRegisteredModel(settings, options.modelId, "chat") : null;
  if (settings && options.enforceAccess !== false) {
    validateAipModelAccess(settings, selectedModel, options.modelId, "chat");
  }
  if (!selectedModel) {
    throw new AipControlSettingsError(`AIP chat model is not registered: ${options.modelId ?? settings.defaultChatModelId}`, 409);
  }
  const apiKeyFromSecretRef = await resolveAipModelSecretApiKey(
    options.appRoot,
    settings,
    selectedModel,
    options.actor,
    options.storage,
    options.persistence,
    tenant
  );
  const requestedModel = cleanOptionalString(options.modelId);
  const apiBase = requiredRegisteredModelApiBase(settings, selectedModel, "chat");
  const providerConnection = providerConnectionForModel(settings, selectedModel);
  const qwenChatTemplateThinkingControl = /\bqwen(?:[\d._-]|\b)/iu.test([
    selectedModel.id,
    selectedModel.displayName,
    selectedModel.model
  ].join(" "));
  const thinkingMode = selectedModel.thinkingMode
    ?? (selectedModel.provider === "deepseek" || /^mimo(?:-|$)/iu.test(selectedModel.model) || qwenChatTemplateThinkingControl
      ? "disabled" as const
      : undefined);
  const config: ProviderConfig = {
    ...agentConfig,
    name: selectedModel.provider,
    provider: providerKindFromValue(selectedModel.provider),
    model: selectedModel.model,
    apiBase,
    apiKey: apiKeyFromSecretRef || "",
    authMode: normalizeProviderAuthMode(providerConnection?.authMode, selectedModel.kind, selectedModel.provider),
    apiVersion: agentConfig.apiVersion,
    temperature: selectedModel?.temperature ?? agentConfig.temperature,
    maxTokens: selectedModel?.maxOutputTokens ?? agentConfig.maxTokens,
    timeoutMs: agentConfig.timeoutMs,
    maxRetries: agentConfig.maxRetries,
    // Reasoning-first providers enable thinking when the field is omitted.
    // Keep the governed platform default non-thinking for interactive latency;
    // callers can still opt in per run or through an explicit model setting.
    ...(thinkingMode ? { thinkingMode } : {}),
    ...(qwenChatTemplateThinkingControl ? { chatTemplateThinkingControl: true } : {})
  };
  return {
    config,
    settings,
    selectedModel,
    requestedModelId: requestedModel
  };
}

export async function isAipLlmConfigured(
  options: AipLlmConfiguredOptions
): Promise<boolean> {
  try {
    const tenant = requireAipTenantScope(options.tenant, "Check AIP LLM provider");
    const settings = options.settingsOverride ??
      await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
    const selectedModel = settings ? selectAipRegisteredModel(settings, options.modelId, "chat") : null;
    if (!selectedModel) return false;
    const providerConnection = providerConnectionForModel(settings, selectedModel);
    if (normalizeProviderAuthMode(providerConnection?.authMode, selectedModel.kind, selectedModel.provider) === "none") return true;
    const refs = [
      ...modelCredentialRefs(selectedModel),
      ...providerConnectionCredentialRefs(providerConnectionForModel(settings, selectedModel))
    ];
    const candidates = options.anyAccount
      ? refs
      : [selectAipCredentialRef(refs, options.actor)].filter((ref): ref is PlatformSecretRef => Boolean(ref));
    const secrets = createPlatformSecretStore(options.appRoot, options.storage, options.persistence);
    for (const ref of candidates) {
      if (cleanOptionalString(await secrets.getSecret(ref, tenant))) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function createAipEmbeddingProviderConfig(
  options: AipLlmProviderConfigOptions
): Promise<AipEmbeddingProviderConfigResolution> {
  const tenant = requireAipTenantScope(options.tenant, "Resolve AIP embedding provider");
  const settings = options.settingsOverride ??
    await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
  const selectedModel = settings ? selectAipRegisteredModel(settings, options.modelId, "embedding") : null;
  if (settings && options.enforceAccess !== false) {
    validateAipModelAccess(settings, selectedModel, options.modelId, "embedding");
  }
  if (!selectedModel) {
    throw new AipControlSettingsError(`AIP embedding model is not registered: ${options.modelId ?? settings.defaultEmbeddingModelId}`, 409);
  }
  const apiKeyFromSecretRef = await resolveAipModelSecretApiKey(
    options.appRoot,
    settings,
    selectedModel,
    options.actor,
    options.storage,
    options.persistence,
    tenant
  );
  const requestedModel = cleanOptionalString(options.modelId);
  const apiBase = requiredRegisteredModelApiBase(settings, selectedModel, "embedding");
  const provider = selectedModel.provider;
  const providerConnection = providerConnectionForModel(settings, selectedModel);
  const config: AipEmbeddingProviderConfig = {
    provider,
    model: selectedModel.model,
    apiBase,
    apiPath: normalizedApiPath(selectedModel.apiPath),
    requestFormat: normalizeEmbeddingRequestFormat(selectedModel?.requestFormat, provider),
    apiKey: apiKeyFromSecretRef || "",
    authMode: normalizeProviderAuthMode(providerConnection?.authMode, selectedModel.kind, provider),
    timeoutMs: numberFromEnv("AIP_EMBEDDING_TIMEOUT", 45) * 1000
  };
  return {
    config,
    settings,
    selectedModel,
    requestedModelId: requestedModel
  };
}

export async function createAipSpeechProviderConfig(
  options: AipLlmProviderConfigOptions
): Promise<AipSpeechProviderConfigResolution> {
  const tenant = requireAipTenantScope(options.tenant, "Resolve AIP speech provider");
  const settings = options.settingsOverride ??
    await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
  const selectedModel = selectAipRegisteredModel(settings, options.modelId, "speech");
  if (options.enforceAccess !== false) {
    validateAipModelAccess(settings, selectedModel, options.modelId, "speech");
  }
  if (!selectedModel) {
    throw new AipControlSettingsError(`AIP speech model is not registered: ${options.modelId ?? settings.defaultSpeechModelId}`, 409);
  }
  const apiKeyFromSecretRef = await resolveAipModelSecretApiKey(
    options.appRoot,
    settings,
    selectedModel,
    options.actor,
    options.storage,
    options.persistence,
    tenant
  );
  const speech = normalizeSpeechModelOptions(selectedModel.speech);
  const providerConnection = providerConnectionForModel(settings, selectedModel);
  return {
    config: {
      provider: selectedModel.provider,
      model: selectedModel.model,
      apiBase: requiredRegisteredModelApiBase(settings, selectedModel, "speech"),
      apiPath: normalizedApiPath(selectedModel.apiPath ?? defaultSpeechApiPath(selectedModel.provider)),
      apiKey: apiKeyFromSecretRef || "",
      authMode: selectedModel.provider === "openai_mimo"
        ? "api_key_header"
        : normalizeProviderAuthMode(providerConnection?.authMode, selectedModel.kind, selectedModel.provider),
      defaultVoice: speech.defaultVoice,
      responseFormat: speech.responseFormat,
      speed: speech.speed,
      timeoutMs: numberFromEnv("AIP_SPEECH_TIMEOUT", 90) * 1000
    },
    settings,
    selectedModel,
    requestedModelId: cleanOptionalString(options.modelId)
  };
}

function requiredRegisteredModelApiBase(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel,
  kind: AipRegisteredModelKind
): string {
  const apiBase = (cleanOptionalString(selectedModel.apiBase)
    ?? cleanOptionalString(providerConnectionForModel(settings, selectedModel)?.apiBase))?.replace(/\/$/, "");
  if (!apiBase) {
    throw new AipControlSettingsError(`AIP ${kind} model is missing API base: ${selectedModel.id}`, 409);
  }
  return requiredAbsoluteHttpApiBase(apiBase, `AIP ${kind} model API base: ${selectedModel.id}`, 409);
}

function validateAipControlApiBases(settings: AipControlSettings): void {
  for (const [index, connection] of settings.providerConnections.entries()) {
    if (connection.apiBase) {
      requiredAbsoluteHttpApiBase(connection.apiBase, `providerConnections[${index}].apiBase`);
    }
  }
  for (const [index, model] of settings.registeredModels.entries()) {
    if (model.apiBase) {
      requiredAbsoluteHttpApiBase(model.apiBase, `registeredModels[${index}].apiBase`);
    }
  }
}

function requiredAbsoluteHttpApiBase(value: string, field: string, status = 400): string {
  const base = value.replace(/\/$/, "");
  try {
    const parsed = new URL(base);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname) {
      return base;
    }
  } catch {
    // Report the same governed validation error for malformed and relative URLs.
  }
  throw new AipControlSettingsError(`${field} must be an absolute HTTP(S) URL`, status);
}

function providerKindFromValue(value: unknown): ProviderKind {
  switch (value) {
    case "azure_openai":
    case "anthropic":
    case "google":
    case "local":
      return value;
    case "openai":
      return "openai";
    case "openai_mimo":
      return "openai_mimo";
    case "deepseek":
    case "openai_compatible":
    default:
      return "openai_compatible";
  }
}

export async function testAipLlmConnection(
  appRoot: string,
  request: AipLlmConnectionTestRequest = {},
  actor?: AipCredentialActor | null,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService
): Promise<AipLlmConnectionTestResponse> {
  const startedAt = Date.now();
  const tenant = requireAipTenantScope(actor, "Test AIP LLM connection");
  const consumer = cleanOptionalString(request.consumer) ?? "aip-control";
  const generatedAt = nowIso();
  let probeSettings: AipControlSettings;
  try {
    probeSettings = await aipControlSettingsForProbe(appRoot, request, storage, persistence, modelResources, tenant);
    const requestedModel = cleanOptionalString(request.modelId);
    const selectedAnyModel = probeSettings ? (
      requestedModel && requestedModel !== "runtime-default"
        ? probeSettings.registeredModels.find((model) => model.id === requestedModel || model.model === requestedModel) ?? null
        : selectAipRegisteredModel(probeSettings, "runtime-default", "chat")
    ) : null;
    if (selectedAnyModel?.kind === "embedding") {
      return testAipEmbeddingConnection(
        appRoot,
        request,
        actor,
        tenant,
        storage,
        persistence,
        startedAt,
        generatedAt,
        consumer,
        modelResources,
        probeSettings
      );
    }
    if (selectedAnyModel?.kind === "speech") {
      return testAipSpeechConnection(
        appRoot,
        request,
        actor,
        tenant,
        storage,
        persistence,
        startedAt,
        generatedAt,
        consumer,
        modelResources,
        probeSettings
      );
    }
  } catch (error) {
    return llmConnectionResponse({
      ok: false,
      generatedAt,
      consumer,
      dryRun: request.dryRun === true,
      status: "failed",
      provider: "unknown",
      modelId: cleanOptionalString(request.modelId) ?? null,
      model: cleanOptionalString(request.modelId) ?? "unknown",
      apiBase: "",
      startedAt,
      error: sanitizeLlmError(error)
    });
  }
  let resolution: AipLlmProviderConfigResolution;
  try {
    resolution = await createAipLlmProviderConfig({
      appRoot,
      storage,
      persistence,
      modelId: request.modelId,
      settingsOverride: probeSettings,
      enforceAccess: true,
      actor,
      tenant,
      modelResources
    });
  } catch (error) {
    return llmConnectionResponse({
      ok: false,
      generatedAt,
      consumer,
      dryRun: request.dryRun === true,
      status: "failed",
      provider: "unknown",
      modelId: cleanOptionalString(request.modelId) ?? null,
      model: cleanOptionalString(request.modelId) ?? "unknown",
      apiBase: "",
      startedAt,
      error: sanitizeLlmError(error)
    });
  }

  const { config, selectedModel } = resolution;
  const base = {
    generatedAt,
    consumer,
    dryRun: request.dryRun === true,
    provider: String(selectedModel?.provider ?? config.name),
    modelKind: selectedModel?.kind ?? "chat",
    modelId: selectedModel?.id ?? resolution.requestedModelId ?? null,
    model: config.model,
    apiBase: config.apiBase,
    startedAt
  };

  if (request.dryRun) {
    return llmConnectionResponse({
      ...base,
      ok: true,
      status: "ready",
      contentPreview: "Resolved AIP LLM provider configuration without sending an external request."
    });
  }

  if (!config.apiKey && config.authMode !== "none") {
    return llmConnectionResponse({
      ...base,
      ok: false,
      status: "unconfigured",
      error: "Missing AIP Control credential for selected model. Store a platform/user credential in AIP Control."
    });
  }

  try {
    const client = new OpenAICompatibleChat({
      ...config,
      temperature: 0,
      maxTokens: Math.min(config.maxTokens, 32),
      timeoutMs: Math.min(config.timeoutMs, 45_000)
    });
    const prompt = cleanOptionalString(request.prompt) ?? "Reply with exactly: pong";
    const content = await client.complete([
      {
        role: "system",
        content: "You are a platform LLM connectivity probe. Return only the requested short answer."
      },
      { role: "user", content: prompt }
    ]);
    return llmConnectionResponse({
      ...base,
      ok: true,
      status: "ready",
      contentPreview: content.trim()
        ? content.slice(0, 160)
        : "Connection succeeded; provider returned an empty assistant message."
    });
  } catch (error) {
    return llmConnectionResponse({
      ...base,
      ok: false,
      status: "failed",
      error: sanitizeLlmError(error, config.apiKey)
    });
  }
}

async function testAipEmbeddingConnection(
  appRoot: string,
  request: AipLlmConnectionTestRequest,
  actor: AipCredentialActor | null | undefined,
  tenant: ResolvedPlatformTenantScope,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  startedAt: number,
  generatedAt: string,
  consumer: string,
  modelResources?: PlatformModelResourceRegistryService,
  settingsOverride?: AipControlSettings
): Promise<AipLlmConnectionTestResponse> {
  let resolution: AipEmbeddingProviderConfigResolution;
  try {
    resolution = await createAipEmbeddingProviderConfig({
      appRoot,
      storage,
      persistence,
      modelId: request.modelId,
      settingsOverride,
      enforceAccess: true,
      actor,
      tenant,
      modelResources
    });
  } catch (error) {
    return llmConnectionResponse({
      ok: false,
      generatedAt,
      consumer,
      dryRun: request.dryRun === true,
      status: "failed",
      provider: "unknown",
      modelId: cleanOptionalString(request.modelId) ?? null,
      model: cleanOptionalString(request.modelId) ?? "unknown",
      apiBase: "",
      startedAt,
      error: sanitizeLlmError(error)
    });
  }

  const { config, selectedModel } = resolution;
  const base = {
    generatedAt,
    consumer,
    dryRun: request.dryRun === true,
    provider: String(selectedModel?.provider ?? config.provider),
    modelKind: "embedding" as const,
    modelId: selectedModel?.id ?? resolution.requestedModelId ?? null,
    model: config.model,
    apiBase: config.apiBase,
    startedAt
  };

  if (request.dryRun) {
    return llmConnectionResponse({
      ...base,
      ok: true,
      status: "ready",
      contentPreview: "Resolved AIP embedding provider configuration without sending an external request."
    });
  }

  if (!config.apiKey && config.authMode !== "none") {
    return llmConnectionResponse({
      ...base,
      ok: false,
      status: "unconfigured",
      error: "Missing AIP Control credential for selected embedding model. Store a platform/user credential, or use a local embedding model that does not require an API key."
    });
  }

  try {
    const embedding = await requestAipEmbedding(config, cleanOptionalString(request.prompt) ?? "AIP embedding probe");
    return llmConnectionResponse({
      ...base,
      ok: true,
      status: "ready",
      contentPreview: `Embedding probe returned ${embedding.length} dimensions.`
    });
  } catch (error) {
    return llmConnectionResponse({
      ...base,
      ok: false,
      status: "failed",
      error: sanitizeLlmError(error, config.apiKey)
    });
  }
}

async function testAipSpeechConnection(
  appRoot: string,
  request: AipLlmConnectionTestRequest,
  actor: AipCredentialActor | null | undefined,
  tenant: ResolvedPlatformTenantScope,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  startedAt: number,
  generatedAt: string,
  consumer: string,
  modelResources?: PlatformModelResourceRegistryService,
  settingsOverride?: AipControlSettings
): Promise<AipLlmConnectionTestResponse> {
  let resolution: AipSpeechProviderConfigResolution;
  try {
    resolution = await createAipSpeechProviderConfig({
      appRoot,
      storage,
      persistence,
      modelId: request.modelId,
      settingsOverride,
      enforceAccess: true,
      actor,
      tenant,
      modelResources
    });
  } catch (error) {
    return llmConnectionResponse({
      ok: false,
      generatedAt,
      consumer,
      dryRun: request.dryRun === true,
      status: "failed",
      provider: "unknown",
      modelKind: "speech",
      modelId: cleanOptionalString(request.modelId) ?? null,
      model: cleanOptionalString(request.modelId) ?? "unknown",
      apiBase: "",
      startedAt,
      error: sanitizeLlmError(error)
    });
  }
  const { config, selectedModel } = resolution;
  const base = {
    generatedAt,
    consumer,
    dryRun: request.dryRun === true,
    provider: String(selectedModel.provider),
    modelKind: "speech" as const,
    modelId: selectedModel.id,
    model: config.model,
    apiBase: config.apiBase,
    startedAt
  };
  if (request.dryRun) {
    return llmConnectionResponse({
      ...base,
      ok: true,
      status: "ready",
      contentPreview: "Resolved AIP speech provider configuration without sending an external request."
    });
  }
  if (!config.apiKey && config.authMode !== "none") {
    return llmConnectionResponse({
      ...base,
      ok: false,
      status: "unconfigured",
      error: "Missing AIP Control credential for selected speech model. Store a platform/user credential."
    });
  }
  try {
    const result = await requestAipSpeech(
      config,
      cleanOptionalString(request.prompt) ?? "AIP speech connectivity probe."
    );
    return llmConnectionResponse({
      ...base,
      ok: true,
      status: "ready",
      contentPreview: `Speech probe returned ${result.contentType} (${result.audio.byteLength} bytes).`
    });
  } catch (error) {
    return llmConnectionResponse({
      ...base,
      ok: false,
      status: "failed",
      error: sanitizeLlmError(error, config.apiKey)
    });
  }
}

export async function requestAipEmbedding(
  config: AipEmbeddingProviderConfig,
  input: string,
  options: { signal?: AbortSignal } = {}
): Promise<number[]> {
  const endpoint = embeddingEndpoint(config);
  ensureDirectConnectionForLocalModelEndpoint(endpoint);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  applyAipApiKeyHeader(headers, config.apiKey, config.authMode);
  const body = config.requestFormat === "input_only"
    ? { input }
    : { model: config.model, input };
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      signal: controller.signal
    });
    const text = await readAipResponseText(response, AIP_EMBEDDING_MAX_RESPONSE_BYTES, "Embedding provider response");
    if (!response.ok) {
      throw new AipControlSettingsError(`Embedding provider returned ${response.status}: ${text.slice(0, 300)}`, response.status);
    }
    return extractEmbeddingVector(JSON.parse(text));
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function requestAipSpeech(
  config: AipSpeechProviderConfig,
  input: string,
  options: AipSpeechRequestOptions = {}
): Promise<AipSpeechResult> {
  const normalizedInput = cleanOptionalString(input);
  if (!normalizedInput) {
    throw new AipControlSettingsError("Speech input is required");
  }
  const responseFormat = normalizeSpeechResponseFormat(options.responseFormat ?? config.responseFormat);
  const voice = cleanOptionalString(options.voice) ?? config.defaultVoice;
  const speed = speechSpeed(options.speed ?? config.speed);
  const chatCompletionsSpeech = config.provider === "openai_mimo";
  const endpoint = `${config.apiBase.replace(/\/$/, "")}${normalizedApiPath(config.apiPath)}`;
  ensureDirectConnectionForLocalModelEndpoint(endpoint);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(!chatCompletionsSpeech ? { Accept: audioAcceptHeader(responseFormat) } : {})
  };
  applyAipApiKeyHeader(headers, config.apiKey, config.authMode);
  if (!config.apiKey && config.authMode !== "none") {
    throw new AipControlSettingsError(`Missing API key for ${config.provider}`, 409);
  }
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(chatCompletionsSpeech
        ? {
            model: config.model,
            messages: [{
              role: "user",
              content: speechStyleInstruction(speed)
            }, {
              role: "assistant",
              content: normalizedInput
            }],
            audio: {
              format: responseFormat,
              voice
            }
          }
        : {
            model: config.model,
            input: normalizedInput,
            voice,
            speed,
            response_format: responseFormat
          }),
      redirect: "error",
      signal: controller.signal
    });
    if (!response.ok) {
      const errorBody = (await readAipResponseText(response, AIP_ERROR_MAX_RESPONSE_BYTES, "Speech provider error response")).slice(0, 500);
      throw new AipControlSettingsError(`Speech provider returned ${response.status}: ${errorBody}`, response.status);
    }
    if (chatCompletionsSpeech) {
      const payload = JSON.parse(await readAipResponseText(response, AIP_SPEECH_JSON_MAX_RESPONSE_BYTES, "Speech provider JSON response")) as unknown;
      return {
        audio: chatCompletionSpeechAudio(payload),
        contentType: audioContentType(responseFormat),
        model: config.model,
        voice,
        responseFormat
      };
    }
    return {
      audio: await readAipResponseBytes(response, AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES, "Speech provider audio response"),
      contentType: response.headers.get("content-type")?.split(";")[0]?.trim() || audioContentType(responseFormat),
      model: config.model,
      voice,
      responseFormat
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export const AIP_EMBEDDING_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
export const AIP_SPEECH_JSON_MAX_RESPONSE_BYTES = 48 * 1024 * 1024;
const AIP_ERROR_MAX_RESPONSE_BYTES = 64 * 1024;

async function readAipResponseText(response: Response, maxBytes: number, label: string): Promise<string> {
  return new TextDecoder().decode(await readAipResponseBytes(response, maxBytes, label));
}

async function readAipResponseBytes(response: Response, maxBytes: number, label: string): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new AipControlSettingsError(`${label} exceeded ${maxBytes} bytes`, 502);
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new AipControlSettingsError(`${label} exceeded ${maxBytes} bytes`, 502);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function speechStyleInstruction(speed: number): string {
  return speed === 1
    ? "Read the supplied text naturally and clearly."
    : `Read the supplied text naturally and clearly at approximately ${speed}x speed.`;
}

function applyAipApiKeyHeader(
  headers: Record<string, string>,
  apiKey: string,
  authMode: "api_key" | "api_key_header" | "none" | undefined
): void {
  if (!apiKey) return;
  if (authMode === "api_key_header") headers["api-key"] = apiKey;
  else headers.Authorization = `Bearer ${apiKey}`;
}

function chatCompletionSpeechAudio(payload: unknown): Uint8Array {
  const choices = payload && typeof payload === "object" && Array.isArray((payload as { choices?: unknown }).choices)
    ? (payload as { choices: unknown[] }).choices
    : [];
  const first = choices[0];
  const message = first && typeof first === "object" ? (first as { message?: unknown }).message : null;
  const audio = message && typeof message === "object" ? (message as { audio?: unknown }).audio : null;
  const data = audio && typeof audio === "object" ? (audio as { data?: unknown }).data : null;
  if (typeof data !== "string" || !data.trim()) {
    throw new AipControlSettingsError("Speech chat completion response must include choices[0].message.audio.data", 502);
  }
  const base64 = data.includes(",") && /^data:/i.test(data) ? data.slice(data.indexOf(",") + 1) : data;
  const decoded = Buffer.from(base64, "base64");
  if (!decoded.byteLength) {
    throw new AipControlSettingsError("Speech chat completion returned empty audio data", 502);
  }
  return new Uint8Array(decoded);
}

function embeddingEndpoint(config: AipEmbeddingProviderConfig): string {
  const base = config.apiBase.replace(/\/$/, "");
  return `${base}${normalizedApiPath(config.apiPath)}`;
}

function extractEmbeddingVector(value: unknown): number[] {
  if (!value || typeof value !== "object") {
    throw new AipControlSettingsError("Embedding provider response must be an object", 502);
  }
  const data = (value as { data?: unknown }).data;
  if (!Array.isArray(data) || !data.length || typeof data[0] !== "object" || data[0] === null) {
    throw new AipControlSettingsError("Embedding provider response must include data[0]", 502);
  }
  const embedding = (data[0] as { embedding?: unknown }).embedding;
  if (!Array.isArray(embedding) || !embedding.length || !embedding.every((item) => typeof item === "number" && Number.isFinite(item))) {
    throw new AipControlSettingsError("Embedding provider response must include a numeric embedding vector", 502);
  }
  return embedding;
}

export function selectAipRegisteredModel(
  settings: AipControlSettings,
  requestedModel: string | undefined,
  kind: AipRegisteredModelKind = "chat"
): AipRegisteredModel | null {
  const requested = cleanOptionalString(requestedModel);
  const lookup = (value: string | undefined): AipRegisteredModel | null => {
    if (!value) return null;
    return settings.registeredModels.find((model) =>
      modelKindMatches(model.kind, kind) && (model.id === value || model.model === value)
    ) ?? null;
  };
  const defaultModelId = defaultModelIdForKind(settings, kind);
  return requested && requested !== "runtime-default"
    ? lookup(requested)
    : lookup(defaultModelId) ?? settings.registeredModels.find((model) => model.status === "enabled" && modelKindMatches(model.kind, kind)) ?? null;
}

function defaultModelIdForKind(settings: AipControlSettings, kind: AipRegisteredModelKind): string {
  if (kind === "embedding") return settings.defaultEmbeddingModelId;
  if (kind === "speech") return settings.defaultSpeechModelId;
  return settings.defaultChatModelId;
}

function validateAipModelAccess(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null,
  requestedModel: string | undefined,
  kind: AipRegisteredModelKind = "chat"
): void {
  if (!settings.aipEnabled) {
    throw new AipControlSettingsError("AIP model access is disabled in the platform control panel.", 503);
  }
  if (!selectedModel) {
    const defaultModelId = defaultModelIdForKind(settings, kind);
    throw new AipControlSettingsError(`AIP ${kind} model is not registered: ${requestedModel ?? defaultModelId}`, 409);
  }
  if (selectedModel.status !== "enabled") {
    throw new AipControlSettingsError(`AIP model is disabled: ${selectedModel.id}`, 409);
  }
  const providerConnection = providerConnectionForModel(settings, selectedModel);
  if (providerConnection?.status === "disabled") {
    throw new AipControlSettingsError(`AIP provider connection is disabled: ${providerConnection.id}`, 409);
  }
  if (settings.registeredModelAccess.mode === "nobody") {
    throw new AipControlSettingsError("Registered model access is disabled in the platform control panel.", 403);
  }
}

function llmConnectionResponse(input: Omit<AipLlmConnectionTestResponse, "kind" | "durationMs"> & {
  startedAt: number;
}): AipLlmConnectionTestResponse {
  const { startedAt, ...response } = input;
  return {
    kind: "aip_llm_connection_test",
    durationMs: Date.now() - startedAt,
    ...response
  };
}

function sanitizeLlmError(error: unknown, secret?: string): string {
  const message = error instanceof Error ? error.message : String(error);
  const redacted = secret ? message.split(secret).join("[redacted]") : message;
  return redacted.slice(0, 500);
}

export function normalizeAipControlSettings(value: unknown): AipControlSettings {
  if (!value || typeof value !== "object") {
    throw new AipControlSettingsError("AIP control settings must be an object");
  }
  const raw = value as Partial<AipControlSettings>;
  if (raw.version !== AIP_CONTROL_SETTINGS_VERSION && raw.version !== undefined) {
    throw new AipControlSettingsError("Unsupported AIP control settings version");
  }
  const registeredModels = normalizeRegisteredModels(raw.registeredModels);
  const providerConnections = normalizeProviderConnections(raw.providerConnections, registeredModels);
  const defaultChatCandidate = cleanOptionalString(raw.defaultChatModelId);
  const defaultEmbeddingCandidate = cleanOptionalString(raw.defaultEmbeddingModelId);
  const defaultSpeechCandidate = cleanOptionalString(raw.defaultSpeechModelId);
  const defaultChatModelId = registeredModels.some((model) =>
    isConversationalModelKind(model.kind) && (model.id === defaultChatCandidate || model.model === defaultChatCandidate)
  )
    ? defaultChatCandidate as string
    : registeredModels.find((model) => model.status === "enabled" && isConversationalModelKind(model.kind))?.id
      ?? registeredModels.find((model) => isConversationalModelKind(model.kind))?.id
      ?? "";
  const defaultEmbeddingModelId = registeredModels.some((model) =>
    model.kind === "embedding" && (model.id === defaultEmbeddingCandidate || model.model === defaultEmbeddingCandidate)
  )
    ? defaultEmbeddingCandidate as string
    : registeredModels.find((model) => model.status === "enabled" && model.kind === "embedding")?.id
      ?? registeredModels.find((model) => model.kind === "embedding")?.id
      ?? "";
  const defaultSpeechModelId = registeredModels.some((model) =>
    model.kind === "speech" && (model.id === defaultSpeechCandidate || model.model === defaultSpeechCandidate)
  )
    ? defaultSpeechCandidate as string
    : registeredModels.find((model) => model.status === "enabled" && model.kind === "speech")?.id
      ?? registeredModels.find((model) => model.kind === "speech")?.id
      ?? "";

  return {
    version: AIP_CONTROL_SETTINGS_VERSION,
    aipEnabled: raw.aipEnabled !== false,
    palantirModelAccess: normalizeAccessPolicy(raw.palantirModelAccess),
    registeredModelAccess: normalizeAccessPolicy(raw.registeredModelAccess),
    allowExperimentalModels: raw.allowExperimentalModels === true,
    geoRestriction: cleanOptionalString(raw.geoRestriction) ?? "",
    defaultChatModelId,
    defaultEmbeddingModelId,
    defaultSpeechModelId,
    providerConnections,
    registeredModels,
    updatedAt: cleanOptionalString(raw.updatedAt) ?? defaultUpdatedAt(),
    updatedBy: cleanOptionalString(raw.updatedBy)
  };
}

function normalizeRegisteredModels(models: unknown): AipRegisteredModel[] {
  if (!Array.isArray(models) || !models.length) {
    return [];
  }
  const seen = new Set<string>();
  return models.map((model, index) => normalizeRegisteredModel(model, index))
    .filter((model) => {
      if (seen.has(model.id)) return false;
      seen.add(model.id);
      return true;
    });
}

function normalizeRegisteredModel(value: unknown, index: number): AipRegisteredModel {
  if (!value || typeof value !== "object") {
    throw new AipControlSettingsError("registeredModels must contain objects");
  }
  const raw = value as Partial<AipRegisteredModel>;
  const model = requiredString(raw.model, `registeredModels[${index}].model`);
  const kind = normalizeModelKind(raw.kind, index);
  const provider = normalizeRegisteredProvider(raw.provider, raw.apiBase);
  const id = normalizeModelId(raw.id, model);
  const now = nowIso();
  const credentialRefs = normalizeCredentialRefs(raw.credentialRefs);
  const providerConnectionId = cleanOptionalString(raw.providerConnectionId)
    ?? defaultProviderConnectionId(provider, kind);
  return {
    id,
    kind,
    displayName: cleanOptionalString(raw.displayName) ?? displayNameFromModel(model),
    provider,
    providerConnectionId,
    model,
    status: normalizeModelStatus(raw.status),
    apiBase: cleanOptionalString(raw.apiBase)?.replace(/\/$/, ""),
    apiPath: kind === "embedding"
      ? normalizedApiPath(raw.apiPath ?? defaultEmbeddingApiPath(provider))
      : kind === "speech"
        ? normalizedApiPath(raw.apiPath ?? defaultSpeechApiPath(provider))
        : cleanOptionalString(raw.apiPath),
    requestFormat: kind === "embedding" ? normalizeEmbeddingRequestFormat(raw.requestFormat, provider) : undefined,
    ...(kind === "speech" ? { speech: normalizeSpeechModelOptions(raw.speech) } : {}),
    ...(credentialRefs.length ? { credentialRefs } : {}),
    capabilities: normalizeCapabilities(raw.capabilities, kind),
    contextWindow: positiveInteger(raw.contextWindow),
    maxOutputTokens: positiveInteger(raw.maxOutputTokens),
    temperature: finiteNumber(raw.temperature),
    thinkingMode: normalizeThinkingMode(raw.thinkingMode),
    ...(normalizeModelPricing(raw.pricing) ? { pricing: normalizeModelPricing(raw.pricing) } : {}),
    ...(normalizeModelRateLimits(raw.rateLimits) ? { rateLimits: normalizeModelRateLimits(raw.rateLimits) } : {}),
    experimental: raw.experimental === true,
    notes: cleanOptionalString(raw.notes),
    updatedAt: cleanOptionalString(raw.updatedAt) ?? now,
    updatedBy: cleanOptionalString(raw.updatedBy)
  };
}

function normalizeThinkingMode(value: unknown): AipRegisteredModel["thinkingMode"] {
  return value === "enabled" || value === "disabled" ? value : undefined;
}

function normalizeProviderConnections(value: unknown, models: AipRegisteredModel[]): AipProviderConnection[] {
  const hasExplicitProviderConnections = Array.isArray(value);
  const kindByConnectionId = providerConnectionKindByModelId(models);
  const connections = Array.isArray(value)
    ? value
      .map((connection, index) => normalizeProviderConnection(connection, index, kindByConnectionId))
      .filter((connection): connection is AipProviderConnection => Boolean(connection))
    : [];
  const byId = new Map<string, AipProviderConnection>();
  for (const connection of connections) {
    if (!byId.has(connection.id)) byId.set(connection.id, connection);
  }
  if (hasExplicitProviderConnections) return Array.from(byId.values());
  for (const model of models) {
    const id = cleanOptionalString(model.providerConnectionId) ?? defaultProviderConnectionId(model.provider, model.kind);
    if (byId.has(id)) continue;
    const apiBase = cleanOptionalString(model.apiBase);
    byId.set(id, {
      id,
      kind: model.kind,
      provider: model.provider,
      displayName: displayNameFromProvider(model.provider),
      status: "enabled",
      ...(apiBase ? { apiBase } : {}),
      authMode: defaultProviderAuthMode(model.kind, model.provider),
      ...(model.credentialRefs?.length ? { credentialRefs: model.credentialRefs } : {}),
      updatedAt: model.updatedAt
    });
  }
  return Array.from(byId.values());
}

function providerConnectionKindByModelId(models: readonly AipRegisteredModel[]): Map<string, AipRegisteredModelKind> {
  const kindByConnectionId = new Map<string, AipRegisteredModelKind>();
  for (const model of models) {
    const id = cleanOptionalString(model.providerConnectionId) ?? defaultProviderConnectionId(model.provider, model.kind);
    if (!kindByConnectionId.has(id)) {
      kindByConnectionId.set(id, model.kind);
    }
  }
  return kindByConnectionId;
}

function normalizeProviderConnection(
  value: unknown,
  index: number,
  kindByConnectionId: ReadonlyMap<string, AipRegisteredModelKind>
): AipProviderConnection | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<AipProviderConnection>;
  const provider = normalizeRegisteredProvider(raw.provider, raw.apiBase);
  const id = normalizeProviderConnectionId(raw.id, provider, index);
  const credentialRefs = normalizeCredentialRefs(raw.credentialRefs);
  const kind = raw.kind === "chat" || raw.kind === "omni" || raw.kind === "embedding" || raw.kind === "speech"
    ? raw.kind
    : kindByConnectionId.get(id) ?? "chat";
  return {
    id,
    kind,
    provider,
    displayName: cleanOptionalString(raw.displayName) ?? displayNameFromProvider(provider),
    status: normalizeModelStatus(raw.status),
    authMode: normalizeProviderAuthMode(raw.authMode, kind, provider),
    ...(cleanOptionalString(raw.apiBase)?.replace(/\/$/, "") ? { apiBase: cleanOptionalString(raw.apiBase)?.replace(/\/$/, "") } : {}),
    ...(credentialRefs.length ? { credentialRefs } : {}),
    notes: cleanOptionalString(raw.notes),
    updatedAt: cleanOptionalString(raw.updatedAt) ?? nowIso(),
    updatedBy: cleanOptionalString(raw.updatedBy)
  };
}

function defaultProviderAuthMode(
  kind: AipRegisteredModelKind,
  provider: AipRegisteredModelProvider
): "api_key" | "api_key_header" | "none" {
  if (provider === "openai_mimo") return "api_key_header";
  return provider === "local" || (kind === "omni" && provider === "openai_compatible")
    ? "none"
    : "api_key";
}

function normalizeProviderAuthMode(
  value: unknown,
  kind: AipRegisteredModelKind,
  provider: AipRegisteredModelProvider
): "api_key" | "api_key_header" | "none" {
  return value === "none" || value === "api_key" || value === "api_key_header"
    ? value
    : defaultProviderAuthMode(kind, provider);
}

function normalizeProviderConnectionId(
  value: unknown,
  provider: AipRegisteredModelProvider,
  index: number
): string {
  const id = cleanOptionalString(value) ?? defaultProviderConnectionId(provider);
  if (!AIP_MODEL_ID_RE.test(id)) {
    throw new AipControlSettingsError(`providerConnections[${index}].id contains unsupported characters`);
  }
  return id;
}

function normalizeModelKind(kind: unknown, index: number): AipRegisteredModelKind {
  if (kind === "chat" || kind === "omni" || kind === "embedding" || kind === "speech") return kind;
  throw new AipControlSettingsError(`registeredModels[${index}].kind must be chat, omni, embedding, or speech`);
}

function normalizeCredentialRef(value: unknown): PlatformSecretRef | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<PlatformSecretRef>;
  const ref = cleanOptionalString(raw.ref);
  if (!ref) return undefined;
  const scope = normalizeCredentialScope(raw.scope);
  const purpose = cleanOptionalString(raw.purpose) ?? "aip_model_api_key";
  return {
    kind: "platform_secret_ref",
    scope,
    purpose,
    ref: safeSecretRefSegment(ref),
    ...(cleanOptionalString(raw.label) ? { label: cleanOptionalString(raw.label) } : {}),
    ...(scope === "user" && cleanOptionalString(raw.ownerUserId) ? { ownerUserId: cleanOptionalString(raw.ownerUserId) } : {}),
    ...(scope === "user" && cleanOptionalString(raw.ownerUsername) ? { ownerUsername: cleanOptionalString(raw.ownerUsername) } : {}),
    ...(cleanOptionalString(raw.updatedAt) ? { updatedAt: cleanOptionalString(raw.updatedAt) } : {}),
    ...(cleanOptionalString(raw.updatedBy) ? { updatedBy: cleanOptionalString(raw.updatedBy) } : {}),
    ...(raw.status === "missing" || raw.status === "configured" ? { status: raw.status } : {})
  };
}

function normalizeCredentialRefs(value: unknown): PlatformSecretRef[] {
  const refs = Array.isArray(value)
    ? value.map(normalizeCredentialRef).filter((ref): ref is PlatformSecretRef => Boolean(ref))
    : [];
  return dedupeCredentialRefs(refs);
}

function modelCredentialRefs(model: AipRegisteredModel | null | undefined): PlatformSecretRef[] {
  return normalizeCredentialRefs(model?.credentialRefs);
}

function providerConnectionCredentialRefs(connection: AipProviderConnection | null | undefined): PlatformSecretRef[] {
  return normalizeCredentialRefs(connection?.credentialRefs);
}

function upsertModelCredentialRef(existing: PlatformSecretRef[], credentialRef: PlatformSecretRef): PlatformSecretRef[] {
  return upsertCredentialRef(existing, credentialRef);
}

function upsertCredentialRef(existing: PlatformSecretRef[], credentialRef: PlatformSecretRef): PlatformSecretRef[] {
  return dedupeCredentialRefs([
    credentialRef,
    ...existing.filter((item) => credentialRefIdentity(item) !== credentialRefIdentity(credentialRef))
  ]);
}

function dedupeCredentialRefs(refs: PlatformSecretRef[]): PlatformSecretRef[] {
  const byIdentity = new Map<string, PlatformSecretRef>();
  for (const ref of refs) {
    const identity = credentialRefIdentity(ref);
    if (!byIdentity.has(identity)) byIdentity.set(identity, ref);
  }
  return Array.from(byIdentity.values());
}

function credentialRefIdentity(ref: PlatformSecretRef): string {
  if (ref.scope === "platform") return `${ref.purpose}:platform`;
  return [
    ref.purpose,
    "user",
    cleanOptionalString(ref.ownerUserId) ?? "",
    cleanOptionalString(ref.ownerUsername)?.toLowerCase() ?? "",
    ref.ref
  ].join(":");
}

function selectAipModelCredentialRef(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null,
  actor?: AipCredentialActor | null
): PlatformSecretRef | undefined {
  const refs = [
    ...modelCredentialRefs(selectedModel),
    ...providerConnectionCredentialRefs(providerConnectionForModel(settings, selectedModel))
  ];
  return selectAipCredentialRef(refs, actor);
}

function selectAipCredentialRef(
  refs: PlatformSecretRef[],
  actor?: AipCredentialActor | null
): PlatformSecretRef | undefined {
  const actorUserId = cleanOptionalString(actor?.userId);
  const actorUsername = cleanOptionalString(actor?.username)?.toLowerCase();
  if (actorUserId || actorUsername) {
    const userRef = refs.find((ref) => {
      if (ref.scope !== "user") return false;
      const ownerUserId = cleanOptionalString(ref.ownerUserId);
      const ownerUsername = cleanOptionalString(ref.ownerUsername)?.toLowerCase();
      return Boolean(
        (actorUserId && ownerUserId === actorUserId)
        || (actorUsername && ownerUsername === actorUsername)
      );
    });
    if (userRef) return userRef;
  }
  return refs.find((ref) => ref.scope === "platform");
}

function providerConnectionForModel(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null | undefined
): AipProviderConnection | undefined {
  if (!selectedModel) return undefined;
  const connectionId = cleanOptionalString(selectedModel.providerConnectionId);
  return settings.providerConnections.find((connection) => connection.id === connectionId)
    ?? settings.providerConnections.find((connection) =>
      connection.provider === selectedModel.provider && connection.kind === selectedModel.kind
    )
    ?? settings.providerConnections.find((connection) => connection.provider === selectedModel.provider);
}

function isAipCredentialVisibleToActor(
  credential: PlatformSecretMetadata,
  actor?: AipCredentialActor | null
): boolean {
  if (credential.scope === "platform") return false;
  if (!actor) return false;
  const ownerUserId = cleanOptionalString(credential.ownerUserId);
  const ownerUsername = cleanOptionalString(credential.ownerUsername)?.toLowerCase();
  const actorUserId = cleanOptionalString(actor.userId);
  const actorUsername = cleanOptionalString(actor.username)?.toLowerCase();
  return Boolean(
    (ownerUserId && actorUserId && ownerUserId === actorUserId)
    || (ownerUsername && actorUsername && ownerUsername === actorUsername)
  );
}

function normalizeCredentialScope(scope: unknown): PlatformSecretScope {
  return scope === "platform" ? "platform" : "user";
}

function ownerFromActor(actor?: AipCredentialActor | null): PlatformSecretOwner {
  const userId = cleanOptionalString(actor?.userId);
  const username = cleanOptionalString(actor?.username) ?? cleanOptionalString(actor?.displayName);
  if (!userId && !username) {
    throw new AipControlSettingsError("user-scoped credentials require an authenticated platform account", 401);
  }
  return {
    ...(userId ? { userId } : {}),
    ...(username ? { username } : {})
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

function normalizeAccessPolicy(policy: unknown): AipAccessPolicy {
  if (!policy || typeof policy !== "object") {
    return { mode: "everyone", groupIds: [] };
  }
  const raw = policy as Partial<AipAccessPolicy>;
  return {
    mode: normalizeAccessMode(raw.mode),
    groupIds: normalizeStringList(raw.groupIds)
  };
}

function normalizeAccessMode(mode: unknown): AipAccessMode {
  return mode === "groups" || mode === "nobody" ? mode : "everyone";
}

function normalizeProvider(provider: unknown): AipRegisteredModelProvider {
  switch (provider) {
    case "openai":
    case "azure_openai":
    case "anthropic":
    case "google":
    case "local":
    case "deepseek":
    case "openai_compatible":
    case "openai_mimo":
      return provider;
    default:
      return "openai_compatible";
  }
}

function normalizeRegisteredProvider(provider: unknown, apiBase: unknown): AipRegisteredModelProvider {
  const normalized = normalizeProvider(provider);
  const base = cleanOptionalString(apiBase);
  return normalized === "openai_compatible" && base && /(^|\.)xiaomimimo\.com(?=[:/]|$)/i.test(base.replace(/^https?:\/\//i, ""))
    ? "openai_mimo"
    : normalized;
}

function providerFromId(value: string): AipRegisteredModelProvider | undefined {
  switch (value) {
    case "openai":
    case "azure_openai":
    case "anthropic":
    case "google":
    case "local":
    case "deepseek":
    case "openai_compatible":
    case "openai_mimo":
      return value;
    default:
      return undefined;
  }
}

function normalizeEmbeddingRequestFormat(
  requestFormat: unknown,
  provider: AipRegisteredModelProvider
): AipEmbeddingRequestFormat {
  return requestFormat === "input_only" || requestFormat === "openai"
    ? requestFormat
    : defaultEmbeddingRequestFormat(provider);
}

function normalizeSpeechResponseFormat(value: unknown): AipSpeechResponseFormat {
  switch (value) {
    case "mp3":
    case "opus":
    case "aac":
    case "flac":
    case "wav":
    case "pcm":
      return value;
    default:
      return DEFAULT_SPEECH_RESPONSE_FORMAT;
  }
}

function normalizeSpeechModelOptions(value: unknown): AipSpeechModelOptions {
  const raw = value && typeof value === "object" ? value as Partial<AipSpeechModelOptions> : {};
  return {
    defaultVoice: requiredString(raw.defaultVoice, "speech.defaultVoice"),
    responseFormat: normalizeSpeechResponseFormat(raw.responseFormat),
    speed: speechSpeed(raw.speed)
  };
}

function speechSpeed(value: unknown): number {
  const speed = finiteNumber(value);
  return speed !== undefined && speed >= 0.25 && speed <= 4 ? speed : 1;
}

function audioContentType(format: AipSpeechResponseFormat): string {
  switch (format) {
    case "mp3": return "audio/mpeg";
    case "opus": return "audio/opus";
    case "aac": return "audio/aac";
    case "flac": return "audio/flac";
    case "pcm": return "audio/pcm";
    case "wav": return "audio/wav";
  }
}

function audioAcceptHeader(format: AipSpeechResponseFormat): string {
  return `${audioContentType(format)}, application/octet-stream;q=0.8`;
}

function requiredString(value: unknown, field: string): string {
  const cleaned = cleanOptionalString(value);
  if (!cleaned) throw new AipControlSettingsError(`${field} is required`);
  return cleaned;
}

function normalizedApiPath(value: unknown): string {
  const path = cleanOptionalString(value) ?? "/";
  return path.startsWith("/") ? path : `/${path}`;
}

function requiredAipControlActor(value: unknown, label: string): string {
  const actor = cleanOptionalString(value);
  if (!actor) throw new AipControlSettingsError(`${label} verified actor is required`, 401);
  return actor;
}
