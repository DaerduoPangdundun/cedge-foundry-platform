import type {
  AipEmbeddingRequestFormat,
  AipModelCapability,
  AipRegisteredModelKind,
  AipRegisteredModelPricing,
  AipRegisteredModelProvider,
  AipRegisteredModelRateLimits,
  AipRegisteredModelStatus,
  AipSpeechModelOptions,
  PlatformSecretRef
} from "./aip_control.js";
import type { PlatformObjectRecord } from "./objects.js";

export type PlatformModelResourceScopeType = "platform" | "organization" | "project" | "user";

export interface PlatformModelResourceScope {
  type: PlatformModelResourceScopeType;
  id?: string;
}

export type PlatformModelResourceSourceKind = "aip_control";

export interface PlatformModelResourceSource {
  kind: PlatformModelResourceSourceKind;
  id: string;
}

export interface PlatformModelAsset {
  assetId: string;
  displayName: string;
  kind: AipRegisteredModelKind;
  provider: AipRegisteredModelProvider;
  providerConnectionId?: string;
  providerModel: string;
  capabilities: AipModelCapability[];
  status: AipRegisteredModelStatus;
  scope: PlatformModelResourceScope;
  source: PlatformModelResourceSource;
  contextWindow?: number;
  maxOutputTokens?: number;
  requestTimeoutMs?: number;
  thinkingMode?: "enabled" | "disabled";
  temperature?: number;
  pricing?: AipRegisteredModelPricing;
  rateLimits?: AipRegisteredModelRateLimits;
  experimental?: boolean;
  notes?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type PlatformModelEndpointProtocol =
  | "openai_chat"
  | "openai_embeddings"
  | "openai_speech"
  | "input_only_embeddings"
  | "custom_http";

export type PlatformModelEndpointAuthMode = "none" | "bearer_secret_ref";

export interface PlatformModelEndpoint {
  endpointId: string;
  assetId: string;
  displayName: string;
  protocol: PlatformModelEndpointProtocol;
  provider: AipRegisteredModelProvider;
  apiBase?: string;
  apiPath?: string;
  requestFormat?: AipEmbeddingRequestFormat;
  speech?: AipSpeechModelOptions;
  authMode: PlatformModelEndpointAuthMode;
  credentialRefs?: PlatformSecretRef[];
  status: AipRegisteredModelStatus;
  source: PlatformModelResourceSource;
  updatedAt: string;
}

export type PlatformModelBindingCapability =
  | "aip_logic_chat"
  | "semantic_embedding"
  | "speech_synthesis";

export interface PlatformModelBinding {
  bindingId: string;
  capability: PlatformModelBindingCapability;
  scope: PlatformModelResourceScope;
  assetId: string;
  endpointId: string;
  default: boolean;
  source: PlatformModelResourceSource;
  updatedAt: string;
}

export interface PlatformVectorIndex {
  indexId: string;
  displayName: string;
  embeddingAssetId: string;
  embeddingEndpointId: string;
  vectorStore: "milvus";
  collectionName: string;
  dimension?: number;
  distanceMetric?: string;
  scope: PlatformModelResourceScope;
  source: PlatformModelResourceSource;
  updatedAt: string;
}

export interface PlatformModelResourceObjectProjection {
  generatedAt: string;
  records: PlatformObjectRecord[];
}

export interface PlatformModelResourceRegistryResponse {
  ok: true;
  kind: "model_resource_registry";
  generatedAt: string;
  assets: PlatformModelAsset[];
  endpoints: PlatformModelEndpoint[];
  bindings: PlatformModelBinding[];
  vectorIndexes: PlatformVectorIndex[];
  objectProjection: PlatformModelResourceObjectProjection;
}
