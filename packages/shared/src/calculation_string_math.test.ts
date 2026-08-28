import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_CALCULATION_STRING_LENGTH,
  evaluateCalculation
} from "./calculation.js";
import { analyzeCalculationExpression } from "./calculation_analysis.js";
import { parseCalculationExpression } from "./calculation_parser.js";
import { validateCalculationExpression } from "./calculation_validation.js";

describe("generic calculation string and vector operators", () => {
  it("parses and evaluates deterministic string transformations", () => {
    const expression = parseCalculationExpression(
      "uppercase(trim(replaceAll(input.value, '-', ' ')))"
    );
    assert.deepEqual(evaluateCalculation(expression, {
      input: { value: "  north-east  " }
    }), {
      ok: true,
      value: "NORTH EAST",
      problems: []
    });
    assert.equal(
      evaluateCalculation(parseCalculationExpression("substring('abcdef', 2, 3)"), {}).value,
      "cde"
    );
  });

  it("supports string predicates and length with inferred output types", () => {
    const predicate = parseCalculationExpression(
      "stringStartsWith(lowercase(input.value), 'port') && stringEndsWith(input.value, 'A')"
    );
    assert.equal(evaluateCalculation(predicate, { input: { value: "Port A" } }).value, true);
    assert.equal(analyzeCalculationExpression(predicate).inferredType, "boolean");

    const length = parseCalculationExpression("stringLength(input.value)");
    assert.equal(evaluateCalculation(length, { input: { value: "abcd" } }).value, 4);
    assert.equal(analyzeCalculationExpression(length).inferredType, "number");
  });

  it("supports generic vector and angle mathematics", () => {
    assert.equal(evaluateCalculation(parseCalculationExpression("hypot(3, 4)"), {}).value, 5);
    assert.equal(evaluateCalculation(parseCalculationExpression("atan2Degrees(1, 0)"), {}).value, 90);
    assert.ok(Math.abs(
      Number(evaluateCalculation(parseCalculationExpression("degreesToRadians(180)"), {}).value)
        - Math.PI
    ) < 1e-12);
    assert.equal(evaluateCalculation(
      parseCalculationExpression("radiansToDegrees(input.angle)"),
      { input: { angle: Math.PI } }
    ).value, 180);
  });

  it("fails closed for invalid indices, empty replacement search, and oversized strings", () => {
    assert.equal(
      evaluateCalculation(parseCalculationExpression("substring('abc', -1, 2)"), {})
        .problems[0]?.code,
      "calculation_invalid_number"
    );
    assert.equal(
      evaluateCalculation(parseCalculationExpression("replaceAll('abc', '', 'x')"), {})
        .problems[0]?.code,
      "calculation_invalid_definition"
    );
    const oversized = "x".repeat(MAX_CALCULATION_STRING_LENGTH + 1);
    const expression = { kind: "literal", value: oversized } as const;
    assert.equal(
      validateCalculationExpression(expression).problems[0]?.code,
      "calculation_string_limit_exceeded"
    );
    assert.equal(
      evaluateCalculation(expression, {}).problems[0]?.code,
      "calculation_string_limit_exceeded"
    );
  });
});
