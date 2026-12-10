import type {PlatformAgentDraftRecord, PlatformAgentRunRequest, PlatformAgentRunResponse, PlatformAgentTraceEvent} from "#shared/agents";
import type {PlatformAgentStudioServiceOptions} from "../platform_agent_contract.js";
import type {PlatformAgentRuntimeHooks, AgentToolRuntimeResult, AgentToolCallPreview} from "./platform_agent_runtime_types.js";
import type {PlatformStorageOptions} from "../../../core/persistence/platform_storage.js";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import {createAipLlmProviderConfig, type AipModelAccessContext} from "../../../aip_control/aip_control.js";
import {synthesizeAipSpeechArtifact} from "../../../aip_control/aip_media_runtime.js";
import {agentCredentialActor, injectedChatResolution, deterministicAgentAnswer, sanitizeAgentLlmError} from "./platform_agent_runtime_messages.js";
import {failedAgentRuntimeAnswer} from "./platform_agent_runtime_model_loop.js";
import {runtimeProgress, traceEvent} from "./platform_agent_runtime_tools.js";
interface RuntimeModelBoundary {
  appRoot: string; draft: PlatformAgentDraftRecord; request: PlatformAgentRunRequest; options: PlatformAgentStudioServiceOptions;
  storage: PlatformStorageOptions; persistence?: PlatformPersistenceService; runtimeModelAccess?: AipModelAccessContext;
}
/** Provider resolution, pre-model failures and speech share the original consumer credential and native reporting. */
export async function resolveAgentRuntimeModel({appRoot, draft, request, options, storage, persistence, runtimeModelAccess}: RuntimeModelBoundary) {
  return options.chatFactory ? injectedChatResolution(draft, options) : await createAipLlmProviderConfig({
    appRoot,
    storage,
    persistence,
    modelResources: options.modelResources,
    modelId: draft.model,
    enforceAccess: request.dryRun !== true,
    actor: agentCredentialActor(request),
    modelAccess: runtimeModelAccess,
    tenant: {
      organizationId: request.organizationId,
      spaceId: request.spaceId
    }
  }).catch((error) => {
    const message = sanitizeAgentLlmError(error);
    return {
      error: message,
      config: null
    };
  });
}

export async function finishAgentBeforeModel({draft, input, request, bindings, hooks, trace, resolution, finalizeRuntimeResult, error}: {
  draft: PlatformAgentDraftRecord; input: string; request: PlatformAgentRunRequest; bindings: readonly unknown[];
  hooks?: PlatformAgentRuntimeHooks; trace: PlatformAgentTraceEvent[]; resolution: Awaited<ReturnType<typeof resolveAgentRuntimeModel>>;
  finalizeRuntimeResult(result: AgentToolRuntimeResult): Promise<AgentToolRuntimeResult>; error?: string;
}): Promise<AgentToolRuntimeResult> {
    const failed = Boolean(error);
    await runtimeProgress(hooks, {
      phase: failed ? "runtime_error" : "final_answer",
      status: failed ? "failed" : "completed",
      message: failed ? "Agent run failed before producing a final model answer." : "Dry run answer generated without model execution.",
      ...(error ? { error } : {})
    });
    const toolCalls: AgentToolCallPreview[] = [];
    const answer = error
      ? failedAgentRuntimeAnswer(error)
      : deterministicAgentAnswer(draft, input, toolCalls);
    trace.push(traceEvent(failed ? "runtime_error" : "model_answer", failed ? "Agent run failed" : "Dry run answer generated", {
      status: error ? "failed" : "completed",
      error,
      metadata: {
        toolBindings: bindings.length,
        skippedToolExecution: true,
        reason: failed
          ? "Model synthesis is required to choose Agent Studio tools for a user message."
          : "Dry run mode skips model and tool execution."
      }
    }));
    return finalizeRuntimeResult({
      status: error ? "failed" : "completed",
      used: false,
      dryRun: request.dryRun === true,
      model: "error" in resolution ? draft.model : resolution.config?.model ?? draft.model,
      ...(!("error" in resolution) && resolution.config
        ? { provider: String(resolution.selectedModel?.provider ?? resolution.config.name) }
        : {}),
      ...(error ? { error } : {}),
      answer,
      toolCalls,
      trace
    });
  }

export async function finishAgentSpeechOutput({appRoot, draft, request, options, storage, persistence, runtimeModelAccess, finalAnswer, enabled, hooks, trace}: RuntimeModelBoundary & {
  finalAnswer: string; enabled: boolean; hooks?: PlatformAgentRuntimeHooks; trace: PlatformAgentTraceEvent[];
}) {
    let mediaOutputs: PlatformAgentRunResponse["mediaOutputs"];
    let speechError: string | undefined;
    if (request.speech && enabled) {
      try {
        const artifact = await synthesizeAipSpeechArtifact(finalAnswer, request.speech, {
          appRoot,
          storage,
          persistence,
          modelResources: options.modelResources,
          actor: agentCredentialActor(request),
          modelAccess: runtimeModelAccess,
          tenant: {
            organizationId: request.organizationId,
            spaceId: request.spaceId
          },
          signal: hooks?.signal,
          metadata: {
            application: "agent-studio",
            agentId: draft.agentId,
            projectId: draft.projectId,
            resourceId: draft.resourceId
          }
        });
        mediaOutputs = [artifact];
        trace.push(traceEvent("speech_output", "Synthesized speech output", {
          status: "completed",
          metadata: { model: artifact.model, voice: artifact.voice, blobRef: artifact.blobRef, sizeBytes: artifact.sizeBytes }
        }));
      } catch (error) {
        speechError = sanitizeAgentLlmError(error);
        trace.push(traceEvent("speech_output", "Speech synthesis failed", { status: "failed", error: speechError }));
      }
    }
  return {mediaOutputs, speechError};
}
