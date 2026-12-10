import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRecord,
  PlatformAgentSessionLogEvent
} from "#shared/agents";
import { projectPlatformAgentRuntimeSessionLogs } from "../runtime/platform_agent_runtime_session_projection.js";

export function agentRunWithSessionLogs(
  draft: PlatformAgentDraftRecord,
  run: PlatformAgentRunRecord,
  callerIdentifier?: string
): PlatformAgentRunRecord {
  if (run.sessionLogEvents?.length || !run.conversationId) return run;
  if (run.runtimeSession) {
    return {
      ...run,
      sessionLogEvents: projectPlatformAgentRuntimeSessionLogs({
        snapshot: run.runtimeSession,
        actor: run.audit.actor,
        runId: run.runId,
        owningRid: run.resourceId,
        sessionRid: run.conversationId,
        draftVersion: draft.version,
        callerIdentifier: callerIdentifier ?? run.runMode ?? "agent_studio",
        fallbackInput: run.input,
        fallbackAnswer: run.answer,
        ...(run.llm.error ? { fallbackError: run.llm.error } : {})
      })
    };
  }
  return {
    ...run,
    sessionLogEvents: sessionLogEvents(draft, run, callerIdentifier)
  };
}

function sessionLogEvents(
  draft: PlatformAgentDraftRecord,
  run: PlatformAgentRunRecord,
  callerIdentifier?: string
): PlatformAgentSessionLogEvent[] {
  const common = {
    uid: run.audit.actor,
    traceId: run.runId,
    owning_rid: run.resourceId
  };
  const sessionRid = run.conversationId!;
  const event = (
    eventName: PlatformAgentSessionLogEvent["content"]["event_name"],
    payload: Record<string, unknown>,
    time = run.generatedAt
  ): PlatformAgentSessionLogEvent => ({
    time,
    ...common,
    content: { event_name: eventName, payload: { session_rid: sessionRid, ...payload } }
  });
  const events: PlatformAgentSessionLogEvent[] = [
    event("session_metadata", {
      agent_rid: run.resourceId,
      agent_version: String(draft.version),
      caller_identifier: callerIdentifier ?? run.runMode ?? "agent_studio"
    }, run.createdAt),
    event("user_request", {
      user_query: { content: [{ text: { content: run.input } }] },
      node_id: run.runId
    }, run.createdAt)
  ];
  run.toolCalls.forEach((call, index) => {
    const trace = run.trace.find((candidate) => (
      candidate.toolName === call.name || candidate.providerToolName === call.name
    ));
    events.push(event("tool_call", {
      tool_name: call.name,
      parsed_tool_input: stringRecord(trace?.input),
      tool_call_id: trace?.id ?? `${run.runId}.tool-${index + 1}`
    }, trace?.createdAt ?? run.generatedAt));
    events.push(event("tool_call_result", {
      tool_name: call.name,
      tool_call_id: trace?.id ?? `${run.runId}.tool-${index + 1}`,
      ...(trace?.durationMs !== undefined ? { duration_milliseconds: trace.durationMs } : {}),
      result: call.ok === false || call.error
        ? { type: "failure", error_message: call.error ?? call.resultSummary, reason: "tool_execution_failed" }
        : {
            type: "success",
            llm_value: call.resultSummary,
            variable_updates: variableUpdates(call.resultPreview)
          }
    }, trace?.createdAt ?? run.generatedAt));
  });
  events.push(run.status === "completed"
    ? event("final_response", {
        response: { type: "chatbot_response", content: [{ text: { content: run.answer } }] }
      })
    : event("execution_error", {
        error_name: run.llm.error ?? `agent_run_${run.status}`
      }));
  return events;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    typeof item === "string" ? item : JSON.stringify(item)
  ]));
}

function variableUpdates(value: unknown): Array<{ variable_name: string; value: unknown }> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const patch = "patch" in value ? (value as { patch?: unknown }).patch : undefined;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return [];
  const record = patch as Record<string, unknown>;
  return typeof record.variableId === "string"
    ? [{ variable_name: record.variableId, value: record.value }]
    : [];
}
