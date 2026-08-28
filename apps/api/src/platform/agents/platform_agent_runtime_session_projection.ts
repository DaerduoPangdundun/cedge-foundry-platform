import type {
  PlatformAgentRuntimeSessionSnapshot,
  PlatformAgentSessionLogEvent
} from "#shared/agents";
import { restorePlatformAgentRuntimeSession } from "./platform_agent_runtime_session.js";

export interface PlatformAgentRuntimeSessionLogProjectionInput {
  snapshot: PlatformAgentRuntimeSessionSnapshot;
  actor: string;
  runId: string;
  owningRid: string;
  sessionRid: string;
  draftVersion?: number;
  callerIdentifier: string;
  fallbackInput: string;
  fallbackAnswer: string;
  fallbackError?: string;
}

function stringRecord(value: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    typeof item === "string" ? item : JSON.stringify(item)
  ]));
}

export function projectPlatformAgentRuntimeSessionLogs(
  input: PlatformAgentRuntimeSessionLogProjectionInput
): PlatformAgentSessionLogEvent[] {
  const snapshot = restorePlatformAgentRuntimeSession(input.snapshot).snapshot();
  const start = snapshot.events.find((event) => event.type === "session/start");
  if (!start || start.type !== "session/start") {
    throw new Error("Agent runtime session projection requires session/start");
  }
  const common = {
    uid: input.actor,
    traceId: input.runId,
    owning_rid: input.owningRid
  };
  const event = (
    eventName: PlatformAgentSessionLogEvent["content"]["event_name"],
    payload: Record<string, unknown>,
    time: string
  ): PlatformAgentSessionLogEvent => ({
    time,
    ...common,
    content: {
      event_name: eventName,
      payload: { session_rid: input.sessionRid, ...payload }
    }
  });
  const projected: PlatformAgentSessionLogEvent[] = [
    event("session_metadata", {
      agent_rid: input.owningRid,
      agent_version: String(start.payload.draftVersion ?? input.draftVersion ?? 0),
      caller_identifier: input.callerIdentifier,
      runtime_session_id: snapshot.sessionId,
      ...(start.payload.runtimeProfileId ? { runtime_profile_id: start.payload.runtimeProfileId } : {}),
      ...(start.payload.resume
        ? {
            runtime_resume_source_id: start.payload.resume.sourceId,
            runtime_resume_kind: start.payload.resume.kind,
            runtime_resume_checkpoint_version: start.payload.resume.checkpoint.version,
            runtime_resume_checkpoint_updated_at: start.payload.resume.checkpoint.updatedAt,
            runtime_resume_completed_node_ids: start.payload.resume.checkpoint.completedNodeIds
          }
        : {})
    }, start.time),
    event("user_request", {
      user_query: {
        content: [{ text: { content: start.payload.input ?? input.fallbackInput } }]
      },
      node_id: input.runId
    }, start.time)
  ];

  for (const runtimeEvent of snapshot.events) {
    if (runtimeEvent.type === "tool/call") {
      projected.push(event("tool_call", {
        tool_name: runtimeEvent.payload.toolName,
        provider_tool_name: runtimeEvent.payload.providerToolName,
        parsed_tool_input: stringRecord(runtimeEvent.payload.arguments),
        tool_call_id: runtimeEvent.payload.callId,
        runtime_step: runtimeEvent.payload.step
      }, runtimeEvent.time));
    }
    if (runtimeEvent.type === "tool/result") {
      projected.push(event("tool_call_result", {
        tool_name: runtimeEvent.payload.toolName,
        tool_call_id: runtimeEvent.payload.callId,
        runtime_step: runtimeEvent.payload.step,
        ...(runtimeEvent.payload.durationMs !== undefined
          ? { duration_milliseconds: runtimeEvent.payload.durationMs }
          : {}),
        result: runtimeEvent.payload.ok
          ? {
              type: "success",
              llm_value: runtimeEvent.payload.summary,
              variable_updates: (runtimeEvent.payload.variableUpdates ?? []).map((update) => ({
                variable_name: update.variableName,
                value: update.value
              }))
            }
          : {
              type: "failure",
              error_message: runtimeEvent.payload.error ?? runtimeEvent.payload.summary,
              reason: "tool_execution_failed"
            }
      }, runtimeEvent.time));
    }
    if (runtimeEvent.type === "session/end") {
      projected.push(runtimeEvent.payload.status === "completed"
        ? event("final_response", {
            response: {
              type: "chatbot_response",
              content: [{ text: { content: runtimeEvent.payload.answer ?? input.fallbackAnswer } }]
            }
          }, runtimeEvent.time)
        : event("execution_error", {
            error_name: runtimeEvent.payload.error ?? input.fallbackError ?? `agent_run_${runtimeEvent.payload.status}`
          }, runtimeEvent.time));
    }
  }
  return projected;
}
