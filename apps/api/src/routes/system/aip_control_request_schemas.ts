import { z } from "zod";
import type {
  AipControlSettingsUpdateRequest,
  AipLlmConnectionTestRequest,
  AipModelCredentialUpdateRequest,
  AipProviderConnection,
  AipRegisteredModel,
  PlatformSecretRef
} from "#shared/aip-control";
import {
  requestFiniteNumberSchema,
  requestHttpUrlSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestLongTextSchema,
  requestNonNegativeIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestTextSchema
} from "../../http/request_schema.js";

const aipAccessPolicySchema = requestStrictObject({
  mode: z.enum(["everyone", "groups", "nobody"]),
  groupIds: z.array(requestIdSchema).max(10_000)
});

const platformSecretRefSchema: z.ZodType<PlatformSecretRef> = requestStrictObject({
  kind: z.literal("platform_secret_ref"),
  scope: z.enum(["platform", "user"]),
  purpose: requestIdSchema,
  ref: requestIdSchema,
  label: requestTextSchema.optional(),
  ownerUserId: requestIdSchema.optional(),
  ownerUsername: requestIdSchema.optional(),
  updatedAt: requestIsoTimestampSchema.optional(),
  updatedBy: requestIdSchema.optional(),
  status: z.enum(["configured", "missing"]).optional()
});

const aipProviderConnectionSchema: z.ZodType<AipProviderConnection> = requestStrictObject({
  id: requestIdSchema,
  kind: z.enum(["chat", "omni", "embedding", "speech"]),
  provider: z.enum(["openai_compatible", "openai_mimo", "deepseek", "openai", "azure_openai", "anthropic", "google", "local"]),
  displayName: requestRequiredTextSchema,
  status: z.enum(["enabled", "disabled"]),
  apiBase: requestHttpUrlSchema.optional(),
  authMode: z.enum(["api_key", "api_key_header", "none"]).optional(),
  credentialRefs: z.array(platformSecretRefSchema).max(100).optional(),
  notes: requestLongTextSchema.optional(),
  updatedAt: requestIsoTimestampSchema,
  updatedBy: requestIdSchema.optional()
});

const aipRegisteredModelSchema: z.ZodType<AipRegisteredModel> = requestStrictObject({
  id: requestIdSchema,
  kind: z.enum(["chat", "omni", "embedding", "speech"]),
  displayName: requestRequiredTextSchema,
  provider: z.enum(["openai_compatible", "openai_mimo", "deepseek", "openai", "azure_openai", "anthropic", "google", "local"]),
  providerConnectionId: requestIdSchema.optional(),
  model: requestRequiredTextSchema,
  status: z.enum(["enabled", "disabled"]),
  apiBase: requestHttpUrlSchema.optional(),
  apiPath: z.string().trim().min(1).max(2_048).optional(),
  requestFormat: z.enum(["openai", "input_only"]).optional(),
  speech: requestStrictObject({
    defaultVoice: requestRequiredTextSchema,
    responseFormat: z.enum(["mp3", "opus", "aac", "flac", "wav", "pcm"]),
    speed: requestFiniteNumberSchema.min(0.25).max(4)
  }).optional(),
  credentialRefs: z.array(platformSecretRefSchema).max(100).optional(),
  capabilities: z.array(z.enum(["chat", "tools", "vision", "audio_input", "audio_output", "video", "speech_synthesis", "reasoning", "embeddings"])).max(32),
  contextWindow: requestNonNegativeIntegerSchema.optional(),
  maxOutputTokens: requestNonNegativeIntegerSchema.optional(),
  requestTimeoutMs: z.number().int().min(1_000).max(600_000).optional(),
  temperature: requestFiniteNumberSchema.min(0).max(2).optional(),
  thinkingMode: z.enum(["enabled", "disabled"]).optional(),
  pricing: requestStrictObject({
    currency: z.literal("USD"),
    inputUsdPerMillionTokens: requestFiniteNumberSchema.nonnegative().optional(),
    outputUsdPerMillionTokens: requestFiniteNumberSchema.nonnegative().optional()
  }).optional(),
  rateLimits: requestStrictObject({
    requestsPerMinute: requestNonNegativeIntegerSchema.optional(),
    tokensPerMinute: requestNonNegativeIntegerSchema.optional(),
    concurrentRequests: requestNonNegativeIntegerSchema.optional(),
    estimatedCostUsdPerHour: requestFiniteNumberSchema.nonnegative().optional(),
    estimatedCostUsdPerDay: requestFiniteNumberSchema.nonnegative().optional(),
    estimatedCostUsdPerMonth: requestFiniteNumberSchema.nonnegative().optional(),
    userEstimatedCostUsdPerDay: requestFiniteNumberSchema.nonnegative().optional(),
    userEstimatedCostUsdPerMonth: requestFiniteNumberSchema.nonnegative().optional(),
    teamEstimatedCostUsdPerDay: requestFiniteNumberSchema.nonnegative().optional(),
    teamEstimatedCostUsdPerMonth: requestFiniteNumberSchema.nonnegative().optional(),
    organizationEstimatedCostUsdPerDay: requestFiniteNumberSchema.nonnegative().optional(),
    organizationEstimatedCostUsdPerMonth: requestFiniteNumberSchema.nonnegative().optional()
  }).optional(),
  experimental: z.boolean().optional(),
  notes: requestLongTextSchema.optional(),
  updatedAt: requestIsoTimestampSchema,
  updatedBy: requestIdSchema.optional()
});

export const aipControlSettingsUpdateRequestSchema: z.ZodType<AipControlSettingsUpdateRequest> = requestStrictObject({
  aipEnabled: z.boolean().optional(),
  palantirModelAccess: aipAccessPolicySchema.optional(),
  registeredModelAccess: aipAccessPolicySchema.optional(),
  allowExperimentalModels: z.boolean().optional(),
  geoRestriction: requestTextSchema.optional(),
  defaultChatModelId: z.string().trim().max(320).optional(),
  defaultEmbeddingModelId: z.string().trim().max(320).optional(),
  defaultSpeechModelId: z.string().trim().max(320).optional(),
  providerConnections: z.array(aipProviderConnectionSchema).max(1_000).optional(),
  registeredModels: z.array(aipRegisteredModelSchema).max(10_000).optional(),
  actor: requestIdSchema.optional()
});

export const aipLlmConnectionTestRequestSchema: z.ZodType<AipLlmConnectionTestRequest> = requestStrictObject({
  modelId: requestIdSchema.optional(),
  consumer: requestIdSchema.optional(),
  prompt: requestLongTextSchema.optional(),
  dryRun: z.boolean().optional(),
  settings: aipControlSettingsUpdateRequestSchema.optional()
});

export const aipModelCredentialUpdateRequestSchema: z.ZodType<AipModelCredentialUpdateRequest> = requestStrictObject({
  apiKey: z.string().min(1).max(32_768).optional(),
  scope: z.enum(["platform", "user"]).optional(),
  label: requestTextSchema.optional(),
  target: z.enum(["model", "provider"]).optional(),
  providerConnection: aipProviderConnectionSchema.optional()
});
