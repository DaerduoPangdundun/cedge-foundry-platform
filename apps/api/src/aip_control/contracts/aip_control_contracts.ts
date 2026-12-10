import type { ProviderConfig } from "#agent";
import type { AipControlSettings, AipEmbeddingRequestFormat, AipProviderConnection, AipRegisteredModel, AipRegisteredModelProvider, AipSpeechResponseFormat, PlatformSecretRef } from "#shared/aip-control";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { type PlatformSecretOwner } from "../../platform/secrets/platform_secret_store.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { type AipModelAccessContext } from "../aip_model_access.js";

export interface AipLlmProviderConfigResolution {
  config: ProviderConfig;
  settings: AipControlSettings | null;
  selectedModel: AipRegisteredModel | null;
  requestedModelId: string | undefined;
}

export interface AipEmbeddingProviderConfig {
  authorizeRequest?: () => Promise<void>;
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
  authorizeRequest?: () => Promise<void>;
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
  modelAccess?: AipModelAccessContext;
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
