import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeCalculationExpression } from "./calculation_analysis.js";

describe("calculation expression analysis", () => {
  it("extracts deterministic dependencies, operators, complexity, and return type", () => {
    assert.deepEqual(analyzeCalculationExpression({
      kind: "operator",
      operator: "clamp",
      args: [
        {
          kind: "operator",
          operator: "subtract",
          args: [
            { kind: "input", path: "bindings.baseSpeed" },
            {
              kind: "operator",
              operator: "convert_unit",
              args: [
                { kind: "input", path: "weather.windSpeed" },
                { kind: "literal", value: "m/s" },
                { kind: "literal", value: "kn" }
              ]
            }
          ]
        },
        { kind: "literal", value: 2 },
        { kind: "literal", value: 30 }
      ]
    }), {
      inputPaths: ["bindings.baseSpeed", "weather.windSpeed"],
      operators: ["clamp", "convert_unit", "subtract"],
      nodeCount: 9,
      maxDepth: 3,
      inferredType: "number"
    });
  });

  it("infers conditional, coalesced, conversion, and mixed types", () => {
    assert.equal(analyzeCalculationExpression({
      kind: "operator",
      operator: "if",
      args: [
        { kind: "literal", value: true },
        { kind: "literal", value: "safe" },
        { kind: "literal", value: null }
      ]
    }).inferredType, "string");
    assert.equal(analyzeCalculationExpression({
      kind: "operator",
      operator: "coalesce",
      args: [
        { kind: "input", path: "value" },
        { kind: "literal", value: 0 }
      ]
    }).inferredType, "number");
    assert.equal(analyzeCalculationExpression({
      kind: "operator",
      operator: "if",
      args: [
        { kind: "literal", value: true },
        { kind: "literal", value: 1 },
        { kind: "literal", value: "one" }
      ]
    }).inferredType, "mixed");
  });

  it("infers first-class temporal operator outputs", () => {
    assert.equal(analyzeCalculationExpression({
      kind: "operator",
      operator: "date_add_days",
      args: [
        { kind: "input", path: "date" },
        { kind: "literal", value: 1 }
      ]
    }).inferredType, "date");
    assert.equal(analyzeCalculationExpression({
      kind: "operator",
      operator: "to_timestamp",
      args: [{ kind: "input", path: "date" }]
    }).inferredType, "timestamp");
    assert.equal(analyzeCalculationExpression({
      kind: "operator",
      operator: "timestamp_difference_seconds",
      args: [
        { kind: "input", path: "left" },
        { kind: "input", path: "right" }
      ]
    }).inferredType, "number");
  });
});
