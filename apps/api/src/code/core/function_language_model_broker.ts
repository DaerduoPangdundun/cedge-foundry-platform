import { OpenAICompatibleChat, type ChatCompletionOptions, type ChatMessage } from "#agent";
import {
  createAipEmbeddingProviderConfig,
  createAipLlmProviderConfig,
  requestAipEmbedding,
  type AipCredentialActor,
  type AipModelAccessContext
} from "../../aip_control/aip_control.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {completeWithModelExecutionBudget,type ModelExecutionIdentity} from "../../platform/model-resources/platform_model_execution_budget.js";
import {persistenceNamespace} from "../../core/persistence/platform_persistence_helpers.js";
import {withReferencedModelExecution} from "../../platform/model-resources/platform_model_execution_context.js";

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
  /** Server-owned original execution credential, never inferred from actor alone. */
  modelAccess?: AipModelAccessContext;
  /** Trusted execution identity from a verified Function runtime credential. */
  executionBudgetIdentity?: ModelExecutionIdentity;
  /** Native immutable publication gate for remote Function callbacks. */
  authorizeModelSource?: () => Promise<void>;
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
    if (options.modelAccess && options.modelAccess.actorId !== options.actor?.trim()) {
      throw new Error("Function model authority must match the original execution actor.");
    }
    if(options.executionBudgetIdentity&&(options.executionBudgetIdentity.organizationId!==options.tenant.organizationId||options.executionBudgetIdentity.spaceId!==options.tenant.spaceId||options.executionBudgetIdentity.actor!==options.actor?.trim()))throw new Error("Function model budget must match its verified execution authority.");
    if (operation !== "chat.completions.create" && operation !== "embeddings.create") {
      throw new Error("Unsupported Function language-model operation.");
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
        modelAccess: options.modelAccess,
        modelId,
        enforceAccess: true
      });
      const vectors = await dispatchFunctionEmbeddingBatch(
        input,
        (value) => requestAipEmbedding(
          withModelSourceAuthorization(resolution.config, options.authorizeModelSource),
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
    const completionOptions = functionChatCompletionOptions(request);
    const messages = modelMessages(request.messages);
    const resolution = await createAipLlmProviderConfig({
      appRoot: options.appRoot,
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      tenant: options.tenant,
      actor,
      modelAccess: options.modelAccess,
      modelId,
      enforceAccess: true
    });
    if (!resolution.config.apiKey && resolution.config.authMode !== "none") {
      throw new Error("Language model credential is not configured for the calling principal.");
    }
    const completeOptions={...completionOptions,signal:options.signal};
    const config = withModelSourceAuthorization(resolution.config, options.authorizeModelSource);
    const complete = () => options.executionBudgetIdentity
      ? completeWithModelExecutionBudget({kernel:options.persistence.executions,namespace:persistenceNamespace(options.storage.namespace),identity:options.executionBudgetIdentity,config,messages,completionOptions:completeOptions})
      : new OpenAICompatibleChat(config).completeWithTools(messages,completeOptions);
    const parentExecution=options.executionBudgetIdentity?.parentExecution;
    const completion = await (parentExecution
      ? withReferencedModelExecution({kernel:options.persistence.executions,namespace:persistenceNamespace(options.storage.namespace),reference:parentExecution,tenant:{organizationId:options.executionBudgetIdentity!.organizationId,spaceId:options.executionBudgetIdentity!.spaceId},authority:{actor:options.executionBudgetIdentity!.actor,projectId:options.executionBudgetIdentity!.projectId},notAfter:options.executionBudgetIdentity!.expiresAt},complete)
      : complete());
    return {
      id: `function-model-${Date.now()}`,
      object: "chat.completion",
      model: resolution.selectedModel?.model ?? resolution.config.model,
      choices: [{
        index: 0,
        finish_reason: functionChatFinishReason(completion.finishReason),
        message: { role: "assistant", content: completion.content }
      }],
      ...(completion.usage ? {usage: {
        ...(completion.usage.inputTokens !== undefined ? {prompt_tokens: completion.usage.inputTokens} : {}),
        ...(completion.usage.outputTokens !== undefined ? {completion_tokens: completion.usage.outputTokens} : {}),
        ...(completion.usage.totalTokens !== undefined ? {total_tokens: completion.usage.totalTokens} : {})
      }} : {})
    };
  };
}

/** Client allowances may lower the registered model's output limit. */
export function functionChatCompletionOptions(request: Record<string, unknown>): ChatCompletionOptions {
  const limits: number[] = [];
  for (const field of ["max_tokens", "max_completion_tokens"] as const) {
    if (request[field] === undefined) continue;
    const limit = request[field];
    if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error(`${field} must be a positive integer.`);
    }
    limits.push(limit);
  }
  return limits.length ? {maxOutputTokens: Math.min(...limits)} : {};
}

export function functionChatFinishReason(value: string | undefined): string | null {
  const reason = value?.trim().toLowerCase();
  if (["length", "max_tokens", "max_output_tokens"].includes(reason ?? "")) return "length";
  if (["stop", "end_turn", "stop_sequence"].includes(reason ?? "")) return "stop";
  return reason || null;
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
        if (!part || typeof part !== "object") throw new Error(`Chat message ${index} contains unsupported content.`);
        const item = part as Record<string, unknown>;
        if (typeof item.text === "string") return [item.text];
        throw new Error(`Chat message ${index} contains non-text content that this broker cannot process.`);
      }).join("\n");
      if (!text) throw new Error(`Chat message ${index} has no supported text content.`);
      return { role: role as ChatMessage["role"], content: text };
    }
    throw new Error(`Chat message ${index} content is invalid.`);
  });
}


function withModelSourceAuthorization<T extends {authorizeRequest?: () => Promise<void>}>(config: T, authorizeSource?: () => Promise<void>): T {
  if (!authorizeSource) return config;
  return {...config, authorizeRequest: async () => {
    await authorizeSource();
    await config.authorizeRequest?.();
    // The existing AIP resolver may await credential/current identity reads.
    // Fence the immutable publication again immediately before dispatch/delivery.
    await authorizeSource();
  }};
}
