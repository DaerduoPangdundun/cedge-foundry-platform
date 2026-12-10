import { OpenAICompatibleChat } from "#agent";
import type { AipControlSettings, AipLlmConnectionTestRequest, AipLlmConnectionTestResponse } from "#shared/aip-control";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { type AipModelAccessContext } from "../aip_model_access.js";
import { readAipControlSettings } from "../settings/aip_control_settings.js";
import { normalizeAipControlSettings, AIP_CONTROL_SETTINGS_VERSION } from "../settings/aip_control_normalization.js";
import type { AipCredentialActor, AipLlmProviderConfigResolution, AipEmbeddingProviderConfigResolution, AipSpeechProviderConfigResolution } from "../contracts/aip_control_contracts.js";
import { requireAipTenantScope } from "../access/aip_control_tenant.js";
import { nowIso } from "../validation/aip_control_values.js";
import { selectAipRegisteredModel } from "../models/aip_model_selection.js";
import { createAipLlmProviderConfig, createAipEmbeddingProviderConfig, createAipSpeechProviderConfig } from "../providers/aip_provider_config.js";
import { requestAipEmbedding } from "../transport/aip_embedding_request.js";
import { requestAipSpeech } from "../transport/aip_speech_request.js";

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

export async function testAipLlmConnection(
  appRoot: string,
  request: AipLlmConnectionTestRequest = {},
  actor?: AipCredentialActor | null,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  modelAccess?: AipModelAccessContext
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
        probeSettings,
        modelAccess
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
        probeSettings,
        modelAccess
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
      modelAccess,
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
  settingsOverride?: AipControlSettings,
  modelAccess?: AipModelAccessContext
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
      modelAccess,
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
  settingsOverride?: AipControlSettings,
  modelAccess?: AipModelAccessContext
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
      modelAccess,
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
