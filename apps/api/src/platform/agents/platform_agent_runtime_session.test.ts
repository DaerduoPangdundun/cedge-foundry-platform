import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChatMessage } from "#agent";
import { PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION } from "#shared/agents";
import {
  createPlatformAgentRuntimeSession,
  restorePlatformAgentRuntimeSession
} from "./platform_agent_runtime_session.js";

const scope = {
  agentId: "agent-session-test",
  projectId: "project-session-test",
  resourceId: "resource-session-test",
  resourceType: "runtime-agent" as const,
  draftVersion: 7
};

function deterministicNow(): () => Date {
  let second = 0;
  return () => new Date(Date.UTC(2026, 7, 24, 8, 0, second++));
}

function initialMessages(): ChatMessage[] {
  return [
    { role: "system", content: "Use governed tools." },
    { role: "user", content: "Inspect the order." }
  ];
}

describe("platform Agent runtime session", () => {
  it("records a contiguous append-only model step and reconstructs exact model-visible messages", () => {
    const session = createPlatformAgentRuntimeSession(scope, {
      sessionId: "session-model-step",
      now: deterministicNow()
    });
    const messages = initialMessages();

    session.startModelRequest({
      step: 1,
      messages,
      configuredToolNames: ["agent.query_objects"],
      stagedToolNames: ["agent.query_objects"]
    });
    session.recordModelResponse({
      step: 1,
      content: "I will inspect it.",
      finishReason: "tool_calls",
      toolCalls: [{
        id: "call-1",
        name: "agent_query_objects",
        arguments: { objectTypeId: "Order" }
      }],
      usage: { inputTokens: 11, outputTokens: 5, totalTokens: 16 },
      cost: { estimatedUsd: 0.0001, currency: "USD", pricingUnit: "per_million_tokens" }
    });
    const assistantMessage: ChatMessage = {
      role: "assistant",
      content: "I will inspect it.",
      tool_calls: [{
        id: "call-1",
        type: "function",
        function: { name: "agent_query_objects", arguments: JSON.stringify({ objectTypeId: "Order" }) }
      }]
    };
    session.synchronizeMessages([...messages, assistantMessage], "assistant");
    session.recordToolCall({
      step: 1,
      callId: "call-1",
      toolName: "agent.query_objects",
      providerToolName: "agent_query_objects",
      arguments: { objectTypeId: "Order" }
    });
    const toolMessage: ChatMessage = {
      role: "tool",
      tool_call_id: "call-1",
      content: JSON.stringify({ ok: true, resultSummary: "Found one order." })
    };
    session.recordToolResult({
      step: 1,
      callId: "call-1",
      toolName: "agent.query_objects",
      ok: true,
      summary: "Found one order.",
      modelMessage: toolMessage
    });
    session.endStep(1);
    session.finish("completed");

    const snapshot = session.snapshot();
    assert.deepEqual(snapshot.events.map((event) => event.seq),
      snapshot.events.map((_, index) => index + 1));
    assert.deepEqual(snapshot.events.map((event) => event.type), [
      "session/start",
      "turn/start",
      "step/start",
      "message/append",
      "message/append",
      "model/request",
      "model/response",
      "message/append",
      "tool/call",
      "tool/result",
      "message/append",
      "step/end",
      "turn/end",
      "session/end"
    ]);
    assert.deepEqual(session.deriveMessages(), [
      ...messages,
      assistantMessage,
      toolMessage
    ]);
    assert.deepEqual(restorePlatformAgentRuntimeSession(snapshot).deriveMessages(), session.deriveMessages());
  });

  it("fails closed when model-visible history removes or mutates a durable message", () => {
    const removed = createPlatformAgentRuntimeSession(scope);
    removed.synchronizeMessages(initialMessages());
    assert.throws(
      () => removed.startModelRequest({ step: 1, messages: initialMessages().slice(0, 1) }),
      /removed a durable message/
    );

    const mutated = createPlatformAgentRuntimeSession(scope);
    mutated.synchronizeMessages(initialMessages());
    const divergent = initialMessages();
    divergent[1] = { role: "user", content: "Changed after admission." };
    assert.throws(
      () => mutated.startModelRequest({ step: 1, messages: divergent }),
      /diverged at message 1/
    );
  });

  it("records model failures and closes the active step and session", () => {
    const session = createPlatformAgentRuntimeSession(scope);
    session.startModelRequest({ step: 1, messages: initialMessages() });
    session.recordModelError(1, new Error("provider unavailable"));
    session.finish("failed", "provider unavailable");

    assert.deepEqual(session.events.slice(-4).map((event) => event.type), [
      "model/error",
      "step/end",
      "turn/end",
      "session/end"
    ]);
    const sessionEnd = session.events.at(-1);
    assert.equal(sessionEnd?.type, "session/end");
    assert.equal(sessionEnd?.type === "session/end" ? sessionEnd.payload.status : undefined, "failed");
  });

  it("records a resumed tool-call checkpoint without inventing a provider request", () => {
    const session = createPlatformAgentRuntimeSession({
      ...scope,
      resume: {
        kind: "job_checkpoint",
        runtimeProfileId: "headless_job",
        sourceId: "job-session-resume",
        resumedAt: "2026-08-24T08:00:00.000Z",
        checkpoint: {
          version: 2,
          updatedAt: "2026-08-24T07:59:00.000Z",
          sourceEventCount: 12,
          retainedEventCount: 6,
          completedNodeIds: ["agent-plan:model:turn:1"]
        }
      }
    });
    const messages = initialMessages();
    const toolCall = {
      id: "call-resumed",
      name: "agent_query_objects",
      arguments: { objectTypeId: "Order" }
    };

    session.resumeModelResponse({
      step: 1,
      messages,
      content: "",
      finishReason: "tool_calls",
      toolCalls: [toolCall]
    });
    const assistantMessage: ChatMessage = {
      role: "assistant",
      content: "",
      tool_calls: [{
        id: toolCall.id,
        type: "function",
        function: { name: toolCall.name, arguments: JSON.stringify(toolCall.arguments) }
      }]
    };
    session.synchronizeMessages([...messages, assistantMessage], "assistant");
    session.recordToolCall({
      step: 1,
      callId: toolCall.id,
      toolName: "agent.query_objects",
      providerToolName: toolCall.name,
      arguments: toolCall.arguments
    });
    const toolMessage: ChatMessage = {
      role: "tool",
      tool_call_id: toolCall.id,
      content: JSON.stringify({ ok: true, resultSummary: "Found one order." })
    };
    session.recordToolResult({
      step: 1,
      callId: toolCall.id,
      toolName: "agent.query_objects",
      ok: true,
      summary: "Found one order.",
      modelMessage: toolMessage
    });
    session.endStep(1);
    session.finish("completed", undefined, "Recovered answer");

    const snapshot = session.snapshot();
    assert.equal(snapshot.events.some((event) => event.type === "model/request"), false);
    const response = snapshot.events.find((event) => event.type === "model/response");
    assert.equal(response?.type === "model/response" ? response.payload.resumed : undefined, true);
    assert.deepEqual(snapshot.events
      .filter((event) => event.type === "message/append")
      .slice(0, 2)
      .map((event) => event.type === "message/append" ? event.payload.source : undefined), ["resume", "resume"]);
    assert.deepEqual(restorePlatformAgentRuntimeSession(snapshot).deriveMessages(), [
      ...messages,
      assistantMessage,
      toolMessage
    ]);
  });

  it("exposes frozen event values and detached snapshots", () => {
    const session = createPlatformAgentRuntimeSession(scope);
    const events = session.events;
    assert.equal(Object.isFrozen(events), true);
    assert.equal(Object.isFrozen(events[0]), true);
    const snapshot = session.snapshot();
    snapshot.events[0]!.seq = 99;
    assert.equal(session.events[0]?.seq, 1);
  });

  it("rejects unsupported, gapped, and malformed restored histories", () => {
    const snapshot = createPlatformAgentRuntimeSession(scope).snapshot();
    assert.throws(
      () => restorePlatformAgentRuntimeSession({ ...snapshot, schemaVersion: "legacy" as never }),
      /Unsupported Agent runtime session schema/
    );
    const gapped = structuredClone(snapshot);
    gapped.events[1]!.seq = 3;
    assert.throws(() => restorePlatformAgentRuntimeSession(gapped), /sequence must be contiguous/);
    const malformed = structuredClone(snapshot);
    malformed.events[0] = {
      schemaVersion: PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION,
      seq: 1,
      time: new Date().toISOString(),
      type: "turn/start",
      payload: { turn: 1 }
    };
    assert.throws(() => restorePlatformAgentRuntimeSession(malformed), /must start with session\/start/);
  });

  it("enforces the durable byte budget before admitting an event", () => {
    assert.throws(
      () => createPlatformAgentRuntimeSession(scope, { maxBytes: 1 }),
      /exceeds 1 durable bytes/
    );
  });
});
