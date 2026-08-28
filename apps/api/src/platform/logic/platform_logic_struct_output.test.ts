import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("platform Logic structured output", () => {
  it("uses struct field definitions when previewing LLM output", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm: {
        complete: async () => ({
          content: JSON.stringify({
            category: "maintenance",
            severity: "low"
          }),
          model: "deepseek-v4-pro"
        })
      }
    });

    const definition = supportTriageDefinition();
    const result = await logic.previewFunction({
      function: definition,
      input: {
        supportRequestText: "the shower wont turn on",
        guestName: "Gena",
        loyaltyStatus: "Gold"
      },
      mode: "read_only",
      actor: "test",
      dryRun: true
    });

    assert.deepEqual(result.run.outputs.llmAnswer, {
      category: "maintenance",
      severity: "low"
    });
    assert.deepEqual(result.run.blocks[0]?.outputPreview, {
      category: "maintenance",
      severity: "low"
    });
  });
});

function supportTriageDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.draft.use_llm",
    title: "Guest support triage",
    description: "Categorize and determine severity",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "supportRequestText", label: "supportRequestText", type: "string", required: true },
      { id: "guestName", label: "guestName", type: "string", required: true },
      { id: "loyaltyStatus", label: "loyaltyStatus", type: "string", required: true }
    ],
    outputs: [
      {
        id: "llmAnswer",
        label: "Use LLM",
        type: "object",
        required: true,
        structFields: [
          { id: "category", name: "category", type: "string", required: true },
          { id: "severity", name: "severity", type: "string", required: true }
        ]
      }
    ],
    blocks: [
      {
        id: "use-llm",
        kind: "use_llm",
        label: "Use LLM",
        inputRefs: ["supportRequestText", "guestName", "loyaltyStatus"],
        outputKey: "llmAnswer",
        prompt: "Categorize into Amenity, Maintenance, Complaint, or Front Desk. Severity is Low, Medium, High, or Critical.",
        model: "deepseek-v4-pro"
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}
