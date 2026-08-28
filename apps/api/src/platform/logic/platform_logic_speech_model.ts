import type { AipMediaArtifact } from "#shared/aip-control";
import type { LogicBlockDefinition, LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../model-resources/platform_model_resource_registry.js";
import { synthesizeAipSpeechArtifact } from "../../aip_control/aip_media_runtime.js";
import type { AipCredentialActor } from "../../aip_control/aip_control.js";
import { previewBlockInput } from "./platform_logic_block_input_model.js";

export interface LogicSpeechClientOptions {
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  modelResources?: PlatformModelResourceRegistryService;
}

export interface LogicSpeechRequest {
  block: LogicBlockDefinition;
  definition: LogicFunctionDefinition;
  request: LogicFunctionRunRequest;
  executionContext: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface LogicSpeechClient {
  synthesize(request: LogicSpeechRequest): Promise<AipMediaArtifact>;
}

export function createDefaultLogicSpeechClient(options: LogicSpeechClientOptions): LogicSpeechClient {
  return {
    synthesize: async ({ block, definition, request, executionContext, signal }) => {
      if (!block.speech) throw new Error("Speech block is missing speech configuration.");
      const input = speechInputText(previewBlockInput(block, request, executionContext));
      if (!input) throw new Error("Speech block input resolved to empty text.");
      return synthesizeAipSpeechArtifact(input, block.speech, {
        appRoot: options.appRoot,
        storage: options.storage,
        persistence: options.persistence,
        modelResources: options.modelResources,
        actor: logicCredentialActor(request),
        tenant: {
          organizationId: request.organizationId,
          spaceId: request.spaceId
        },
        signal,
        metadata: { application: "aip-logic", functionId: definition.id, blockId: block.id }
      });
    }
  };
}

function speechInputText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(speechInputText).filter(Boolean).join("\n");
  if (value && typeof value === "object") return Object.values(value).map(speechInputText).filter(Boolean).join("\n");
  if (value === undefined || value === null) return "";
  return String(value);
}

function logicCredentialActor(request: Pick<LogicFunctionRunRequest, "actor" | "credentialActor">): AipCredentialActor | undefined {
  const userId = request.credentialActor?.userId?.trim();
  const username = request.credentialActor?.username?.trim();
  const displayName = request.credentialActor?.displayName?.trim();
  if (userId || username || displayName) {
    return {
      ...(userId ? { userId } : {}),
      ...(username ? { username } : {}),
      ...(displayName ? { displayName } : {})
    };
  }
  const actor = request.actor?.trim();
  return actor ? { userId: actor, username: actor } : undefined;
}
