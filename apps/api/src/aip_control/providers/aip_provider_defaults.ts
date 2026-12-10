import type { ProviderKind } from "#agent";
import type { AipAccessMode, AipEmbeddingRequestFormat, AipRegisteredModelKind, AipRegisteredModelProvider } from "#shared/aip-control";
import { AIP_MODEL_ID_RE, cleanOptionalString, displayNameFromModel } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";

const DEFAULT_CHAT_MAX_OUTPUT_TOKENS = 30_000;

const DEFAULT_SPEECH_API_PATH = "/audio/speech";

export function defaultSpeechApiPath(provider: AipRegisteredModelProvider): string {
  return provider === "openai_mimo" ? "/chat/completions" : DEFAULT_SPEECH_API_PATH;
}

export function defaultProviderConnectionId(
  provider: AipRegisteredModelProvider,
  kind: AipRegisteredModelKind = "chat"
): string {
  if (kind === "speech") return `${provider}-speech`;
  if (kind === "omni") return `${provider}-omni`;
  return provider;
}

export function isConversationalModelKind(kind: AipRegisteredModelKind): boolean {
  return kind === "chat" || kind === "omni";
}

export function modelKindMatches(modelKind: AipRegisteredModelKind, requestedKind: AipRegisteredModelKind): boolean {
  return requestedKind === "chat" ? isConversationalModelKind(modelKind) : modelKind === requestedKind;
}

export function displayNameFromProvider(provider: AipRegisteredModelProvider): string {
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

export function defaultEmbeddingApiPath(provider: AipRegisteredModelProvider): string {
  return "/embeddings";
}

function defaultEmbeddingRequestFormat(provider: AipRegisteredModelProvider): AipEmbeddingRequestFormat {
  return provider === "local" ? "input_only" : "openai";
}

export function defaultUpdatedAt(): string {
  return new Date(0).toISOString();
}

export function providerKindFromValue(value: unknown): ProviderKind {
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

export function defaultProviderAuthMode(
  kind: AipRegisteredModelKind,
  provider: AipRegisteredModelProvider
): "api_key" | "api_key_header" | "none" {
  if (provider === "openai_mimo") return "api_key_header";
  return provider === "local" || (kind === "omni" && provider === "openai_compatible")
    ? "none"
    : "api_key";
}

export function normalizeProviderAuthMode(
  value: unknown,
  kind: AipRegisteredModelKind,
  provider: AipRegisteredModelProvider
): "api_key" | "api_key_header" | "none" {
  return value === "none" || value === "api_key" || value === "api_key_header"
    ? value
    : defaultProviderAuthMode(kind, provider);
}

export function normalizeProviderConnectionId(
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

export function normalizeModelKind(kind: unknown, index: number): AipRegisteredModelKind {
  if (kind === "chat" || kind === "omni" || kind === "embedding" || kind === "speech") return kind;
  throw new AipControlSettingsError(`registeredModels[${index}].kind must be chat, omni, embedding, or speech`);
}

export function normalizeAccessMode(mode: unknown): AipAccessMode {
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

export function normalizeRegisteredProvider(provider: unknown, apiBase: unknown): AipRegisteredModelProvider {
  const normalized = normalizeProvider(provider);
  const base = cleanOptionalString(apiBase);
  return normalized === "openai_compatible" && base && /(^|\.)xiaomimimo\.com(?=[:/]|$)/i.test(base.replace(/^https?:\/\//i, ""))
    ? "openai_mimo"
    : normalized;
}

export function providerFromId(value: string): AipRegisteredModelProvider | undefined {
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

export function normalizeEmbeddingRequestFormat(
  requestFormat: unknown,
  provider: AipRegisteredModelProvider
): AipEmbeddingRequestFormat {
  return requestFormat === "input_only" || requestFormat === "openai"
    ? requestFormat
    : defaultEmbeddingRequestFormat(provider);
}
