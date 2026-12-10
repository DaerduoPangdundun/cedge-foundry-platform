import type {
  AipControlSettings,
  AipRegisteredModel
} from "#shared/aip-control";
import type {
  PlatformModelAsset,
  PlatformModelBinding,
  PlatformModelBindingCapability,
  PlatformModelEndpoint,
  PlatformModelEndpointAuthMode,
  PlatformModelEndpointProtocol,
  PlatformModelResourceRegistryResponse,
  PlatformModelResourceScope,
  PlatformModelResourceSource,
  PlatformVectorIndex
} from "#shared/model-resources";
import type { PlatformObjectRecord } from "#shared/objects";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { platformTenantScope, type PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type {
  PlatformModelResourceRegistryPersistence,
  StoredModelResourceRegistry
} from "./platform_model_resource_registry_persistence.js";

const MODEL_RESOURCES_AREA = "model-resources";
const MODEL_RESOURCES_VERSION = 1;

export interface PlatformModelResourceRegistryServiceOptions {
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  tenant?: PlatformTenantScope;
  seedSettings: (tenant?: PlatformTenantScope) => AipControlSettings | Promise<AipControlSettings>;
}

export interface PlatformModelResourceRegistryService {
  registry(tenant?: PlatformTenantScope): Promise<PlatformModelResourceRegistryResponse>;
  prepareReplaceFromAipControlSettings(
    settings: AipControlSettings,
    actor?: string,
    tenant?: PlatformTenantScope
  ): PreparedModelResourceRegistryWrite;
  replaceFromAipControlSettings(
    settings: AipControlSettings,
    actor?: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformModelResourceRegistryResponse>;
  objectRecords(tenant?: PlatformTenantScope): Promise<PlatformObjectRecord[]>;
}

export interface PreparedModelResourceRegistryWrite {
  operations: PlatformPersistenceWriteOperation[];
  registry: PlatformModelResourceRegistryResponse;
}

export class PlatformModelResourceRegistryError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function createPlatformModelResourceRegistryService(
  options: PlatformModelResourceRegistryServiceOptions
): PlatformModelResourceRegistryService {
  return {
    registry: (tenant) => readModelResourceRegistry(options, tenant),
    prepareReplaceFromAipControlSettings: (settings, actor, tenant) =>
      prepareModelResourceRegistryWrite(options, settings, actor, tenant),
    replaceFromAipControlSettings: (settings, actor, tenant) =>
      writeModelResourceRegistryFromAipSettings(options, settings, actor, tenant),
    objectRecords: async (tenant) => (await readModelResourceRegistry(options, tenant)).objectProjection.records
  };
}

export async function readModelResourceRegistry(
  options: PlatformModelResourceRegistryServiceOptions,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformModelResourceRegistryResponse> {
  const persistence = requireModelResourcePersistence(options.persistence);
  const registryPersistence = requireModelResourceRegistryPersistence(persistence);
  const tenant = modelResourceTenant(options, tenantScope);
  try {
    const stored = await registryPersistence.getRegistry(
      modelResourceNamespace(options.storage),
      tenant
    );
    const registry = stored ?? modelRegistryFromAipControlSettings(await options.seedSettings(tenant));
    return modelResourceRegistryResponse(registry);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Read model resource registry");
    throw error;
  }
}

export async function writeModelResourceRegistryFromAipSettings(
  options: PlatformModelResourceRegistryServiceOptions,
  settings: AipControlSettings,
  actor?: string,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformModelResourceRegistryResponse> {
  const persistence = requireModelResourcePersistence(options.persistence);
  const prepared = prepareModelResourceRegistryWrite(options, settings, actor, tenantScope);
  try {
    await persistence.writeBatch(prepared.operations);
    return prepared.registry;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Persist model resource registry");
    throw error;
  }
}

export function prepareModelResourceRegistryWrite(
  options: PlatformModelResourceRegistryServiceOptions,
  settings: AipControlSettings,
  actor?: string,
  tenantScope: PlatformTenantScope = {}
): PreparedModelResourceRegistryWrite {
  const persistence = requireModelResourcePersistence(options.persistence);
  requireModelResourceRegistryPersistence(persistence);
  const registry = modelRegistryFromAipControlSettings(settings, actor);
  const tenant = modelResourceTenant(options, tenantScope);
  return {
    registry: modelResourceRegistryResponse(registry),
    operations: [
      {
        kind: "model-resource-registry.upsert",
        namespace: modelResourceNamespace(options.storage),
        ...tenant,
        registry
      },
      {
        kind: "event.append",
        event: {
          namespace: modelResourceNamespace(options.storage),
          ...tenant,
          area: MODEL_RESOURCES_AREA,
          eventType: "model_resources.registry.replaced",
          recordId: "registry",
          payload: {
            actor,
            assets: registry.assets.length,
            endpoints: registry.endpoints.length,
            bindings: registry.bindings.length,
            vectorIndexes: registry.vectorIndexes.length,
            updatedAt: registry.generatedAt
          }
        }
      }
    ]
  };
}

function modelResourceTenant(
  options: PlatformModelResourceRegistryServiceOptions,
  tenant: PlatformTenantScope = {}
) {
  return platformTenantScope({ ...options.tenant, ...tenant });
}

export function modelRegistryFromAipControlSettings(
  settings: AipControlSettings,
  actor?: string
): StoredModelResourceRegistry {
  const generatedAt = nowIso();
  const assets = settings.registeredModels.map((model) => modelAssetFromAipModel(model));
  const endpoints = settings.registeredModels.map((model) => modelEndpointFromAipModel(model));
  const bindings = defaultModelBindingsFromAipSettings(settings, generatedAt);
  return {
    version: MODEL_RESOURCES_VERSION,
    generatedAt,
    assets: assets.map((asset) => ({
      ...asset,
      updatedAt: asset.updatedAt || generatedAt,
      ...(actor ? { updatedBy: actor } : {})
    })),
    endpoints: endpoints.map((endpoint) => ({
      ...endpoint,
      updatedAt: endpoint.updatedAt || generatedAt
    })),
    bindings,
    vectorIndexes: defaultVectorIndexesFromAipSettings(settings, generatedAt)
  };
}

export function aipRegisteredModelsFromModelRegistry(
  registry: Pick<StoredModelResourceRegistry, "assets" | "endpoints">
): AipRegisteredModel[] {
  return registry.assets.map((asset): AipRegisteredModel => {
    const endpoint = registry.endpoints.find((item) => item.assetId === asset.assetId);
    return {
      id: asset.assetId,
      kind: asset.kind,
      displayName: asset.displayName,
      provider: asset.provider,
      ...(asset.providerConnectionId ? { providerConnectionId: asset.providerConnectionId } : {}),
      model: asset.providerModel,
      status: asset.status,
      ...(endpoint?.apiBase ? { apiBase: endpoint.apiBase } : {}),
      ...(endpoint?.apiPath ? { apiPath: endpoint.apiPath } : {}),
      ...(endpoint?.requestFormat ? { requestFormat: endpoint.requestFormat } : {}),
      ...(endpoint?.speech ? { speech: endpoint.speech } : {}),
      ...(endpoint?.credentialRefs?.length ? { credentialRefs: endpoint.credentialRefs } : {}),
      capabilities: asset.capabilities,
      ...(asset.contextWindow !== undefined ? { contextWindow: asset.contextWindow } : {}),
      ...(asset.maxOutputTokens !== undefined ? { maxOutputTokens: asset.maxOutputTokens } : {}),
      ...(asset.requestTimeoutMs !== undefined ? { requestTimeoutMs: asset.requestTimeoutMs } : {}),
      ...(asset.temperature !== undefined ? { temperature: asset.temperature } : {}),
      ...(asset.thinkingMode !== undefined ? { thinkingMode: asset.thinkingMode } : {}),
      ...(asset.pricing ? { pricing: asset.pricing } : {}),
      ...(asset.rateLimits ? { rateLimits: asset.rateLimits } : {}),
      ...(asset.experimental ? { experimental: true } : {}),
      ...(asset.notes ? { notes: asset.notes } : {}),
      updatedAt: asset.updatedAt,
      ...(asset.updatedBy ? { updatedBy: asset.updatedBy } : {})
    };
  });
}

export function defaultModelIdsFromModelRegistry(
  registry: Pick<StoredModelResourceRegistry, "assets" | "bindings">
): { defaultChatModelId: string; defaultEmbeddingModelId: string; defaultSpeechModelId: string } {
  const chatBinding = registry.bindings.find((binding) => binding.capability === "aip_logic_chat" && binding.default);
  const embeddingBinding = registry.bindings.find((binding) => binding.capability === "semantic_embedding" && binding.default);
  const speechBinding = registry.bindings.find((binding) => binding.capability === "speech_synthesis" && binding.default);
  const defaultChatModelId = chatBinding?.assetId
    ?? registry.assets.find((asset) => (asset.kind === "chat" || asset.kind === "omni") && asset.status === "enabled")?.assetId
    ?? registry.assets.find((asset) => asset.kind === "chat" || asset.kind === "omni")?.assetId
    ?? "";
  const defaultEmbeddingModelId = embeddingBinding?.assetId
    ?? registry.assets.find((asset) => asset.kind === "embedding" && asset.status === "enabled")?.assetId
    ?? registry.assets.find((asset) => asset.kind === "embedding")?.assetId
    ?? "";
  const defaultSpeechModelId = speechBinding?.assetId
    ?? registry.assets.find((asset) => asset.kind === "speech" && asset.status === "enabled")?.assetId
    ?? registry.assets.find((asset) => asset.kind === "speech")?.assetId
    ?? "";
  return { defaultChatModelId, defaultEmbeddingModelId, defaultSpeechModelId };
}

function modelResourceRegistryResponse(
  registry: StoredModelResourceRegistry
): PlatformModelResourceRegistryResponse {
  const generatedAt = registry.generatedAt || nowIso();
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt,
    assets: [...registry.assets].sort((left, right) => left.assetId.localeCompare(right.assetId)),
    endpoints: [...registry.endpoints].sort((left, right) => left.endpointId.localeCompare(right.endpointId)),
    bindings: [...registry.bindings].sort((left, right) => left.bindingId.localeCompare(right.bindingId)),
    vectorIndexes: [...registry.vectorIndexes].sort((left, right) => left.indexId.localeCompare(right.indexId)),
    objectProjection: {
      generatedAt,
      records: modelResourceObjectRecords(registry, generatedAt)
    }
  };
}

function modelAssetFromAipModel(model: AipRegisteredModel): PlatformModelAsset {
  return {
    assetId: model.id,
    displayName: model.displayName,
    kind: model.kind,
    provider: model.provider,
    ...(model.providerConnectionId ? { providerConnectionId: model.providerConnectionId } : {}),
    providerModel: model.model,
    capabilities: model.capabilities,
    status: model.status,
    scope: platformScope(),
    source: aipControlSource(model.id),
    ...(model.contextWindow !== undefined ? { contextWindow: model.contextWindow } : {}),
    ...(model.maxOutputTokens !== undefined ? { maxOutputTokens: model.maxOutputTokens } : {}),
    ...(model.requestTimeoutMs !== undefined ? { requestTimeoutMs: model.requestTimeoutMs } : {}),
    ...(model.temperature !== undefined ? { temperature: model.temperature } : {}),
    ...(model.thinkingMode !== undefined ? { thinkingMode: model.thinkingMode } : {}),
    ...(model.pricing ? { pricing: model.pricing } : {}),
    ...(model.rateLimits ? { rateLimits: model.rateLimits } : {}),
    ...(model.experimental ? { experimental: true } : {}),
    ...(model.notes ? { notes: model.notes } : {}),
    updatedAt: model.updatedAt,
    ...(model.updatedBy ? { updatedBy: model.updatedBy } : {})
  };
}

function modelEndpointFromAipModel(model: AipRegisteredModel): PlatformModelEndpoint {
  return {
    endpointId: endpointIdForModel(model.id),
    assetId: model.id,
    displayName: `${model.displayName} endpoint`,
    protocol: endpointProtocol(model),
    provider: model.provider,
    ...(model.apiBase ? { apiBase: model.apiBase } : {}),
    ...(model.apiPath ? { apiPath: model.apiPath } : {}),
    ...(model.requestFormat ? { requestFormat: model.requestFormat } : {}),
    ...(model.speech ? { speech: model.speech } : {}),
    authMode: endpointAuthMode(model),
    ...(model.credentialRefs?.length ? { credentialRefs: model.credentialRefs } : {}),
    status: model.status,
    source: aipControlSource(model.id),
    updatedAt: model.updatedAt
  };
}

function defaultModelBindingsFromAipSettings(
  settings: AipControlSettings,
  updatedAt: string
): PlatformModelBinding[] {
  return [
    ...bindingForDefault(settings.defaultChatModelId, "aip_logic_chat", updatedAt),
    ...bindingForDefault(settings.defaultEmbeddingModelId, "semantic_embedding", updatedAt),
    ...bindingForDefault(settings.defaultSpeechModelId, "speech_synthesis", updatedAt)
  ];
}

function bindingForDefault(
  assetId: string,
  capability: PlatformModelBindingCapability,
  updatedAt: string
): PlatformModelBinding[] {
  if (!assetId) return [];
  return [{
    bindingId: `${capability}:platform-default`,
    capability,
    scope: platformScope(),
    assetId,
    endpointId: endpointIdForModel(assetId),
    default: true,
    source: aipControlSource(assetId),
    updatedAt
  }];
}

function defaultVectorIndexesFromAipSettings(
  settings: AipControlSettings,
  updatedAt: string
): PlatformVectorIndex[] {
  const embeddingModel = settings.registeredModels.find((model) => model.id === settings.defaultEmbeddingModelId && model.kind === "embedding")
    ?? settings.registeredModels.find((model) => model.kind === "embedding");
  if (!embeddingModel) return [];
  return [{
    indexId: `vector-index:${embeddingModel.id}:default`,
    displayName: `${embeddingModel.displayName} default vector index`,
    embeddingAssetId: embeddingModel.id,
    embeddingEndpointId: endpointIdForModel(embeddingModel.id),
    vectorStore: "milvus",
    collectionName: defaultMilvusCollectionName(embeddingModel.id),
    dimension: embeddingModel.contextWindow,
    distanceMetric: "COSINE",
    scope: platformScope(),
    source: aipControlSource(embeddingModel.id),
    updatedAt
  }];
}

function defaultMilvusCollectionName(modelId: string): string {
  const suffix = modelId.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^([^a-z_])/, "_$1");
  return `platform_embeddings_${suffix}`.slice(0, 255);
}

function modelResourceObjectRecords(
  registry: StoredModelResourceRegistry,
  generatedAt: string
): PlatformObjectRecord[] {
  const assets = registry.assets.map((asset): PlatformObjectRecord => ({
    objectTypeId: "platform.AIModel",
    objectId: asset.assetId,
    displayName: asset.displayName,
    properties: {
      assetId: asset.assetId,
      displayName: asset.displayName,
      kind: asset.kind,
      provider: asset.provider,
      providerConnectionId: asset.providerConnectionId,
      providerModel: asset.providerModel,
      status: asset.status,
      capabilities: asset.capabilities,
      contextWindow: asset.contextWindow,
      maxOutputTokens: asset.maxOutputTokens,
      requestTimeoutMs: asset.requestTimeoutMs,
      thinkingMode: asset.thinkingMode,
      temperature: asset.temperature,
      pricing: asset.pricing,
      rateLimits: asset.rateLimits,
      scopeType: asset.scope.type,
      scopeId: asset.scope.id,
      experimental: asset.experimental === true,
      notes: asset.notes
    },
    links: {
      "ai-model-has-endpoint": registry.endpoints.filter((endpoint) => endpoint.assetId === asset.assetId).map((endpoint) => endpoint.endpointId),
      "ai-model-has-binding": registry.bindings.filter((binding) => binding.assetId === asset.assetId).map((binding) => binding.bindingId),
      "ai-model-powers-vector-index": registry.vectorIndexes.filter((index) => index.embeddingAssetId === asset.assetId).map((index) => index.indexId)
    },
    source: { sourceSystem: "model-resources", dataSourceId: "platform-model-registry", recordId: asset.assetId, providerId: "platform-model-registry" },
    updatedAt: asset.updatedAt || generatedAt
  }));
  const endpoints = registry.endpoints.map((endpoint): PlatformObjectRecord => ({
    objectTypeId: "platform.ModelEndpoint",
    objectId: endpoint.endpointId,
    displayName: endpoint.displayName,
    properties: {
      endpointId: endpoint.endpointId,
      assetId: endpoint.assetId,
      displayName: endpoint.displayName,
      protocol: endpoint.protocol,
      provider: endpoint.provider,
      apiBase: endpoint.apiBase,
      apiPath: endpoint.apiPath,
      requestFormat: endpoint.requestFormat,
      speech: endpoint.speech,
      authMode: endpoint.authMode,
      status: endpoint.status
    },
    links: { "model-endpoint-serves-model": [endpoint.assetId] },
    source: { sourceSystem: "model-resources", dataSourceId: "platform-model-registry", recordId: endpoint.endpointId, providerId: "platform-model-registry" },
    updatedAt: endpoint.updatedAt || generatedAt
  }));
  const bindings = registry.bindings.map((binding): PlatformObjectRecord => ({
    objectTypeId: "platform.ModelBinding",
    objectId: binding.bindingId,
    displayName: binding.bindingId,
    properties: {
      bindingId: binding.bindingId,
      capability: binding.capability,
      scopeType: binding.scope.type,
      scopeId: binding.scope.id,
      default: binding.default
    },
    links: {
      "model-binding-selects-model": [binding.assetId],
      "model-binding-uses-endpoint": [binding.endpointId]
    },
    source: { sourceSystem: "model-resources", dataSourceId: "platform-model-registry", recordId: binding.bindingId, providerId: "platform-model-registry" },
    updatedAt: binding.updatedAt || generatedAt
  }));
  const indexes = registry.vectorIndexes.map((index): PlatformObjectRecord => ({
    objectTypeId: "platform.VectorIndex",
    objectId: index.indexId,
    displayName: index.displayName,
    properties: {
      indexId: index.indexId,
      displayName: index.displayName,
      vectorStore: index.vectorStore,
      collectionName: index.collectionName,
      dimension: index.dimension,
      distanceMetric: index.distanceMetric,
      scopeType: index.scope.type,
      scopeId: index.scope.id
    },
    links: {
      "vector-index-uses-embedding-model": [index.embeddingAssetId],
      "vector-index-uses-embedding-endpoint": [index.embeddingEndpointId]
    },
    source: { sourceSystem: "model-resources", dataSourceId: "platform-model-registry", recordId: index.indexId, providerId: "platform-model-registry" },
    updatedAt: index.updatedAt || generatedAt
  }));
  return [...assets, ...endpoints, ...bindings, ...indexes];
}

function endpointProtocol(model: AipRegisteredModel): PlatformModelEndpointProtocol {
  if (model.kind === "chat" || model.kind === "omni") return "openai_chat";
  if (model.kind === "embedding" && model.requestFormat === "input_only") return "input_only_embeddings";
  if (model.kind === "embedding") return "openai_embeddings";
  if (model.kind === "speech") return "openai_speech";
  return "custom_http";
}

function endpointAuthMode(model: AipRegisteredModel): PlatformModelEndpointAuthMode {
  if (model.credentialRefs?.length) return "bearer_secret_ref";
  return "none";
}

function endpointIdForModel(modelId: string): string {
  return `${modelId}:primary`;
}

function aipControlSource(modelId: string): PlatformModelResourceSource {
  return { kind: "aip_control", id: modelId };
}

function platformScope(): PlatformModelResourceScope {
  return { type: "platform" };
}

function requireModelResourcePersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new PlatformModelResourceRegistryError("PostgreSQL persistence is required for model resources", 503);
  }
  return persistence;
}

function requireModelResourceRegistryPersistence(
  persistence: PlatformPersistenceService
): PlatformModelResourceRegistryPersistence {
  if (!persistence.modelResourceRegistry) {
    throw new PlatformModelResourceRegistryError("PostgreSQL dedicated model resource persistence is required", 503);
  }
  return persistence.modelResourceRegistry;
}

function modelResourceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function nowIso(): string {
  return new Date().toISOString();
}
