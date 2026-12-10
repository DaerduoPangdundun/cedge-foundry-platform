import type { AipAccessPolicy, AipControlSettings, AipProviderConnection, AipRegisteredModelKind, AipRegisteredModel } from "#shared/aip-control";
import { cleanOptionalString, displayNameFromModel, finiteNumber, normalizeCapabilities, normalizeModelId, normalizeModelPricing, normalizeModelRateLimits, normalizeModelStatus, normalizeStringList, positiveInteger } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import { defaultUpdatedAt, isConversationalModelKind, normalizeModelKind, normalizeRegisteredProvider, defaultProviderConnectionId, defaultEmbeddingApiPath, defaultSpeechApiPath, normalizeEmbeddingRequestFormat, displayNameFromProvider, defaultProviderAuthMode, normalizeProviderConnectionId, normalizeProviderAuthMode, normalizeAccessMode } from "../providers/aip_provider_defaults.js";
import { requiredString, nowIso, normalizedApiPath } from "../validation/aip_control_values.js";
import { normalizeCredentialRefs } from "../credentials/aip_credential_policy.js";
import { normalizeSpeechModelOptions } from "../providers/aip_speech_format.js";

export const AIP_CONTROL_SETTINGS_VERSION = 1;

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
    requestTimeoutMs: typeof raw.requestTimeoutMs === "number" && Number.isSafeInteger(raw.requestTimeoutMs)
      && raw.requestTimeoutMs >= 1_000 && raw.requestTimeoutMs <= 600_000 ? raw.requestTimeoutMs : undefined,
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

export function providerConnectionKindByModelId(models: readonly AipRegisteredModel[]): Map<string, AipRegisteredModelKind> {
  const kindByConnectionId = new Map<string, AipRegisteredModelKind>();
  for (const model of models) {
    const id = cleanOptionalString(model.providerConnectionId) ?? defaultProviderConnectionId(model.provider, model.kind);
    if (!kindByConnectionId.has(id)) {
      kindByConnectionId.set(id, model.kind);
    }
  }
  return kindByConnectionId;
}

export function normalizeProviderConnection(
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
