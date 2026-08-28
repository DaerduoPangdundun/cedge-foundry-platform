import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "#shared/logic";
import {
  coerceLlmOutput,
  expectedOutputStructFields,
  outputTextSummary
} from "./platform_logic_output_model.js";

describe("platform logic output model", () => {
  it("normalizes configured struct fields", () => {
    const output: LogicParameterDefinition = {
      id: "llmAnswer",
      label: "LLM Answer",
      type: "object",
      required: true,
      structFields: [
        { id: " category ", name: " ", type: "string", required: true },
        { id: "severityRank", name: " severity ", type: "number", required: true },
        { id: " ", name: "ignored", type: "string" }
      ]
    };

    assert.deepEqual(expectedOutputStructFields(output), [
      { id: "category", name: "category", type: "string", required: true },
      { id: "severityRank", name: "severity", type: "number", required: true }
    ]);
  });

  it("parses fenced JSON and coerces struct field values", () => {
    const result = coerceLlmOutput(
      [
        "```json",
        JSON.stringify({
          category: "Maintenance",
          severityRank: "3",
          urgent: "true",
          evidence: "raw evidence",
          matches: [{ id: "a" }]
        }),
        "```"
      ].join("\n"),
      block("llmAnswer"),
      definition([
        {
          id: "llmAnswer",
          label: "LLM Answer",
          type: "object",
          required: true,
          structFields: [
            { id: "category", name: "category", type: "string", required: true },
            { id: "severityRank", name: "severity", type: "number", required: true },
            { id: "urgent", name: "urgent", type: "boolean", required: true },
            { id: "evidence", name: "evidence", type: "object", required: true },
            { id: "matches", name: "matches", type: "object_set", required: true },
            { id: "ignored", name: "ignored", type: "void" }
          ]
        }
      ])
    );

    assert.deepEqual(result, {
      category: "Maintenance",
      severity: 3,
      urgent: true,
      evidence: { value: "raw evidence" },
      matches: [{ id: "a" }],
      ignored: null
    });
  });

  it("falls back predictably for invalid structured output", () => {
    const result = coerceLlmOutput("not-json", block("llmAnswer"), definition([
      {
        id: "llmAnswer",
        label: "LLM Answer",
        type: "object",
        required: true,
        structFields: [
          { id: "category", name: "category", type: "string", required: true },
          { id: "rank", name: "rank", type: "number", required: true },
          { id: "reviewed", name: "reviewed", type: "boolean", required: true },
          { id: "items", name: "items", type: "object_set", required: true }
        ]
      }
    ]));

    assert.deepEqual(result, {
      category: "",
      rank: 0,
      reviewed: false,
      items: []
    });
  });

  it("coerces primitive and collection outputs by declared type", () => {
    assert.equal(coerceLlmOutput("42", block("count"), definition([
      { id: "count", label: "Count", type: "number", required: true }
    ])), 42);
    assert.equal(coerceLlmOutput("false", block("accepted"), definition([
      { id: "accepted", label: "Accepted", type: "boolean", required: true }
    ])), false);
    assert.deepEqual(coerceLlmOutput("[{\"id\":\"a\"}]", block("matches"), definition([
      { id: "matches", label: "Matches", type: "object_set", required: true }
    ])), [{ id: "a" }]);
  });

  it("summarizes output previews consistently", () => {
    assert.equal(outputTextSummary({ text: "Already concise" }), "Already concise");
    assert.equal(outputTextSummary([{ id: "a" }, { id: "b" }]), "2 items");
  });
});

function block(outputKey: string): LogicBlockDefinition {
  return {
    id: "use-llm",
    kind: "use_llm",
    label: "Use LLM",
    outputKey
  };
}

function definition(outputs: LogicParameterDefinition[]): LogicFunctionDefinition {
  return {
    id: "logic.test",
    title: "Test Logic",
    description: "Test logic",
    version: "0.1.0",
    status: "draft",
    inputs: [],
    outputs,
    blocks: [],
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
    updatedAt: "2026-05-26T00:00:00.000Z"
  };
}
