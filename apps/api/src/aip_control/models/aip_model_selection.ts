import type { AipControlEffectiveSettings, AipControlSettings, AipRegisteredModelKind, AipRegisteredModel } from "#shared/aip-control";
import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { isConversationalModelKind, modelKindMatches } from "../providers/aip_provider_defaults.js";
import { providerConnectionCredentialRefs } from "../credentials/aip_credential_policy.js";

export function buildEffectiveAipControlSettings(settings: AipControlSettings): AipControlEffectiveSettings {
  const enabledModels = settings.registeredModels.filter((model) => model.status === "enabled");
  const chatModels = enabledModels.filter((model) => isConversationalModelKind(model.kind));
  const embeddingModels = enabledModels.filter((model) => model.kind === "embedding");
  const speechModels = enabledModels.filter((model) => model.kind === "speech");
  const defaultChatModel = selectAipRegisteredModel(settings, "runtime-default", "chat")?.id ?? null;
  const defaultEmbeddingModel = selectAipRegisteredModel(settings, "runtime-default", "embedding")?.id ?? null;
  const defaultSpeechModel = selectAipRegisteredModel(settings, "runtime-default", "speech")?.id ?? null;
  const configuredProviderConnectionCount = settings.providerConnections.filter((connection) =>
    connection.authMode === "none"
    || providerConnectionCredentialRefs(connection).some((ref) => ref.status !== "missing")
  ).length;
  return {
    chatModelOptions: chatModels.map((model) => model.id),
    embeddingModelOptions: embeddingModels.map((model) => model.id),
    speechModelOptions: speechModels.map((model) => model.id),
    defaultChatModel,
    defaultEmbeddingModel,
    defaultSpeechModel,
    providerConnectionCount: settings.providerConnections.length,
    configuredProviderConnectionCount,
    registeredModelCount: settings.registeredModels.length,
    enabledModelCount: enabledModels.length,
    enabledChatModelCount: chatModels.length,
    enabledEmbeddingModelCount: embeddingModels.length,
    enabledSpeechModelCount: speechModels.length,
    registeredModelAccess: settings.registeredModelAccess
  };
}

export function selectAipRegisteredModel(
  settings: AipControlSettings,
  requestedModel: string | undefined,
  kind: AipRegisteredModelKind = "chat"
): AipRegisteredModel | null {
  const requested = cleanOptionalString(requestedModel);
  const lookup = (value: string | undefined): AipRegisteredModel | null => {
    if (!value) return null;
    return settings.registeredModels.find((model) =>
      modelKindMatches(model.kind, kind) && (model.id === value || model.model === value)
    ) ?? null;
  };
  const defaultModelId = defaultModelIdForKind(settings, kind);
  return requested && requested !== "runtime-default"
    ? lookup(requested)
    : lookup(defaultModelId) ?? settings.registeredModels.find((model) => model.status === "enabled" && modelKindMatches(model.kind, kind)) ?? null;
}

function defaultModelIdForKind(settings: AipControlSettings, kind: AipRegisteredModelKind): string {
  if (kind === "embedding") return settings.defaultEmbeddingModelId;
  if (kind === "speech") return settings.defaultSpeechModelId;
  return settings.defaultChatModelId;
}
