import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeAgentDraftRecord,
  normalizeAgentPublishSettings,
  normalizeToolBindings,
  normalizeVariables
} from "./platform_agent_model.js";

describe("platform agent model", () => {
  it("normalizes missing or invalid variable access to READ_ONLY", () => {
    assert.deepEqual(
      normalizeVariables([
        { variableId: "legacy", kind: "string", name: "Legacy" },
        { variableId: "writable", kind: "string", name: "Writable", accessMode: "READ_WRITE" },
        { variableId: "invalid", kind: "string", name: "Invalid", accessMode: "ADMIN" }
      ]).map((variable) => variable.accessMode),
      ["READ_ONLY", "READ_WRITE", "READ_ONLY"]
    );
  });

  it("strips Agent Lite session tools from persisted Studio drafts", () => {
    const bindings = normalizeToolBindings(
      [
        { toolName: "agent.list_session_files" },
        { toolName: "agent.inspect_session_excel" },
        { toolName: "agent.inspect_session_pdf" },
        { toolName: "agent.call_function" }
      ],
      ["agent.search_session_knowledge", "agent.read_resource_file"]
    );

    assert.deepEqual(bindings.map((binding) => binding.toolName), [
      "agent.call_function",
      "agent.read_resource_file"
    ]);
  });

  it("normalizes legacy drafts by removing Agent Lite session tool bindings", () => {
    const normalized = normalizeAgentDraftRecord({
      agentId: "agent-one",
      name: "Agent One",
      description: "",
      agentType: "standard",
      status: "draft",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      locationPath: "/Project One/Agent One",
      createdAt: "2026-07-07T00:00:00.000Z",
      updatedAt: "2026-07-07T00:00:00.000Z",
      createdBy: "test",
      updatedBy: "test",
      version: 1,
      model: "deepseek-v4-pro",
      temperature: 0,
      instructions: "Test",
      variables: [],
      toolNames: ["agent.inspect_session_pdf", "agent.read_resource_file"],
      toolBindings: [{ toolName: "agent.inspect_session_pdf" }],
      objectSetIds: [],
      governance: {
        citationsRequired: true,
        approvalRequiredForWrites: true,
        feedbackEnabled: true
      }
    });

    assert.deepEqual(normalized.toolNames, ["agent.read_resource_file"]);
    assert.deepEqual(normalized.toolBindings, [{ toolName: "agent.read_resource_file" }]);
  });

  it("normalizes conversation starters and allows an explicit empty configuration to clear fallback values", () => {
    const settings = normalizeAgentPublishSettings({
      function: { enabled: false },
      conversation: {
        inputPlaceholder: "  Ask about port readiness  ",
        suggestedPrompts: ["  Summarize risks  ", "Summarize risks", "", "List blockers"]
      }
    });

    assert.deepEqual(settings.conversation, {
      inputPlaceholder: "Ask about port readiness",
      suggestedPrompts: ["Summarize risks", "List blockers"]
    });

    const cleared = normalizeAgentPublishSettings(
      { function: { enabled: false }, conversation: {} },
      {
        function: { enabled: false },
        conversation: {
          inputPlaceholder: "Legacy placeholder",
          suggestedPrompts: ["Legacy prompt"]
        }
      }
    );
    assert.equal(cleared.conversation, undefined);
  });

  it("normalizes Notepad knowledge sources in publish settings", () => {
    const settings = normalizeAgentPublishSettings({
      function: { enabled: false },
      knowledgeSources: [
        {
          sourceType: "notepad",
          sourceId: "notepad:project-a:doc-1",
          title: "Company Support Policy",
          projectId: "project-a",
          resourceId: "doc-1",
          resourceType: "runtime-notepad",
          content: "# Support Policy"
        },
        {
          sourceType: "notepad",
          sourceId: "notepad:project-a:doc-1",
          title: "Duplicate"
        },
        {
          sourceType: "notepad",
          title: "Missing source"
        }
      ]
    });

    assert.deepEqual(settings.knowledgeSources, [{
      sourceType: "notepad",
      sourceId: "notepad:project-a:doc-1",
      title: "Company Support Policy",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      content: "# Support Policy"
    }]);
  });
});
