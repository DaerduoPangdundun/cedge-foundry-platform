import { OpenAICompatibleChat, type ChatMessage } from "#agent";
import {
  createAipEmbeddingProviderConfig,
  createAipLlmProviderConfig,
  requestAipEmbedding,
  type AipCredentialActor
} from "../../aip_control/aip_control.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export type FunctionLanguageModelOperation =
  | "chat.completions.create"
  | "embeddings.create";

export interface FunctionLanguageModelBrokerOptions {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
  modelResources?: Pick<PlatformModelResourceRegistryService, "registry">;
  tenant: PlatformTenantScope;
  actor?: string;
  signal?: AbortSignal;
}

const MAX_EMBEDDING_INPUTS = 128;
const MAX_EMBEDDING_INPUT_BYTES = 32 * 1024;
const MAX_EMBEDDING_BATCH_BYTES = 512 * 1024;
const EMBEDDING_REQUEST_CONCURRENCY = 8;

export async function requestFunctionEmbeddingBatch(
  input: unknown,
  requestEmbedding: (value: string, index: number) => Promise<number[]>
): Promise<number[][]> {
  const values = functionEmbeddingInputs(input);
  return dispatchFunctionEmbeddingBatch(values, requestEmbedding);
}

function dispatchFunctionEmbeddingBatch(
  values: string[],
  requestEmbedding: (value: string, index: number) => Promise<number[]>
): Promise<number[][]> {
  return mapWithConcurrency(values, EMBEDDING_REQUEST_CONCURRENCY, requestEmbedding);
}

function functionEmbeddingInputs(input: unknown): string[] {
  const values = Array.isArray(input) ? input : [input];
  if (!values.length || values.some((value) => typeof value !== "string" || !value.trim())) {
    throw new Error("Embedding input must be a non-empty string or string array.");
  }
  if (values.length > MAX_EMBEDDING_INPUTS) {
    throw new Error(`Embedding input accepts at most ${MAX_EMBEDDING_INPUTS} strings.`);
  }
  let batchBytes = 0;
  for (const value of values as string[]) {
    const inputBytes = Buffer.byteLength(value, "utf8");
    if (inputBytes > MAX_EMBEDDING_INPUT_BYTES) {
      throw new Error(`Embedding input string exceeds ${MAX_EMBEDDING_INPUT_BYTES} UTF-8 bytes.`);
    }
    batchBytes += inputBytes;
  }
  if (batchBytes > MAX_EMBEDDING_BATCH_BYTES) {
    throw new Error(`Embedding input batch exceeds ${MAX_EMBEDDING_BATCH_BYTES} UTF-8 bytes.`);
  }
  return values as string[];
}

export function createFunctionLanguageModelCaller(options: FunctionLanguageModelBrokerOptions) {
  const actor = credentialActor(options.actor);
  return async (
    modelId: string,
    operation: FunctionLanguageModelOperation,
    request: Record<string, unknown>
  ): Promise<unknown> => {
    if (!modelId.trim()) throw new Error("Language model identity is required.");
    if (!options.tenant.organizationId?.trim() || !options.tenant.spaceId?.trim()) {
      throw new Error("Function language-model execution requires explicit tenant scope.");
    }
    if (operation === "embeddings.create") {
      const input = functionEmbeddingInputs(request.input);
      const resolution = await createAipEmbeddingProviderConfig({
        appRoot: options.appRoot,
        storage: options.storage,
        persistence: options.persistence,
        modelResources: options.modelResources,
        tenant: options.tenant,
        actor,
        modelId,
        enforceAccess: true
      });
      const vectors = await dispatchFunctionEmbeddingBatch(
        input,
        (value) => requestAipEmbedding(
          resolution.config,
          value,
          { signal: options.signal }
        )
      );
      return {
        object: "list",
        model: resolution.selectedModel?.model ?? resolution.config.model,
        data: vectors.map((embedding, index) => ({
          object: "embedding",
          index,
          embedding
        }))
      };
    }
    const resolution = await createAipLlmProviderConfig({
      appRoot: options.appRoot,
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      tenant: options.tenant,
      actor,
      modelId,
      enforceAccess: true
    });
    if (!resolution.config.apiKey && resolution.config.authMode !== "none") {
      throw new Error("Language model credential is not configured for the calling principal.");
    }
    const messages = modelMessages(request.messages);
    const content = await new OpenAICompatibleChat(resolution.config).complete(messages, {
      signal: options.signal
    });
    return {
      id: `function-model-${Date.now()}`,
      object: "chat.completion",
      model: resolution.selectedModel?.model ?? resolution.config.model,
      choices: [{
        index: 0,
        finish_reason: "stop",
        message: { role: "assistant", content }
      }]
    };
  };
}

function credentialActor(actor: string | undefined): AipCredentialActor | undefined {
  const value = actor?.trim();
  return value ? { userId: value, username: value } : undefined;
}

function modelMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value) || !value.length) {
    throw new Error("Chat completion requires at least one message.");
  }
  return value.map((message, index) => {
    if (!message || typeof message !== "object") throw new Error(`Chat message ${index} is invalid.`);
    const record = message as Record<string, unknown>;
    const role = String(record.role ?? "").toLowerCase();
    if (!["system", "user", "assistant", "tool"].includes(role)) {
      throw new Error(`Chat message ${index} has an unsupported role.`);
    }
    const content = record.content ?? record.contents;
    if (typeof content === "string") {
      return { role: role as ChatMessage["role"], content };
    }
    if (Array.isArray(content)) {
      const text = content.flatMap((part) => {
        if (typeof part === "string") return [part];
        if (!part || typeof part !== "object") return [];
        const item = part as Record<string, unknown>;
        if (typeof item.text === "string") return [item.text];
        return [];
      }).join("\n");
      if (!text) throw new Error(`Chat message ${index} has no supported text content.`);
      return { role: role as ChatMessage["role"], content: text };
    }
    throw new Error(`Chat message ${index} content is invalid.`);
  });
}
