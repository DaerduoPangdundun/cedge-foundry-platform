import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentOutputContract } from "#shared/agents";
import {
  platformAgentOutputResponseFormat,
  renderPlatformAgentStructuredOutput,
  validatePlatformAgentStructuredOutput
} from "./platform_agent_output_contract.js";

const contract: PlatformAgentOutputContract = {
  mode: "structured",
  answerField: "answer",
  displayFields: ["reviewStatus"],
  fields: [
    { name: "answer", type: "string", required: true },
    { name: "reviewStatus", type: "string", required: true, enum: ["review_required", "approved"] },
    { name: "citations", type: "string_array", required: true, minItems: 1 }
  ]
};

describe("platform Agent structured output contract", () => {
  it("accepts a complete object and renders governed display fields", () => {
    const result = validatePlatformAgentStructuredOutput(JSON.stringify({
      answer: "Two CAD entities require review.",
      reviewStatus: "review_required",
      citations: ["cad-summary:one"]
    }), contract);
    assert.equal(result.ok, true);
    assert.match(renderPlatformAgentStructuredOutput(result.value ?? {}, contract), /reviewStatus: review_required/);
  });

  it("builds a strict provider JSON schema and accepts one prose-wrapped JSON object", () => {
    assert.deepEqual(platformAgentOutputResponseFormat(contract), {
      type: "json_schema",
      json_schema: {
        name: "platform_agent_output",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["answer", "reviewStatus", "citations"],
          properties: {
            answer: { type: "string" },
            reviewStatus: { type: "string", enum: ["review_required", "approved"] },
            citations: { type: "array", items: { type: "string" }, minItems: 1 }
          }
        }
      }
    });
    const result = validatePlatformAgentStructuredOutput(`Here is the requested object:\n\n\`\`\`json\n${JSON.stringify({
      answer: "Two CAD entities require review.",
      reviewStatus: "review_required",
      citations: ["cad-summary:one"]
    })}\n\`\`\``, contract);
    assert.equal(result.ok, true, result.errors.join(" "));
  });

  it("rejects ambiguous prose containing multiple JSON objects", () => {
    const result = validatePlatformAgentStructuredOutput(
      '{"answer":"one","reviewStatus":"review_required","citations":["one"]}\n' +
      '{"answer":"two","reviewStatus":"review_required","citations":["two"]}',
      contract
    );
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /multiple JSON objects/u);
  });

  it("rejects missing, invalid, and undeclared fields without filling defaults", () => {
    const result = validatePlatformAgentStructuredOutput(JSON.stringify({
      answer: "Review required.",
      reviewStatus: "invented",
      extra: true
    }), contract);
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /Unexpected field 'extra'/);
    assert.match(result.errors.join(" "), /Missing required field 'citations'/);
    assert.match(result.errors.join(" "), /must be one of/);
    assert.equal(result.value?.citations, undefined);
  });
});
