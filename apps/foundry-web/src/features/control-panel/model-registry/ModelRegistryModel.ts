import type {
  AipProviderConnection,
  AipRegisteredModel,
  AipRegisteredModelKind,
  AipRegisteredModelProvider
} from "../../../shared/types";

type ModelProviderDefaults = Partial<Pick<
  AipRegisteredModel,
  "apiBase" | "apiPath" | "capabilities" | "requestFormat"
>>;

const modelProviderDefaults: Record<AipRegisteredModelProvider, ModelProviderDefaults> = {
  deepseek: {
    capabilities: ["chat", "tools", "reasoning"]
  },
  openai_compatible: {
    capabilities: ["chat"]
  },
  openai_mimo: {
    capabilities: ["chat", "tools", "reasoning"]
  },
  openai: {
    capabilities: ["chat", "tools", "reasoning"]
  },
  azure_openai: {
    capabilities: ["chat", "tools"]
  },
  anthropic: {
    capabilities: ["chat", "tools", "reasoning"]
  },
  google: {
    capabilities: ["chat", "vision", "reasoning"]
  },
  local: {
    capabilities: ["chat"]
  }
};

const omniModelProviderDefaults: Record<AipRegisteredModelProvider, ModelProviderDefaults> = {
  openai_compatible: {
    capabilities: ["chat", "vision", "audio_input", "video"]
  },
  openai_mimo: {
    capabilities: ["chat", "vision", "audio_input", "video"]
  },
  openai: {
    capabilities: ["chat", "vision", "audio_input", "audio_output"]
  },
  azure_openai: {
    capabilities: ["chat", "vision", "audio_input"]
  },
  google: {
    capabilities: ["chat", "vision", "audio_input", "video"]
  },
  local: {
    capabilities: ["chat", "vision", "audio_input", "video"]
  },
  deepseek: modelProviderDefaults.deepseek,
  anthropic: modelProviderDefaults.anthropic
};

const embeddingModelProviderDefaults: Record<AipRegisteredModelProvider, ModelProviderDefaults> = {
  deepseek: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  },
  openai_compatible: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  },
  openai_mimo: {},
  openai: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  },
  azure_openai: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  },
  anthropic: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  },
  google: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  },
  local: {
    apiPath: "/embeddings",
    capabilities: ["embeddings"],
    requestFormat: "openai"
  }
};

const speechModelProviderDefaults: Record<AipRegisteredModelProvider, ModelProviderDefaults> = {
  openai_compatible: {
    apiPath: "/audio/speech",
    capabilities: ["speech_synthesis"]
  },
  openai_mimo: {
    apiPath: "/chat/completions",
    capabilities: ["speech_synthesis"]
  },
  openai: {
    apiPath: "/audio/speech",
    capabilities: ["speech_synthesis"]
  },
  deepseek: {},
  azure_openai: {},
  anthropic: {},
  google: {},
  local: {
    apiPath: "/audio/speech",
    capabilities: ["speech_synthesis"]
  }
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function providerDisplayName(provider: AipRegisteredModelProvider): string {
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
      return labelFromModel(provider);
  }
}

export function labelFromModel(model: string): string {
  return model
    .split(/[-_.:]+/g)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(" ") || "New model";
}

function uniqueModelId(models: AipRegisteredModel[], base = "custom-model"): string {
  const existing = new Set(models.map((model) => model.id));
  if (!existing.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}-${index}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

function uniqueProviderConnectionId(connections: readonly AipProviderConnection[], base = "custom-provider"): string {
  const existing = new Set(connections.map((connection) => connection.id));
  if (!existing.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}-${index}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function newRegisteredModel(models: AipRegisteredModel[], kind: AipRegisteredModelKind = "chat"): AipRegisteredModel {
  const id = uniqueModelId(models, kind === "embedding"
    ? "custom-embedding-model"
    : kind === "speech"
      ? "custom-speech-model"
      : kind === "omni"
        ? "custom-omni-model"
        : "custom-chat-model");
  const provider = kind === "embedding" ? "local" : "openai_compatible";
  const defaults = providerDefaultsForKind(kind, provider);
  return {
    id,
    kind,
    displayName: labelFromModel(id),
    provider,
    providerConnectionId: kind === "speech" ? `${provider}-speech` : kind === "omni" ? `${provider}-omni` : provider,
    model: "",
    status: "enabled",
    apiBase: defaults.apiBase,
    apiPath: defaults.apiPath,
    requestFormat: defaults.requestFormat,
    speech: kind === "speech" ? { defaultVoice: "", responseFormat: "wav", speed: 1 } : undefined,
    capabilities: defaults.capabilities ?? (kind === "embedding"
      ? ["embeddings"]
      : kind === "speech"
        ? ["speech_synthesis"]
        : ["chat"]),
    ...((kind === "chat" || kind === "omni") ? { maxOutputTokens: 30_000, temperature: 0.7 } : {}),
    updatedAt: nowIso()
  };
}

export function newProviderConnection(
  connections: readonly AipProviderConnection[],
  kind: AipRegisteredModelKind = "chat"
): AipProviderConnection {
  const provider: AipRegisteredModelProvider = kind === "embedding" ? "local" : "openai_compatible";
  const defaults = providerDefaultsForKind(kind, provider);
  const id = uniqueProviderConnectionId(connections, `${provider}-${kind === "embedding" ? "embedding" : kind === "speech" ? "speech" : kind === "omni" ? "omni" : "llm"}`);
  return {
    id,
    kind,
    provider,
    displayName: providerDisplayName(provider),
    status: "enabled",
    apiBase: defaults.apiBase,
    authMode: defaultProviderAuthMode(kind, provider),
    updatedAt: nowIso()
  };
}

export function providerConnectionsForModels(
  connections?: readonly AipProviderConnection[],
  models: readonly AipRegisteredModel[] = []
): AipProviderConnection[] {
  const hasExplicitConnections = Array.isArray(connections);
  const sourceConnections = connections ?? [];
  const byId = new Map<string, AipProviderConnection>();
  const kindByConnectionId = new Map<string, AipRegisteredModelKind>();
  for (const model of models) {
    const id = model.providerConnectionId?.trim() || model.provider;
    if (!kindByConnectionId.has(id)) {
      kindByConnectionId.set(id, model.kind);
    }
  }
  for (const connection of sourceConnections) {
    if (!connection.id || byId.has(connection.id)) continue;
    const rawKind = (connection as Partial<AipProviderConnection>).kind;
    const kind = rawKind === "embedding" || rawKind === "chat" || rawKind === "omni" || rawKind === "speech"
      ? rawKind
      : kindByConnectionId.get(connection.id) ?? "chat";
    byId.set(connection.id, {
      ...connection,
      kind,
      authMode: connection.authMode ?? defaultProviderAuthMode(kind, connection.provider)
    });
  }
  if (hasExplicitConnections) return Array.from(byId.values());
  for (const model of models) {
    const id = model.providerConnectionId?.trim() || model.provider;
    if (byId.has(id)) continue;
    const defaults = providerDefaultsForKind(model.kind, model.provider);
    byId.set(id, {
      id,
      kind: model.kind,
      provider: model.provider,
      displayName: providerDisplayName(model.provider),
      status: "enabled",
      apiBase: model.apiBase ?? defaults.apiBase,
      credentialRefs: model.credentialRefs,
      updatedAt: model.updatedAt ?? nowIso()
    });
  }
  return Array.from(byId.values());
}

export function ensureProviderConnectionForModel(
  connections: readonly AipProviderConnection[],
  model: AipRegisteredModel
): AipProviderConnection[] {
  const normalizedConnections = providerConnectionsForModels(connections, [model]);
  const connectionId = model.providerConnectionId?.trim() || model.provider;
  if (normalizedConnections.some((connection) => connection.id === connectionId)) {
    return normalizedConnections;
  }
  const defaults = providerDefaultsForKind(model.kind, model.provider);
  return [...normalizedConnections, {
    id: connectionId,
    kind: model.kind,
    provider: model.provider,
    displayName: providerDisplayName(model.provider),
    status: "enabled",
    apiBase: model.apiBase ?? defaults.apiBase,
    authMode: defaultProviderAuthMode(model.kind, model.provider),
    credentialRefs: model.credentialRefs,
    updatedAt: model.updatedAt ?? nowIso()
  }];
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

export function providerDefaultsForKind(kind: AipRegisteredModelKind, provider: AipRegisteredModelProvider) {
  if (kind === "embedding") return embeddingModelProviderDefaults[provider];
  if (kind === "speech") return speechModelProviderDefaults[provider];
  if (kind === "omni") return omniModelProviderDefaults[provider];
  return modelProviderDefaults[provider];
}
