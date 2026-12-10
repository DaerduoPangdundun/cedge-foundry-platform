import type {PlatformPrincipal} from "#shared/identity";
import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import {logicModelAccessContext} from "../access/platform_logic_model_access.js";
import { OpenAICompatibleChat } from "#agent";
import type { ChatCompletionUsage, ChatMessage, ProviderConfig } from "#agent";
import type { AipChatContentPart, AipModelCapability } from "#shared/aip-control";
import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicParameterDefinition,
  LogicStructFieldDefinition,
  LogicTokenUsage
} from "#shared/logic";
import { createAipLlmProviderConfig } from "../../../aip_control/aip_control.js";
import { validatedAipChatContentParts } from "../../../aip_control/aip_media_runtime.js";
import type { AipCredentialActor } from "../../../aip_control/aip_control.js";
import { resolveBlockInputBindingValue } from "./platform_logic_block_input_model.js";
import { logicLlmInputScope } from "../access/platform_logic_llm_input_scope.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { expectedOutputStructFields } from "../execution/platform_logic_output_model.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { defaultLogicText } from "./platform_logic_text_model.js";
import type { PlatformModelResourceRegistryService } from "../../model-resources/platform_model_resource_registry.js";

export interface LogicLlmClientOptions {
  resolveModelPrincipal?: AipModelAccessContext["resolvePrincipal"];
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  modelResources?: PlatformModelResourceRegistryService;
}

export interface LogicLlmCompletionRequest {
  block: LogicBlockDefinition;
  definition: LogicFunctionDefinition;
  request: LogicFunctionRunRequest;
  executionContext: Record<string, unknown>;
  modelPrincipal?: PlatformPrincipal;
  modelAccess?: AipModelAccessContext;
  signal?: AbortSignal;
}

export interface LogicLlmCompletionResult {
  content: string;
  model: string;
  tokenUsage?: LogicTokenUsage;
}

export interface LogicLlmClient {
  complete(request: LogicLlmCompletionRequest): Promise<LogicLlmCompletionResult>;
}

export class LogicLlmModelError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function createDefaultLogicLlmClient(options: LogicLlmClientOptions): LogicLlmClient {
  return {
    complete: async ({ block, definition, request, executionContext, modelPrincipal, modelAccess, signal }) => {
      const consumer = modelAccess ?? logicModelAccessContext(request, modelPrincipal, options.resolveModelPrincipal);
      const resolution = await logicProviderConfig(block, {
        appRoot: options.appRoot,
        storage: options.storage,
        persistence: options.persistence,
        modelResources: options.modelResources,
        modelAccess: consumer,
        enforceAccess: true,
        actor: consumer ? { userId: consumer.actorId, username: consumer.actorId } : logicCredentialActor(request),
        tenant: {
          organizationId: request.organizationId,
          spaceId: request.spaceId
        }
      });
      const config = logicLlmBlockProviderConfig(resolution.config, block);
      if (!config.apiKey && config.authMode !== "none") {
        throw new LogicLlmModelError("Logic LLM is not configured. Store a platform or user credential in AIP Control.", 503);
      }
      const client = new OpenAICompatibleChat(config);
      const messages = buildLogicLlmMessages(block, definition, request, executionContext);
      const contentParts = validatedAipChatContentParts(logicLlmContentParts(block, request, executionContext), resolution.capabilities);
      if (contentParts.length) {
        const user = messages.find((message) => message.role === "user");
        if (user) user.contentParts = [{ type: "text", text: user.content }, ...contentParts];
      }
      const completion = await client.completeWithTools(messages, { signal });
      return {
        content: completion.content,
        model: config.model,
        tokenUsage: tokenUsageForBlock(block, request, executionContext, config.model, config.maxTokens, completion.usage)
      };
    }
  };
}

export function buildLogicLlmMessages(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): ChatMessage[] {
  const expectedOutput = block.outputKey
    ? definition.outputs.find((output) => output.id === block.outputKey)
    : undefined;
  const structFields = expectedOutputStructFields(expectedOutput);
  const guardrails = (block.guardrails ?? []).map((item) => defaultLogicText(item)).filter(Boolean);
  const system = [
    "You execute one governed AIP Logic LLM block inside a backend workflow runtime.",
    defaultLogicText(block.prompt),
    guardrails.length ? `Guardrails:\n${guardrails.map((item) => `- ${item}`).join("\n")}` : "",
    outputFormatInstruction(expectedOutput, structFields)
  ].filter(Boolean).join("\n\n");
  const payload = {
    functionId: definition.id,
    functionTitle: defaultLogicText(definition.title, definition.id),
    functionDescription: defaultLogicText(definition.description),
    blockId: block.id,
    blockLabel: defaultLogicText(block.label, block.id),
    expectedOutput: expectedOutput
      ? {
        id: expectedOutput.id,
        type: expectedOutput.type,
        description: defaultLogicText(expectedOutput.description),
        structFields: structFields.length ? structFields.map((field) => ({
          name: field.name,
          type: field.type,
          required: field.required ?? true,
          description: defaultLogicText(field.description)
        })) : undefined
      }
      : undefined,
    ...logicLlmInputScope(block, request, executionContext)
  };
  return [
    { role: "system", content: system },
    { role: "user", content: JSON.stringify(payload) }
  ];
}

export function logicLlmContentParts(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): AipChatContentPart[] {
  return (block.contentInputRefs ?? []).flatMap((ref) => {
    const value = resolveBlockInputBindingValue(ref, request, executionContext);
    const values = Array.isArray(value) ? value : [value];
    if (!values.length || values.some((item) => !isAipChatContentPart(item))) {
      throw new LogicLlmModelError(`Logic LLM content input ${ref} must resolve to an OpenAI-compatible content part or array of parts.`);
    }
    return values as AipChatContentPart[];
  });
}

function isAipChatContentPart(value: unknown): value is AipChatContentPart {
  if (!value || typeof value !== "object") return false;
  const type = (value as { type?: unknown }).type;
  return type === "text" || type === "image_url" || type === "input_audio" || type === "audio_url" || type === "video_url";
}

export function tokenUsageForBlock(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown> = request.input,
  model = block.model ?? "runtime-default",
  limit = block.llmConfiguration?.maxTokens ?? 8000,
  providerUsage?: ChatCompletionUsage
): LogicTokenUsage {
  if (providerUsage && [providerUsage.inputTokens, providerUsage.outputTokens, providerUsage.totalTokens]
    .every(value => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) {
    return {
      model,
      inputTokens: providerUsage.inputTokens!,
      outputTokens: providerUsage.outputTokens!,
      totalTokens: providerUsage.totalTokens!,
      limit
    };
  }
  const promptSize = defaultLogicText(block.prompt).length;
  const inputSize = JSON.stringify(logicLlmInputScope(block, request, executionContext)).length;
  const inputTokens = Math.max(120, Math.round((promptSize + inputSize) / 4));
  const outputTokens = Math.max(80, Math.round(inputTokens * 0.38));
  return {
    model,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    limit
  };
}

export function logicLlmBlockProviderConfig(
  config: ProviderConfig,
  block: LogicBlockDefinition
): ProviderConfig {
  const override = block.llmConfiguration;
  if (!override) return config;
  return {
    ...config,
    ...(override.temperature !== undefined ? { temperature: override.temperature } : {}),
    ...(override.maxTokens !== undefined ? { maxTokens: override.maxTokens } : {}),
    ...(override.thinkingMode !== undefined ? { thinkingMode: override.thinkingMode } : {})
  };
}

async function logicProviderConfig(
  block: LogicBlockDefinition,
  options: LogicLlmClientOptions & {
    modelAccess?: AipModelAccessContext;
    enforceAccess: boolean;
    actor?: AipCredentialActor;
    tenant: { organizationId?: string; spaceId?: string };
  }
): Promise<{ config: ProviderConfig; capabilities?: AipModelCapability[] }> {
  try {
    const resolution = await createAipLlmProviderConfig({
      appRoot: options.appRoot,
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      modelId: block.model,
      enforceAccess: options.enforceAccess,
      modelAccess: options.modelAccess,
      actor: options.actor,
      tenant: options.tenant
    });
    return {
      config: resolution.config,
      ...(resolution.selectedModel?.capabilities ? { capabilities: resolution.selectedModel.capabilities } : {})
    };
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
    throw new LogicLlmModelError(error instanceof Error ? error.message : String(error), typeof status === "number" ? status : 400);
  }
}

function logicCredentialActor(request: Pick<LogicFunctionRunRequest, "actor" | "credentialActor">): AipCredentialActor | undefined {
  const structuredActor = credentialActorFromRequest(request.credentialActor);
  if (structuredActor) return structuredActor;
  const value = request.actor?.trim();
  return value ? { userId: value, username: value } : undefined;
}

function credentialActorFromRequest(actor: LogicFunctionRunRequest["credentialActor"]): AipCredentialActor | undefined {
  const userId = cleanCredentialActorValue(actor?.userId);
  const username = cleanCredentialActorValue(actor?.username);
  const displayName = cleanCredentialActorValue(actor?.displayName);
  return userId || username || displayName
    ? {
        ...(userId ? { userId } : {}),
        ...(username ? { username } : {}),
        ...(displayName ? { displayName } : {})
      }
    : undefined;
}

function cleanCredentialActorValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function outputFormatInstruction(
  expectedOutput: LogicParameterDefinition | undefined,
  structFields: LogicStructFieldDefinition[]
): string {
  if (structFields.length) {
    return [
      "Return only a concise JSON object. Do not wrap it in markdown fences.",
      "The JSON object must include exactly these fields:",
      ...structFields.map((field) => `- ${field.name}: ${field.type}`)
    ].join("\n");
  }
  return expectedOutput?.type === "object" || expectedOutput?.type === "action_proposal"
    ? "Return a concise JSON object. Do not wrap it in markdown fences."
    : "Return a concise plain-text answer.";
}
