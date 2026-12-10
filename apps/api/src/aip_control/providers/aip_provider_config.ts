import { isLocalModelEndpoint, loadAgentConfig } from "#agent";
import type { ProviderConfig } from "#agent";
import type { PlatformSecretRef } from "#shared/aip-control";
import { createPlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import { cleanOptionalString, numberFromEnv } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import { createAipModelAccessAuthority } from "../aip_model_access.js";
import type { AipLlmProviderConfigOptions, AipLlmProviderConfigResolution, AipLlmConfiguredOptions, AipEmbeddingProviderConfigResolution, AipEmbeddingProviderConfig, AipSpeechProviderConfigResolution } from "../contracts/aip_control_contracts.js";
import { requireAipTenantScope } from "../access/aip_control_tenant.js";
import { readAipControlSettings } from "../settings/aip_control_settings.js";
import { selectAipRegisteredModel } from "../models/aip_model_selection.js";
import { providerConnectionForModel, modelCredentialRefs, providerConnectionCredentialRefs, selectAipCredentialRef } from "../credentials/aip_credential_policy.js";
import { resolveAipModelSecretApiKey, aipProviderRequestAuthorization } from "./aip_provider_authorization.js";
import { requiredRegisteredModelApiBase } from "./aip_provider_endpoints.js";
import { providerKindFromValue, normalizeProviderAuthMode, normalizeEmbeddingRequestFormat, defaultSpeechApiPath } from "./aip_provider_defaults.js";
import { normalizedApiPath } from "../validation/aip_control_values.js";
import { normalizeSpeechModelOptions } from "./aip_speech_format.js";

export async function createAipLlmProviderConfig(
  options: AipLlmProviderConfigOptions
): Promise<AipLlmProviderConfigResolution> {
  const agentConfig = loadAgentConfig().provider;
  const tenant = requireAipTenantScope(options.tenant, "Resolve AIP LLM provider");
  const authority = createAipModelAccessAuthority(tenant, options.modelAccess);
  const settings = options.settingsOverride ??
    await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
  const selectedModel = settings ? selectAipRegisteredModel(settings, options.modelId, "chat") : null;
  if (settings && options.enforceAccess !== false) {
    await authority.validate({settings, model: selectedModel, provider: providerConnectionForModel(settings, selectedModel)}, options.modelId ?? settings.defaultChatModelId, "chat");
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
    authorizeRequest: aipProviderRequestAuthorization(options, tenant, authority, settings, selectedModel, "chat", apiKeyFromSecretRef),
    name: selectedModel.provider,
    provider: providerKindFromValue(selectedModel.provider),
    model: selectedModel.model,
    apiBase,
    apiKey: apiKeyFromSecretRef || "",
    authMode: normalizeProviderAuthMode(providerConnection?.authMode, selectedModel.kind, selectedModel.provider),
    apiVersion: agentConfig.apiVersion,
    temperature: selectedModel?.temperature ?? agentConfig.temperature,
    maxTokens: selectedModel?.maxOutputTokens ?? agentConfig.maxTokens,
    // Local inference can legitimately need several minutes for long governed
    // answers. Retrying a timed-out generation only discards GPU work and
    // multiplies latency, so give private/LAN endpoints one bounded attempt.
    timeoutMs: selectedModel.requestTimeoutMs ?? (isLocalModelEndpoint(apiBase) ? 300_000 : agentConfig.timeoutMs),
    maxRetries: isLocalModelEndpoint(apiBase) ? 1 : agentConfig.maxRetries,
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
  const authority = createAipModelAccessAuthority(tenant, options.modelAccess);
  const settings = options.settingsOverride ??
    await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
  const selectedModel = settings ? selectAipRegisteredModel(settings, options.modelId, "embedding") : null;
  if (settings && options.enforceAccess !== false) {
    await authority.validate({settings, model: selectedModel, provider: providerConnectionForModel(settings, selectedModel)}, options.modelId ?? settings.defaultEmbeddingModelId, "embedding");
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
    authorizeRequest: aipProviderRequestAuthorization(options, tenant, authority, settings, selectedModel, "embedding", apiKeyFromSecretRef),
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
  const authority = createAipModelAccessAuthority(tenant, options.modelAccess);
  const settings = options.settingsOverride ??
    await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
  const selectedModel = selectAipRegisteredModel(settings, options.modelId, "speech");
  if (options.enforceAccess !== false) {
    await authority.validate({settings, model: selectedModel, provider: providerConnectionForModel(settings, selectedModel)}, options.modelId ?? settings.defaultSpeechModelId, "speech");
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
      authorizeRequest: aipProviderRequestAuthorization(options, tenant, authority, settings, selectedModel, "speech", apiKeyFromSecretRef),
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
