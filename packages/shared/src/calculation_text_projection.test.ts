import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateCalculationTextProjection,
  validateCalculationTextProjectionDefinition
} from "./calculation_text_projection.js";

describe("calculation text projection", () => {
  it("projects configured record paths without domain-specific runtime knowledge", () => {
    const result = evaluateCalculationTextProjection({
      id: "search-context",
      itemSourcePaths: ["matches", "resultPreview.matches"],
      itemTextPaths: ["text", "snippet", "properties.Description"],
      headers: [{ label: "Query", valuePath: "queryText" }],
      maxItems: 2
    }, {
      queryText: "safe harbour",
      matches: [
        { text: "Alpha" },
        { properties: { Description: "Bravo" } },
        { text: "Charlie" }
      ]
    });

    assert.deepEqual(result, {
      ok: true,
      value: "Query: safe harbour\nAlpha\nBravo",
      itemCount: 2,
      problems: []
    });
  });

  it("supports tool response envelopes through definition paths", () => {
    const result = evaluateCalculationTextProjection({
      id: "evidence-context",
      itemSourcePaths: ["resultPreview.matches"],
      itemTextPaths: ["snippet", "extractedText"]
    }, {
      resultPreview: {
        matches: [
          { snippet: "Hold short." },
          { extractedText: "Verify runway." }
        ]
      }
    });

    assert.equal(result.ok, true);
    assert.equal(result.value, "Hold short.\nVerify runway.");
  });

  it("rejects unsafe configured paths", () => {
    const problems = validateCalculationTextProjectionDefinition({
      id: "unsafe",
      itemSourcePaths: ["matches.__proto__"],
      itemTextPaths: []
    });

    assert.deepEqual(problems.map((entry) => entry.expressionPath), [
      "$.itemSourcePaths[0]",
      "$.itemTextPaths"
    ]);
  });
});
