import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord, PlatformAgentRunRecord } from "#shared/agents";
import { agentRunWithSessionLogs } from "./platform_agent_session_logging.js";
import { createPlatformAgentRuntimeSession } from "./platform_agent_runtime_session.js";

describe("platform agent session logging", () => {
  it("projects only evidence-backed official chatbot execution events", () => {
    const logged = agentRunWithSessionLogs(draft(), run(), "agent-function:agent-one:readiness");
    assert.deepEqual(logged.sessionLogEvents?.map((event) => event.content.event_name), [
      "session_metadata",
      "user_request",
      "tool_call",
      "tool_call_result",
      "final_response"
    ]);
    assert.ok(logged.sessionLogEvents?.every((event) => (
      event.traceId === "run-one" &&
      event.uid === "user-one" &&
      event.owning_rid === "agent-resource-one" &&
      event.content.payload.session_rid === "ri.aip-agents..session.123e4567-e89b-42d3-a456-426614174000"
    )));
    assert.equal(logged.sessionLogEvents?.some((event) => String(event.content.event_name) === "system_chat_message"), false);
    const result = logged.sessionLogEvents?.find((event) => event.content.event_name === "tool_call_result");
    assert.equal(result?.content.payload.duration_milliseconds, 37);
    assert.deepEqual((result?.content.payload.result as { variable_updates?: unknown }).variable_updates, [
      { variable_name: "region", value: "Singapore" }
    ]);
  });

  it("records a real execution error instead of inventing a final response", () => {
    const failed = agentRunWithSessionLogs(draft(), {
      ...run(),
      status: "failed",
      answer: "",
      llm: { ...run().llm, error: "provider timeout" }
    });
    assert.equal(failed.sessionLogEvents?.at(-1)?.content.event_name, "execution_error");
    assert.equal(failed.sessionLogEvents?.at(-1)?.content.payload.error_name, "provider timeout");
  });

  it("projects official session logs from durable runtime facts without consulting Trace", () => {
    const baseRun = run();
    const session = createPlatformAgentRuntimeSession({
      agentId: baseRun.agentId,
      projectId: baseRun.projectId,
      resourceId: baseRun.resourceId,
      resourceType: baseRun.resourceType,
      draftVersion: draft().version,
      runtimeProfileId: "standard",
      input: baseRun.input
    }, { sessionId: "runtime-session-projection" });
    const initialMessages = [
      { role: "system" as const, content: "Use governed evidence." },
      { role: "user" as const, content: baseRun.input }
    ];
    session.startModelRequest({ step: 1, messages: initialMessages });
    session.recordModelResponse({
      step: 1,
      content: "",
      finishReason: "tool_calls",
      toolCalls: [{
        id: "runtime-tool-call-1",
        name: "agent_update_application_variable",
        arguments: { variableId: "region", value: "Singapore" }
      }]
    });
    session.synchronizeMessages([...initialMessages, {
      role: "assistant",
      content: "",
      tool_calls: [{
        id: "runtime-tool-call-1",
        type: "function",
        function: {
          name: "agent_update_application_variable",
          arguments: JSON.stringify({ variableId: "region", value: "Singapore" })
        }
      }]
    }], "assistant");
    session.recordToolCall({
      step: 1,
      callId: "runtime-tool-call-1",
      toolName: "agent.update_application_variable",
      providerToolName: "agent_update_application_variable",
      arguments: { variableId: "region", value: "Singapore" }
    });
    session.recordToolResult({
      step: 1,
      callId: "runtime-tool-call-1",
      toolName: "agent.update_application_variable",
      ok: true,
      summary: "Updated region.",
      durationMs: 41,
      variableUpdates: [{ variableName: "region", value: "Singapore" }],
      modelMessage: {
        role: "tool",
        tool_call_id: "runtime-tool-call-1",
        content: JSON.stringify({ ok: true, resultSummary: "Updated region." })
      }
    });
    session.endStep(1);
    session.finish("completed", undefined, baseRun.answer);

    const logged = agentRunWithSessionLogs(draft(), {
      ...baseRun,
      trace: [],
      toolCalls: [],
      runtimeSession: session.snapshot()
    });

    assert.deepEqual(logged.sessionLogEvents?.map((item) => item.content.event_name), [
      "session_metadata",
      "user_request",
      "tool_call",
      "tool_call_result",
      "final_response"
    ]);
    const metadata = logged.sessionLogEvents?.[0]?.content.payload;
    assert.equal(metadata?.runtime_session_id, "runtime-session-projection");
    assert.equal(metadata?.runtime_profile_id, "standard");
    const call = logged.sessionLogEvents?.find((item) => item.content.event_name === "tool_call");
    assert.equal(call?.content.payload.tool_call_id, "runtime-tool-call-1");
    assert.deepEqual(call?.content.payload.parsed_tool_input, {
      variableId: "region",
      value: "Singapore"
    });
    const result = logged.sessionLogEvents?.find((item) => item.content.event_name === "tool_call_result");
    assert.equal(result?.content.payload.duration_milliseconds, 41);
    assert.deepEqual((result?.content.payload.result as { variable_updates: unknown }).variable_updates, [
      { variable_name: "region", value: "Singapore" }
    ]);
    const final = logged.sessionLogEvents?.at(-1);
    assert.deepEqual(final?.content.payload.response, {
      type: "chatbot_response",
      content: [{ text: { content: "Region updated." } }]
    });
  });
});

function draft(): PlatformAgentDraftRecord {
  return {
    agentId: "agent-one",
    name: "Port readiness",
    description: "Governed chatbot",
    agentType: "standard",
    status: "published",
    projectId: "project-one",
    resourceId: "agent-resource-one",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-one", resourceId: "agent-resource-one", resourceType: "runtime-agent" },
    locationPath: "/Projects/Port/Agents/agent-resource-one",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    createdBy: "user-one",
    updatedBy: "user-one",
    version: 7,
    model: "governed-model",
    temperature: 0,
    instructions: "Use governed evidence.",
    variables: [],
    toolNames: ["agent.update_application_variable"],
    objectSetIds: [],
    governance: { citationsRequired: true, approvalRequiredForWrites: true, feedbackEnabled: true }
  };
}

function run(): PlatformAgentRunRecord {
  return {
    ok: true,
    kind: "agent_run",
    createdAt: "2026-08-01T00:00:00.000Z",
    generatedAt: "2026-08-01T00:00:01.000Z",
    runId: "run-one",
    conversationId: "ri.aip-agents..session.123e4567-e89b-42d3-a456-426614174000",
    runMode: "published",
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "agent-resource-one",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-one", resourceId: "agent-resource-one", resourceType: "runtime-agent" },
    status: "completed",
    input: "Set region to Singapore",
    answer: "Region updated.",
    toolCalls: [{
      name: "agent.update_application_variable",
      permission: "write",
      ok: true,
      resultSummary: "Updated region.",
      resultPreview: { patch: { variableId: "region", value: "Singapore" } }
    }],
    trace: [{
      id: "tool-one",
      type: "tool_execution",
      createdAt: "2026-08-01T00:00:00.500Z",
      title: "Update variable",
      toolName: "agent.update_application_variable",
      input: { variableId: "region", value: "Singapore" },
      durationMs: 37
    }],
    validation: { ok: true, generatedAt: "2026-08-01T00:00:00.000Z", summary: { variables: 0, objectSetVariables: 0, savedObjectSets: 0, errors: 0, warnings: 0 }, issues: [] },
    llm: { used: true, dryRun: false, model: "governed-model" },
    audit: { actor: "user-one", persisted: true, variables: 0, objectSets: 0, toolCalls: 1, resultRefs: [] }
  };
}
