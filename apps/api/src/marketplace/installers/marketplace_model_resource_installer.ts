import type {
  AipControlSettings,
  AipControlSettingsUpdateRequest,
  AipRegisteredModel
} from "#shared/aip-control";
import type {
  MarketplaceInstallationResourceState,
  MarketplaceInstallationPreflightIssue,
  MarketplaceModelResourceDefinition,
  MarketplaceProduct,
  MarketplaceProductResource
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformAipControlService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import { prepareAipControlSettingsWrite } from "../../aip_control/aip_control.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";

export interface MarketplaceModelResourceRuntimeContext {
  aipControl?: Pick<PlatformAipControlService, "readSettings">;
  modelResources?: PlatformModelResourceRegistryService;
}

export interface MarketplaceModelResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  settings: AipControlSettings;
  resourceStates: ReadonlyMap<string, {
    status: "registered" | "failed" | "pending";
    reason?: string;
  }>;
}

export function marketplaceModelResources(product: MarketplaceProduct): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "model" && resource.strategy === "model_resource_registry"
  );
}

export async function preflightMarketplaceModelResources(
  product: MarketplaceProduct,
  context: MarketplaceModelResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceModelResources(product);
  if (!resources.length) return [];
  if (!context.aipControl || !context.modelResources) {
    return [{
      code: "model_registry_unavailable",
      message: "Marketplace model resources require the tenant-scoped AIP Control and model resource Registry services."
    }];
  }
  let settings: AipControlSettings;
  try {
    settings = await context.aipControl.readSettings(tenant);
    await context.modelResources.registry(tenant);
  } catch (error) {
    return [{
      code: "model_registry_unavailable",
      message: `The tenant-scoped AIP Control or model resource Registry could not be read: ${errorMessage(error)}`
    }];
  }
  return resources.flatMap((resource) => {
    const definition = resource.model;
    if (!definition) return [];
    const existing = settings.registeredModels.find((model) => model.id === definition.id);
    if (existing?.status === "enabled" && !sameModelIdentity(existing, definition)) {
      return [{
        code: "model_resource_conflict" as const,
        message: `Marketplace model '${definition.id}' is already enabled with a different provider or model identity.`
      }];
    }
    return [];
  });
}

export async function prepareMarketplaceModelResourceInstallation(
  appRoot: string,
  product: MarketplaceProduct,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceModelResourceRuntimeContext
): Promise<MarketplaceModelResourceInstallationPlan> {
  const resources = marketplaceModelResources(product);
  if (!resources.length) {
    return {
      operations: [],
      settings: await emptySettings(context, tenant),
      resourceStates: new Map()
    };
  }
  if (!context.aipControl || !context.modelResources) {
    throw new Error(
      "Marketplace model resources require the tenant-scoped AIP Control and model resource Registry services."
    );
  }
  const current = await context.aipControl.readSettings(tenant);
  const models = [...current.registeredModels];
  const resourceStates = new Map<string, {
    status: "registered" | "failed" | "pending";
    reason?: string;
  }>();
  for (const resource of resources) {
    const definition = resource.model;
    if (!definition) {
      throw new Error(`Marketplace model resource '${resource.resourceId}' is missing its definition.`);
    }
    const existingIndex = models.findIndex((model) => model.id === definition.id);
    const existing = existingIndex >= 0 ? models[existingIndex] : undefined;
    if (existing?.status === "enabled" && !sameModelIdentity(existing, definition)) {
      throw new Error(
        `Marketplace model '${definition.id}' is already enabled with a different provider or model identity.`
      );
    }
    const model = modelFromMarketplaceDefinition(definition, existing);
    if (existingIndex >= 0) models[existingIndex] = model;
    else models.push(model);
    resourceStates.set(
      marketplaceResourceKey(resource.kind, resource.resourceId),
      {
        status: "registered",
        reason: model.status === "enabled"
          ? "Model metadata was registered while preserving the existing governed activation and credentials."
          : "Model metadata was registered in disabled state; configure and authorize credentials in AIP Control before enabling it."
      }
    );
  }

  const request: AipControlSettingsUpdateRequest = {
    actor,
    registeredModels: models
  };
  const prepared = await prepareAipControlSettingsWrite(
    appRoot,
    request,
    storage,
    persistence,
    context.modelResources,
    {
      currentSettings: current,
      preserveStoredCredentialRefs: true,
      tenant
    }
  );
  return {
    operations: prepared.operations,
    settings: prepared.settings,
    resourceStates
  };
}

export function marketplaceModelResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope
): string {
  return [
    "marketplace-model-resource-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space"
  ].join("\u0000");
}

function modelFromMarketplaceDefinition(
  definition: MarketplaceModelResourceDefinition,
  existing?: AipRegisteredModel
): AipRegisteredModel {
  return {
    id: definition.id,
    kind: definition.kind,
    displayName: definition.displayName,
    provider: definition.provider,
    ...(definition.providerConnectionId
      ? { providerConnectionId: definition.providerConnectionId }
      : existing?.providerConnectionId
        ? { providerConnectionId: existing.providerConnectionId }
        : {}),
    model: definition.model,
    ...(definition.apiBase ? { apiBase: definition.apiBase } : {}),
    ...(definition.apiPath ? { apiPath: definition.apiPath } : {}),
    ...(definition.requestFormat ? { requestFormat: definition.requestFormat } : {}),
    ...(definition.speech ? { speech: structuredClone(definition.speech) } : {}),
    capabilities: [...definition.capabilities],
    status: existing?.status ?? "disabled",
    ...(definition.contextWindow !== undefined ? { contextWindow: definition.contextWindow } : {}),
    ...(definition.maxOutputTokens !== undefined ? { maxOutputTokens: definition.maxOutputTokens } : {}),
    ...(definition.temperature !== undefined ? { temperature: definition.temperature } : {}),
    ...(definition.thinkingMode ? { thinkingMode: definition.thinkingMode } : {}),
    ...(definition.pricing ? { pricing: structuredClone(definition.pricing) } : {}),
    ...(definition.rateLimits ? { rateLimits: structuredClone(definition.rateLimits) } : {}),
    ...(definition.experimental ? { experimental: true } : {}),
    ...(definition.notes ? { notes: definition.notes } : {}),
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
    ...(existing?.updatedBy ? { updatedBy: existing.updatedBy } : {})
  };
}

function sameModelIdentity(
  existing: AipRegisteredModel,
  definition: MarketplaceModelResourceDefinition
): boolean {
  return existing.provider === definition.provider
    && existing.model === definition.model
    && (!definition.providerConnectionId
      || existing.providerConnectionId === definition.providerConnectionId);
}

async function emptySettings(
  context: MarketplaceModelResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<AipControlSettings> {
  if (context.aipControl) return context.aipControl.readSettings(tenant);
  return {
    version: 1,
    aipEnabled: true,
    palantirModelAccess: { mode: "everyone", groupIds: [] },
    registeredModelAccess: { mode: "everyone", groupIds: [] },
    allowExperimentalModels: false,
    geoRestriction: "",
    defaultChatModelId: "",
    defaultEmbeddingModelId: "",
    defaultSpeechModelId: "",
    providerConnections: [],
    registeredModels: [],
    updatedAt: new Date().toISOString()
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
