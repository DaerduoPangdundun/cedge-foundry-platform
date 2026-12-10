import type {PlatformPrincipal} from "#shared/identity";
import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import {logicModelAccessContext} from "../access/platform_logic_model_access.js";
import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicTokenUsage
} from "#shared/logic";
import {
  createAipEmbeddingProviderConfig,
  requestAipEmbedding,
  type AipCredentialActor
} from "../../../aip_control/aip_control.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../model-resources/platform_model_resource_registry.js";

export interface LogicEmbeddingClientOptions {
  resolveModelPrincipal?: AipModelAccessContext["resolvePrincipal"];
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  modelResources?: PlatformModelResourceRegistryService;
}

export interface LogicEmbeddingRequest {
  input: string;
  block: LogicBlockDefinition;
  definition: LogicFunctionDefinition;
  request: LogicFunctionRunRequest;
  executionContext: Record<string, unknown>;
  modelPrincipal?: PlatformPrincipal;
  modelAccess?: AipModelAccessContext;
  signal?: AbortSignal;
}

export interface LogicEmbeddingResult {
  embedding: number[];
  model: string;
  modelId?: string;
  provider?: string;
  tokenUsage?: LogicTokenUsage;
}

export interface LogicEmbeddingClient {
  embed(request: LogicEmbeddingRequest): Promise<LogicEmbeddingResult>;
}

export class LogicEmbeddingModelError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function createDefaultLogicEmbeddingClient(options: LogicEmbeddingClientOptions): LogicEmbeddingClient {
  return {
    embed: async ({ input, block, request, executionContext, modelPrincipal, modelAccess, signal }) => {
      const consumer = modelAccess ?? logicModelAccessContext(request, modelPrincipal, options.resolveModelPrincipal);
      const resolution = await logicEmbeddingProviderConfig(block, {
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
      const embedding = await requestAipEmbedding(resolution.config, input, { signal });
      return {
        embedding,
        model: resolution.config.model,
        modelId: resolution.selectedModel?.id ?? resolution.requestedModelId,
        provider: resolution.config.provider,
        tokenUsage: embeddingTokenUsage(input, executionContext, resolution.config.model)
      };
    }
  };
}

async function logicEmbeddingProviderConfig(
  block: LogicBlockDefinition,
  options: LogicEmbeddingClientOptions & {
    modelAccess?: AipModelAccessContext;
    enforceAccess: boolean;
    actor?: AipCredentialActor;
    tenant: { organizationId?: string; spaceId?: string };
  }
) {
  try {
    return await createAipEmbeddingProviderConfig({
      appRoot: options.appRoot,
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      modelId: block.model ?? builtInEmbeddingModelId(block.functionId),
      enforceAccess: options.enforceAccess,
      modelAccess: options.modelAccess,
      actor: options.actor,
      tenant: options.tenant
    });
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
    throw new LogicEmbeddingModelError(error instanceof Error ? error.message : String(error), typeof status === "number" ? status : 400);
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

function builtInEmbeddingModelId(functionId: string | undefined): string | undefined {
  return functionId === "runtime-default-embedding"
    ? "runtime-default"
    : functionId;
}

function embeddingTokenUsage(input: string, executionContext: Record<string, unknown>, model: string): LogicTokenUsage {
  const inputTokens = Math.max(1, input.trim() ? input.trim().split(/\s+/).length : 1);
  return {
    model,
    inputTokens,
    outputTokens: 0,
    totalTokens: inputTokens,
    limit: Math.max(8192, Math.round(JSON.stringify(executionContext).length / 4))
  };
}
