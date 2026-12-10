import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectService,
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioServiceOptions } from "../platform_agent_contract.js";
import {
  createPlatformAgentHandle,
  resumePlatformAgentHandle,
  type PlatformAgentDriver
} from "../support/platform_agent_handle.js";
import { runAgentWithToolRuntime } from "./platform_agent_runtime.js";
import {
  resolvePlatformAgentRuntimeProfile,
  type ResolvedPlatformAgentRuntimeProfile
} from "./platform_agent_runtime_profile.js";
import type {
  AgentToolRuntimeResult,
  PlatformAgentRuntimeHooks,
  PlatformAgentRuntimeResumeState
} from "./platform_agent_runtime_types.js";

export type { PlatformAgentRuntimeResumeState } from "./platform_agent_runtime_types.js";

export const PLATFORM_AGENT_DEFAULT_TOOL_LOOP_DRIVER_ID = "foundry.default-tool-loop/v1";

export interface PlatformAgentRuntimeDriverInput {
  draft: PlatformAgentDraftRecord;
  input: string;
  variables?: Record<string, unknown>;
  request: PlatformAgentRunRequest;
  options: PlatformAgentStudioServiceOptions;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  hooks?: PlatformAgentRuntimeHooks;
  objectAccess?: PlatformObjectSetAccessRequest;
  modelPrincipal?: PlatformObjectSetAccessRequest["principal"] | null;
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  resumeState?: PlatformAgentRuntimeResumeState;
}

interface PlatformAgentRuntimeHandleScope {
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  actor?: string;
  organizationId?: string;
  spaceId?: string;
}

interface PlatformAgentRuntimeHandleMessage {
  kind: "execute";
}

function defaultToolLoopDriver(
  input: PlatformAgentRuntimeDriverInput,
  runtimeProfile: ResolvedPlatformAgentRuntimeProfile
): PlatformAgentDriver<
  PlatformAgentRuntimeHandleMessage,
  AgentToolRuntimeResult,
  PlatformAgentRuntimeHandleScope,
  PlatformAgentRuntimeResumeState
> {
  return {
    id: PLATFORM_AGENT_DEFAULT_TOOL_LOOP_DRIVER_ID,
    initialize: ({ mode, resumeState }) => {
      if (mode === "resume" && runtimeProfile.capabilities.resume === "unsupported") {
        throw new Error(`Agent runtime profile ${runtimeProfile.id} does not support resume`);
      }
      if (mode === "resume" && resumeState?.runtimeProfileId !== runtimeProfile.id) {
        throw new Error(
          `Agent runtime resume profile ${resumeState?.runtimeProfileId ?? "unknown"} does not match ${runtimeProfile.id}`
        );
      }
    },
    send: (_message, context) => runAgentWithToolRuntime(
      input.draft,
      input.input,
      input.variables,
      input.request,
      {
        ...input.options,
        runtimeProfile: () => runtimeProfile
      },
      input.storage,
      input.persistence,
      input.tools,
      input.objects,
      {
        ...(input.hooks ?? {}),
        signal: context.signal,
        ...(context.resumeState ? { resumeState: context.resumeState } : {})
      },
      input.objectAccess,
      input.modelPrincipal,
      input.modelAccess
    )
  };
}

export async function executePlatformAgentRuntimeWithHandle(
  input: PlatformAgentRuntimeDriverInput
): Promise<AgentToolRuntimeResult> {
  const runtimeProfile = await resolvePlatformAgentRuntimeProfile(
    { draft: input.draft, request: input.request },
    input.options.runtimeProfile,
    input.options.runtimeProfileRegistry
  );
  const scope = {
    agentId: input.draft.agentId,
    projectId: input.request.projectId,
    resourceId: input.request.resourceId,
    resourceType: input.request.resourceType,
    ...(input.request.actor ? { actor: input.request.actor } : {}),
    ...(input.request.organizationId ? { organizationId: input.request.organizationId } : {}),
    ...(input.request.spaceId ? { spaceId: input.request.spaceId } : {})
  };
  const driver = defaultToolLoopDriver(input, runtimeProfile);
  const handle = input.resumeState
    ? await resumePlatformAgentHandle({ scope, driver, resumeState: input.resumeState })
    : await createPlatformAgentHandle({ scope, driver });
  const upstreamSignal = input.hooks?.signal;
  const cancelFromUpstream = (): void => {
    handle.cancel(upstreamSignal?.reason ?? new Error("Agent runtime canceled by upstream owner"));
  };
  upstreamSignal?.addEventListener("abort", cancelFromUpstream, { once: true });
  try {
    const pending = handle.send({ kind: "execute" });
    if (upstreamSignal?.aborted) cancelFromUpstream();
    return await pending;
  } finally {
    upstreamSignal?.removeEventListener("abort", cancelFromUpstream);
    await handle.dispose();
  }
}
