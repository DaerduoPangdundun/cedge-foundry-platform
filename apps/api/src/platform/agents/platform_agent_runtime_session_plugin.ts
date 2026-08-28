import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformAgentRuntimeKernelPlugin } from "./platform_agent_runtime_kernel.js";
import type { PlatformAgentRuntimeResumeState } from "./platform_agent_runtime_types.js";
import {
  createPlatformAgentRuntimeSession,
  type PlatformAgentRuntimeSessionOptions
} from "./platform_agent_runtime_session.js";

export const PLATFORM_AGENT_RUNTIME_SESSION_PLUGIN_ID = "foundry.session-events-v1";

export function createPlatformAgentRuntimeSessionPlugin(input: {
  draft: PlatformAgentDraftRecord;
  request: PlatformAgentRunRequest;
  input: string;
  resumeState?: PlatformAgentRuntimeResumeState;
  options?: PlatformAgentRuntimeSessionOptions;
}): PlatformAgentRuntimeKernelPlugin {
  return {
    id: PLATFORM_AGENT_RUNTIME_SESSION_PLUGIN_ID,
    setup: (context) => {
      const session = createPlatformAgentRuntimeSession({
        agentId: input.draft.agentId,
        projectId: input.request.projectId,
        resourceId: input.request.resourceId,
        resourceType: input.request.resourceType,
        draftVersion: input.draft.version,
        runtimeProfileId: context.profileId,
        input: input.input,
        ...(input.resumeState ? { resume: input.resumeState } : {})
      }, input.options);
      context.provide("session.events", session);
    }
  };
}
