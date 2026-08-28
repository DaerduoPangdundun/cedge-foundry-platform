import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import { buildAgentToolLoopMessages } from "./platform_agent_runtime_messages.js";

describe("Agent Studio multimodal messages", () => {
  it("omits all published variable defaults when trusted runtime policy ignores them", () => {
    const configured = draft();
    configured.variables = [{
      variableId: "configured",
      kind: "string",
      name: "configured",
      llmVisible: true,
      defaultValue: "must-not-leak"
    }];
    const messages = buildAgentToolLoopMessages(
      configured,
      "assess scope",
      undefined,
      [],
      [],
      undefined,
      undefined,
      undefined,
      { ignorePublishedVariables: true }
    );
    const payload = JSON.parse(messages.at(-1)?.content ?? "{}") as { variables?: unknown };
    assert.deepEqual(payload.variables, {});
    assert.equal(JSON.stringify(payload).includes("must-not-leak"), false);
  });

  it("places bounded conversation history before the latest user turn", () => {
    const messages = buildAgentToolLoopMessages(
      draft(),
      "list all of them",
      undefined,
      [],
      [],
      undefined,
      undefined,
      undefined,
      {
        conversationHistory: [{
          input: "list SGMAR-TEST parts",
          answer: "The query matched 10 parts."
        }]
      }
    );

    assert.deepEqual(messages.slice(1, 3), [
      { role: "user", content: "list SGMAR-TEST parts" },
      { role: "assistant", content: "The query matched 10 parts." }
    ]);
    assert.match(messages.at(-1)?.content ?? "", /list all of them/);
  });

  it("keeps Omni content inside the existing LLM user message", () => {
    const messages = buildAgentToolLoopMessages(
      draft(),
      "inspect the supplied image",
      undefined,
      [],
      [],
      undefined,
      undefined,
      undefined,
      {
        contentParts: [{
          type: "image_url",
          image_url: { url: "https://example.test/inspection.png", detail: "high" }
        }]
      }
    );
    const user = messages.find((message) => message.role === "user");
    assert.equal(user?.contentParts?.[0]?.type, "text");
    assert.deepEqual(user?.contentParts?.[1], {
      type: "image_url",
      image_url: { url: "https://example.test/inspection.png", detail: "high" }
    });
  });

  it("sends voice audio without adding a second text prompt", () => {
    const audioPart = {
      type: "input_audio" as const,
      input_audio: { data: "dGVzdA==", format: "webm" }
    };
    const messages = buildAgentToolLoopMessages(
      draft(),
      "",
      undefined,
      [],
      [],
      undefined,
      undefined,
      undefined,
      {
        interactionMode: "voice",
        contentParts: [audioPart]
      }
    );

    const system = messages.find((message) => message.role === "system");
    const user = messages.find((message) => message.role === "user");
    assert.match(system?.content ?? "", /Inspect supplied content\./);
    assert.equal(user?.content, "");
    assert.deepEqual(user?.contentParts, [audioPart]);
    assert.equal(JSON.stringify(user).includes("Understand this voice message"), false);
  });
});

function draft(): PlatformAgentDraftRecord {
  const timestamp = "2026-07-17T00:00:00.000Z";
  return {
    agentId: "agent-omni-test",
    name: "Omni test agent",
    description: "Test agent",
    agentType: "standard",
    status: "draft",
    projectId: "project-test",
    resourceId: "resource-test",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-test", resourceId: "resource-test", resourceType: "runtime-agent" },
    locationPath: "/Foundry Platform/Agents",
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: "tester",
    updatedBy: "tester",
    version: 1,
    model: "omni-compatible-model",
    temperature: 0,
    instructions: "Inspect supplied content.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: { citationsRequired: false, approvalRequiredForWrites: true, feedbackEnabled: true }
  };
}
