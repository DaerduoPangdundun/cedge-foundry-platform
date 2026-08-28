import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CalculationExpression } from "./calculation.js";
import { validateCalculationExpression } from "./calculation_validation.js";

describe("calculation static validation", () => {
  it("accepts a structurally valid expression without runtime inputs", () => {
    assert.deepEqual(validateCalculationExpression({
      kind: "operator",
      operator: "clamp",
      args: [
        { kind: "input", path: "bindings.speed" },
        { kind: "literal", value: 2 },
        { kind: "literal", value: 30 }
      ]
    }), { ok: true, problems: [] });
  });

  it("reports invalid arity, paths, literals, operators, and expression kinds", () => {
    const expression = {
      kind: "operator",
      operator: "clamp",
      args: [
        { kind: "input", path: "__proto__.speed" },
        { kind: "literal", value: Number.NaN }
      ]
    } as CalculationExpression;
    assert.deepEqual(
      validateCalculationExpression(expression).problems.map((entry) => entry.code),
      ["calculation_invalid_arity", "calculation_invalid_path", "calculation_invalid_definition"]
    );
    assert.equal(validateCalculationExpression({
      kind: "operator",
      operator: "unknown",
      args: []
    } as unknown as CalculationExpression).problems[0]?.code, "calculation_invalid_operator");
    assert.equal(validateCalculationExpression({
      kind: "unknown"
    } as unknown as CalculationExpression).problems[0]?.code, "calculation_invalid_definition");
  });

  it("enforces depth and node limits before execution", () => {
    let expression: CalculationExpression = { kind: "literal", value: 1 };
    for (let index = 0; index < 5; index += 1) {
      expression = { kind: "operator", operator: "negate", args: [expression] };
    }
    assert.equal(validateCalculationExpression(expression, { maxDepth: 2 }).problems[0]?.code, "calculation_depth_exceeded");
    assert.equal(validateCalculationExpression(expression, { maxNodes: 2 }).problems[0]?.code, "calculation_node_limit_exceeded");
  });
});
