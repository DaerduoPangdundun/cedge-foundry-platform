import { describe, expect, it } from "vitest";
import type { AipProviderConnection, AipRegisteredModel } from "../../../shared/types";
import {
  ensureProviderConnectionForModel,
  newProviderConnection,
  newRegisteredModel,
  providerDefaultsForKind,
  providerConnectionsForModels
} from "./ModelRegistryModel";

describe("ModelRegistryModel", () => {
  it("creates collision-free chat and embedding model drafts", () => {
    const existing = [newRegisteredModel([])];
    const chat = newRegisteredModel(existing);
    const embedding = newRegisteredModel([], "embedding");

    expect(chat.id).toBe("custom-chat-model-2");
    expect(chat.model).toBe("");
    expect(chat.capabilities).toContain("chat");
    expect(embedding.id).toBe("custom-embedding-model");
    expect(embedding.capabilities).toEqual(["embeddings"]);
    expect(embedding.apiBase).toBeUndefined();
    expect(embedding.apiPath).toBe("/embeddings");
    expect(embedding.model).toBe("");
  });

  it("creates collision-free provider connection drafts", () => {
    const existing = [newProviderConnection([])];
    const next = newProviderConnection(existing);

    expect(next.id).toBe("openai_compatible-llm-2");
    expect(next.kind).toBe("chat");
  });

  it("does not bind model drafts to infrastructure endpoints", () => {
    for (const kind of ["chat", "omni", "embedding", "speech"] as const) {
      for (const provider of [
        "deepseek",
        "openai_compatible",
        "openai_mimo",
        "openai",
        "azure_openai",
        "anthropic",
        "google",
        "local"
      ] as const) {
        expect(providerDefaultsForKind(kind, provider).apiBase).toBeUndefined();
      }
    }
  });

  it("creates an independent OpenAI-compatible speech model draft", () => {
    const speech = newRegisteredModel([], "speech");

    expect(speech.id).toBe("custom-speech-model");
    expect(speech.providerConnectionId).toBe("openai_compatible-speech");
    expect(speech.apiBase).toBeUndefined();
    expect(speech.apiPath).toBe("/audio/speech");
    expect(speech.capabilities).toEqual(["speech_synthesis"]);
    expect(speech.model).toBe("");
    expect(speech.speech).toEqual({ defaultVoice: "", responseFormat: "wav", speed: 1 });
  });

  it("creates an unbound OpenAI-compatible Omni draft", () => {
    const omni = newRegisteredModel([], "omni");
    const provider = newProviderConnection([], "omni");

    expect(omni.id).toBe("custom-omni-model");
    expect(omni.providerConnectionId).toBe("openai_compatible-omni");
    expect(omni.apiBase).toBeUndefined();
    expect(omni.model).toBe("");
    expect(omni.capabilities).toEqual(["chat", "vision", "audio_input", "video"]);
    expect(provider.id).toBe("openai_compatible-omni");
    expect(provider.kind).toBe("omni");
    expect(provider.authMode).toBe("none");
  });

  it("adds the Omni provider connection when other explicit providers already exist", () => {
    const omni = newRegisteredModel([], "omni");
    const existing = newProviderConnection([], "chat");

    const connections = ensureProviderConnectionForModel([existing], omni);

    expect(connections).toHaveLength(2);
    expect(connections[1]).toMatchObject({
      id: "openai_compatible-omni",
      kind: "omni",
      provider: "openai_compatible",
      apiBase: undefined,
      authMode: "none"
    });
  });

  it("normalizes explicit connection kinds from their registered models", () => {
    const connections: AipProviderConnection[] = [{
      id: "shared-provider",
      provider: "openai_compatible",
      displayName: "Shared provider",
      status: "enabled",
      updatedAt: "2026-07-16T00:00:00.000Z"
    } as AipProviderConnection];
    const models: AipRegisteredModel[] = [{
      ...newRegisteredModel([], "embedding"),
      providerConnectionId: "shared-provider"
    }];

    expect(providerConnectionsForModels(connections, models)).toEqual([
      expect.objectContaining({ id: "shared-provider", kind: "embedding" })
    ]);
  });
});
