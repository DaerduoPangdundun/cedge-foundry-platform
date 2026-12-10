import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRecord,
  PlatformAgentRuntimeSessionResponse,
  PlatformAgentSessionLogEvent
} from "#shared/agents";
import type {
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService
} from "../platform_agent_contract.js";
import type { AgentHistoryAccess } from "../../agent-supervision/platform_agent_supervision.js";
import { assertAgentScopeMatchesDraft, requireAgentTenantScope } from "../access/platform_agent_service_scope.js";
import { nowIso, PlatformAgentError } from "../models/platform_agent_model.js";
import { projectPlatformAgentRuntimeSessionLogs } from "./platform_agent_runtime_session_projection.js";
import type { createPlatformAgentRunStore } from "../runs/platform_agent_run_store.js";

type RunStore = ReturnType<typeof createPlatformAgentRunStore>;

export interface PlatformAgentRuntimeSessionReadContext extends Pick<
  RunStore,
  "loadRunRecord" | "loadRuntimeSession"
> {
  historyAccess?:AgentHistoryAccess;
  requireDraft(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord>;
}

function storedCallerIdentifier(run: PlatformAgentRunRecord): string {
  const metadata = run.sessionLogEvents?.find((event) => event.content.event_name === "session_metadata");
  const caller = metadata?.content.payload.caller_identifier;
  return typeof caller === "string" && caller.trim()
    ? caller
    : run.runMode ?? "agent_studio";
}

function terminalStatus(run: PlatformAgentRunRecord): PlatformAgentRuntimeSessionResponse["status"] {
  return run.status === "incomplete" ? "incomplete" : run.status;
}

function transcriptFromSession(
  draft: PlatformAgentDraftRecord,
  run: PlatformAgentRunRecord,
  snapshot: PlatformAgentRuntimeSessionResponse["session"]
): PlatformAgentSessionLogEvent[] {
  return projectPlatformAgentRuntimeSessionLogs({
    snapshot,
    actor: run.audit.actor,
    runId: run.runId,
    owningRid: run.resourceId,
    sessionRid: run.conversationId ?? snapshot.sessionId,
    draftVersion: draft.version,
    callerIdentifier: storedCallerIdentifier(run),
    fallbackInput: run.input,
    fallbackAnswer: run.answer,
    ...(run.llm.error ? { fallbackError: run.llm.error } : {})
  });
}

export function createPlatformAgentRuntimeSessionReadOperations(
  context: PlatformAgentRuntimeSessionReadContext
): Pick<PlatformAgentStudioService, "getRuntimeSession"> {
  return {
    getRuntimeSession: async (agentId, runId, filters = {},authority) => {
      const draft = await context.requireDraft(agentId, filters);
      assertAgentScopeMatchesDraft(filters, draft);
      const tenant = requireAgentTenantScope(filters);
      const run = await context.loadRunRecord(runId, tenant);
      if (
        !run
        || run.historyStatus === "deleted"
        || run.agentId !== agentId
        || run.projectId !== draft.projectId
        || run.resourceId !== draft.resourceId
        || run.resourceType !== draft.resourceType
      ) {
        throw new PlatformAgentError("agent runtime session not found", 404);
      }
      assertAgentScopeMatchesDraft(filters, run);
      if(context.historyAccess&&!await context.historyAccess.run(run,filters,authority))throw new PlatformAgentError("agent runtime session not found",404);
      const session = await context.loadRuntimeSession(runId, tenant);
      if (!session) {
        throw new PlatformAgentError("agent runtime session not found", 404);
      }
      return {
        ok: true,
        kind: "agent_runtime_session",
        generatedAt: nowIso(),
        agentId,
        runId,
        ...(run.conversationId ? { conversationId: run.conversationId } : {}),
        projectId: run.projectId,
        resourceId: run.resourceId,
        resourceType: "runtime-agent",
        status: terminalStatus(run),
        session,
        transcript: transcriptFromSession(draft, run, session)
      };
    }
  };
}
