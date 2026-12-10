import type { PlatformSecretMetadata, PlatformSecretRef, PlatformSecretScope } from "./secrets.js";

export type AipAccessMode = "everyone" | "groups" | "nobody";
export type AipRegisteredModelStatus = "enabled" | "disabled";
export type AipRegisteredModelKind = "chat" | "omni" | "embedding" | "speech";
export type AipEmbeddingRequestFormat = "openai" | "input_only";
export type AipSpeechResponseFormat = "mp3" | "opus" | "aac" | "flac" | "wav" | "pcm";

/** OpenAI-compatible multimodal content carried by a chat/LLM request. */
export type AipChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }
  | { type: "audio_url"; audio_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } };

export interface AipSpeechSynthesisRequest {
  modelId?: string;
  voice?: string;
  responseFormat?: AipSpeechResponseFormat;
  speed?: number;
}

/** Durable media output; binary bytes live in the configured platform blob store. */
export interface AipMediaArtifact {
  kind: "audio";
  blobRef: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  model: string;
  voice: string;
  responseFormat: AipSpeechResponseFormat;
}
export type AipRegisteredModelProvider =
  | "openai_compatible"
  | "openai_mimo"
  | "deepseek"
  | "openai"
  | "azure_openai"
  | "anthropic"
  | "google"
  | "local";

export type AipModelCapability =
  | "chat"
  | "tools"
  | "vision"
  | "audio_input"
  | "audio_output"
  | "video"
  | "speech_synthesis"
  | "reasoning"
  | "embeddings";

export interface AipRegisteredModelPricing {
  currency: "USD";
  inputUsdPerMillionTokens?: number;
  outputUsdPerMillionTokens?: number;
}

export interface AipRegisteredModelRateLimits {
  requestsPerMinute?: number;
  tokensPerMinute?: number;
  concurrentRequests?: number;
  estimatedCostUsdPerHour?: number;
  estimatedCostUsdPerDay?: number;
  estimatedCostUsdPerMonth?: number;
  userEstimatedCostUsdPerDay?: number;
  userEstimatedCostUsdPerMonth?: number;
  teamEstimatedCostUsdPerDay?: number;
  teamEstimatedCostUsdPerMonth?: number;
  organizationEstimatedCostUsdPerDay?: number;
  organizationEstimatedCostUsdPerMonth?: number;
}

export interface AipSpeechModelOptions {
  defaultVoice: string;
  responseFormat: AipSpeechResponseFormat;
  speed: number;
}

export type AipProviderAuthMode = "api_key" | "api_key_header" | "none";

export interface AipAccessPolicy {
  mode: AipAccessMode;
  groupIds: string[];
}

export interface AipProviderConnection {
  id: string;
  kind: AipRegisteredModelKind;
  provider: AipRegisteredModelProvider;
  displayName: string;
  status: AipRegisteredModelStatus;
  apiBase?: string;
  authMode?: AipProviderAuthMode;
  credentialRefs?: PlatformSecretRef[];
  notes?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface AipRegisteredModel {
  id: string;
  kind: AipRegisteredModelKind;
  displayName: string;
  provider: AipRegisteredModelProvider;
  providerConnectionId?: string;
  model: string;
  status: AipRegisteredModelStatus;
  apiBase?: string;
  apiPath?: string;
  requestFormat?: AipEmbeddingRequestFormat;
  speech?: AipSpeechModelOptions;
  credentialRefs?: PlatformSecretRef[];
  capabilities: AipModelCapability[];
  contextWindow?: number;
  maxOutputTokens?: number;
  /** Per HTTP attempt, 1-600 seconds; does not expand Agent deadlines or retries. */
  requestTimeoutMs?: number;
  temperature?: number;
  thinkingMode?: "enabled" | "disabled";
  pricing?: AipRegisteredModelPricing;
  rateLimits?: AipRegisteredModelRateLimits;
  experimental?: boolean;
  notes?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface AipControlSettings {
  version: 1;
  aipEnabled: boolean;
  palantirModelAccess: AipAccessPolicy;
  registeredModelAccess: AipAccessPolicy;
  allowExperimentalModels: boolean;
  geoRestriction: string;
  defaultChatModelId: string;
  defaultEmbeddingModelId: string;
  defaultSpeechModelId: string;
  providerConnections: AipProviderConnection[];
  registeredModels: AipRegisteredModel[];
  updatedAt: string;
  updatedBy?: string;
}

export interface AipControlEffectiveSettings {
  chatModelOptions: string[];
  embeddingModelOptions: string[];
  speechModelOptions: string[];
  defaultChatModel: string | null;
  defaultEmbeddingModel: string | null;
  defaultSpeechModel: string | null;
  providerConnectionCount: number;
  configuredProviderConnectionCount: number;
  registeredModelCount: number;
  enabledModelCount: number;
  enabledChatModelCount: number;
  enabledEmbeddingModelCount: number;
  enabledSpeechModelCount: number;
  registeredModelAccess: AipAccessPolicy;
}

export type AipLlmConsumerId = "aip-control" | "aip-logic" | "agent-studio" | "assistant" | string;

export interface AipLlmConnectionTestRequest {
  modelId?: string;
  consumer?: AipLlmConsumerId;
  prompt?: string;
  dryRun?: boolean;
  settings?: AipControlSettingsUpdateRequest;
}

export interface AipLlmConnectionTestResponse {
  ok: boolean;
  kind: "aip_llm_connection_test";
  generatedAt: string;
  consumer: AipLlmConsumerId;
  dryRun: boolean;
  status: "ready" | "unconfigured" | "failed";
  provider: string;
  modelKind?: AipRegisteredModelKind;
  modelId: string | null;
  model: string;
  apiBase: string;
  durationMs: number;
  contentPreview?: string;
  error?: string;
}

export interface AipModelCredentialUpdateRequest {
  apiKey?: string;
  scope?: PlatformSecretScope;
  label?: string;
  target?: "model" | "provider";
  providerConnection?: AipProviderConnection;
}

export interface AipModelCredentialUpdateResponse {
  ok: true;
  kind: "aip_model_credential";
  generatedAt: string;
  settings: AipControlSettings;
  effective: AipControlEffectiveSettings;
  model?: AipRegisteredModel;
  providerConnection?: AipProviderConnection;
  credentialRef: PlatformSecretRef;
}

export interface AipModelCredentialDeleteResponse {
  ok: true;
  kind: "aip_model_credential_deleted";
  generatedAt: string;
  settings: AipControlSettings;
  effective: AipControlEffectiveSettings;
  credentialRef: PlatformSecretMetadata;
}

export interface AipModelCredentialsResponse {
  ok: true;
  kind: "aip_model_credentials";
  generatedAt: string;
  visibility: "visible" | "all";
  credentials: PlatformSecretMetadata[];
}

export interface AipControlSettingsResponse {
  ok: true;
  kind: "aip_control_settings";
  generatedAt: string;
  settings: AipControlSettings;
  effective: AipControlEffectiveSettings;
}

export type AipControlSettingsUpdateRequest = Partial<
  Pick<
    AipControlSettings,
    | "aipEnabled"
    | "palantirModelAccess"
    | "registeredModelAccess"
    | "allowExperimentalModels"
    | "geoRestriction"
    | "defaultChatModelId"
    | "defaultEmbeddingModelId"
    | "defaultSpeechModelId"
    | "providerConnections"
    | "registeredModels"
  >
> & {
  actor?: string;
};

export type {
  PlatformSecretPurpose,
  PlatformSecretMetadata,
  PlatformSecretRef,
  PlatformSecretScope,
  PlatformSecretStatus
} from "./secrets.js";
