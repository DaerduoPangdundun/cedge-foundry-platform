import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CalculationDefinition, CalculationExpression } from "./calculation.js";
import { evaluateCalculation, evaluateCalculationBatch, evaluateCalculationDefinition } from "./calculation.js";

describe("calculation evaluator", () => {
  it("evaluates arithmetic, conversion, conditions, and nested inputs", () => {
    const expression: CalculationExpression = {
      kind: "operator",
      operator: "if",
      args: [{
        kind: "operator",
        operator: "greater_than",
        args: [{ kind: "input", path: "weather.windSpeed" }, { kind: "literal", value: 20 }]
      }, {
        kind: "operator",
        operator: "divide",
        args: [{
          kind: "operator",
          operator: "add",
          args: [
            { kind: "operator", operator: "to_number", args: [{ kind: "input", path: "left" }] },
            { kind: "input", path: "right" }
          ]
        }, { kind: "literal", value: 2 }]
      }, { kind: "literal", value: 0 }]
    };

    assert.deepEqual(evaluateCalculation(expression, {
      left: "8",
      right: 4,
      weather: { windSpeed: 24 }
    }), { ok: true, value: 6, problems: [] });
  });

  it("supports direction-aware calculations", () => {
    assert.deepEqual(evaluateCalculation({
      kind: "operator",
      operator: "angular_difference_degrees",
      args: [{ kind: "literal", value: 350 }, { kind: "literal", value: 10 }]
    }, {}), { ok: true, value: 20, problems: [] });
  });

  it("supports generic geographic distance and initial-bearing calculations", () => {
    const distance = evaluateCalculation({
      kind: "operator",
      operator: "great_circle_distance_meters",
      args: [
        { kind: "literal", value: 0 },
        { kind: "literal", value: 0 },
        { kind: "literal", value: 0 },
        { kind: "literal", value: 1 }
      ]
    }, {});
    assert.equal(distance.ok, true);
    assert.ok(distance.ok && Math.abs((distance.value as number) - 111_195.08) < 1);

    assert.deepEqual(evaluateCalculation({
      kind: "operator",
      operator: "initial_bearing_degrees",
      args: [
        { kind: "literal", value: 0 },
        { kind: "literal", value: 0 },
        { kind: "literal", value: 0 },
        { kind: "literal", value: 1 }
      ]
    }, {}), { ok: true, value: 90, problems: [] });

    assert.equal(evaluateCalculation({
      kind: "operator",
      operator: "great_circle_distance_meters",
      args: [
        { kind: "literal", value: 91 },
        { kind: "literal", value: 0 },
        { kind: "literal", value: 0 },
        { kind: "literal", value: 0 }
      ]
    }, {}).problems[0]?.code, "calculation_invalid_number");
  });

  it("converts compatible units inside configured expressions", () => {
    const result = evaluateCalculation({
      kind: "operator",
      operator: "convert_unit",
      args: [
        { kind: "input", path: "windSpeed" },
        { kind: "literal", value: "m/s" },
        { kind: "literal", value: "kn" }
      ]
    }, { windSpeed: 10 });
    assert.equal(result.ok, true);
    assert.ok(result.ok && Math.abs((result.value as number) - 19.4384449244) < 1e-9);
  });

  it("short-circuits conditional and boolean branches", () => {
    const invalidDivision: CalculationExpression = {
      kind: "operator",
      operator: "divide",
      args: [{ kind: "literal", value: 1 }, { kind: "literal", value: 0 }]
    };
    assert.equal(evaluateCalculation({
      kind: "operator",
      operator: "if",
      args: [{ kind: "literal", value: true }, { kind: "literal", value: 7 }, invalidDivision]
    }, {}).value, 7);
    assert.equal(evaluateCalculation({
      kind: "operator",
      operator: "or",
      args: [{ kind: "literal", value: true }, invalidDivision]
    }, {}).value, true);
  });

  it("fails closed for unsafe or invalid calculations", () => {
    assert.equal(evaluateCalculation({ kind: "input", path: "missing" }, {}).problems[0]?.code, "calculation_input_missing");
    assert.equal(evaluateCalculation({
      kind: "operator",
      operator: "divide",
      args: [{ kind: "literal", value: 1 }, { kind: "literal", value: 0 }]
    }, {}).problems[0]?.code, "calculation_division_by_zero");
    assert.equal(evaluateCalculation({ kind: "input", path: "__proto__.polluted" }, {}).problems[0]?.code, "calculation_invalid_path");
    assert.equal(evaluateCalculation({
      kind: "operator",
      operator: "sqrt",
      args: [{ kind: "literal", value: -1 }]
    }, {}).problems[0]?.code, "calculation_non_finite_result");
  });

  it("enforces definition inputs, output type, and range", () => {
    const definition: CalculationDefinition = {
      id: "risk-score",
      version: "1.0.0",
      title: "Risk score",
      inputs: [{ id: "score", type: "number", required: true }],
      output: { type: "number", minimum: 0, maximum: 100 },
      expression: { kind: "input", path: "score" }
    };

    assert.equal(evaluateCalculationDefinition(definition, {}).problems[0]?.code, "calculation_input_missing");
    assert.equal(evaluateCalculationDefinition(definition, { score: 101 }).problems[0]?.code, "calculation_output_out_of_range");
    assert.equal(evaluateCalculationDefinition(definition, { score: "50" }).problems[0]?.code, "calculation_input_type_mismatch");
    assert.equal(evaluateCalculationDefinition(definition, { score: 50 }).value, 50);
  });

  it("enforces first-class date and timestamp definition types", () => {
    const definition: CalculationDefinition = {
      id: "next-inspection",
      version: "1.0.0",
      title: "Next inspection",
      inputs: [{ id: "inspectionDate", type: "date", required: true }],
      output: { type: "date" },
      expression: {
        kind: "operator",
        operator: "date_add_days",
        args: [
          { kind: "input", path: "inspectionDate" },
          { kind: "literal", value: 7 }
        ]
      }
    };

    assert.equal(
      evaluateCalculationDefinition(definition, { inspectionDate: "2026-07-27" }).value,
      "2026-08-03"
    );
    assert.equal(
      evaluateCalculationDefinition(definition, { inspectionDate: "07/27/2026" })
        .problems[0]?.code,
      "calculation_input_type_mismatch"
    );
  });

  it("enforces declared integer-family and floating-point output types", () => {
    const definition: CalculationDefinition = {
      id: "integer-result",
      version: "1.0.0",
      title: "Integer result",
      inputs: [{ id: "value", type: "integer", required: true }],
      output: { type: "short" },
      expression: { kind: "input", path: "value" }
    };
    assert.equal(evaluateCalculationDefinition(definition, { value: 42 }).value, 42);
    assert.equal(evaluateCalculationDefinition(definition, { value: 42.5 })
      .problems[0]?.code, "calculation_input_type_mismatch");
    assert.equal(evaluateCalculationDefinition(definition, { value: 40_000 })
      .problems[0]?.code, "calculation_output_type_mismatch");
  });

  it("keeps a vessel formula in configuration rather than engine code", () => {
    const definition: CalculationDefinition = {
      id: "recommended-transit-speed",
      version: "1.0.0-demo",
      title: "Recommended transit speed",
      inputs: [
        { id: "baseSpeedKnots", type: "number", required: true, unit: "kn" },
        { id: "windSpeedKnots", type: "number", required: true, unit: "kn" },
        { id: "windDirectionDegrees", type: "number", required: true, unit: "degree" },
        { id: "courseDegrees", type: "number", required: true, unit: "degree" },
        { id: "windPenaltyFactor", type: "number", required: true }
      ],
      output: { type: "number", unit: "kn", minimum: 2, maximum: 30 },
      expression: {
        kind: "operator",
        operator: "clamp",
        args: [{
          kind: "operator",
          operator: "subtract",
          args: [
            { kind: "input", path: "baseSpeedKnots" },
            {
              kind: "operator",
              operator: "multiply",
              args: [
                { kind: "input", path: "windSpeedKnots" },
                { kind: "input", path: "windPenaltyFactor" },
                {
                  kind: "operator",
                  operator: "max",
                  args: [
                    { kind: "literal", value: 0 },
                    {
                      kind: "operator",
                      operator: "cos_degrees",
                      args: [{
                        kind: "operator",
                        operator: "angular_difference_degrees",
                        args: [
                          { kind: "input", path: "windDirectionDegrees" },
                          { kind: "input", path: "courseDegrees" }
                        ]
                      }]
                    }
                  ]
                }
              ]
            }
          ]
        }, { kind: "literal", value: 2 }, { kind: "literal", value: 30 }]
      }
    };

    const headwind = evaluateCalculationDefinition(definition, {
      baseSpeedKnots: 14,
      windSpeedKnots: 20,
      windDirectionDegrees: 90,
      courseDegrees: 90,
      windPenaltyFactor: 0.1
    });
    const tailwind = evaluateCalculationDefinition(definition, {
      baseSpeedKnots: 14,
      windSpeedKnots: 20,
      windDirectionDegrees: 270,
      courseDegrees: 90,
      windPenaltyFactor: 0.1
    });

    assert.equal(headwind.value, 12);
    assert.equal(tailwind.value, 14);
  });

  it("returns batch-independent object-keyed values for Map Function styling", () => {
    const result = evaluateCalculationBatch({
      kind: "operator",
      operator: "clamp",
      args: [
        {
          kind: "operator",
          operator: "subtract",
          args: [
            { kind: "input", path: "speed" },
            { kind: "input", path: "windPenalty" }
          ]
        },
        { kind: "literal", value: 2 },
        { kind: "literal", value: 30 }
      ]
    }, [
      { objectId: "vessel-1", inputs: { speed: 14, windPenalty: 2 } },
      { objectId: "vessel-2", inputs: { speed: 11, windPenalty: 1 } }
    ]);

    assert.equal(result.ok, true);
    assert.deepEqual({ ...result.values }, {
      "vessel-1": 12,
      "vessel-2": 10
    });
  });

  it("fails a Map calculation batch on duplicate identities or any invalid object result", () => {
    const expression: CalculationExpression = {
      kind: "operator",
      operator: "divide",
      args: [{ kind: "input", path: "value" }, { kind: "input", path: "divisor" }]
    };
    assert.equal(evaluateCalculationBatch(expression, [
      { objectId: "same", inputs: { value: 4, divisor: 2 } },
      { objectId: "same", inputs: { value: 6, divisor: 2 } }
    ]).problems[0]?.code, "calculation_duplicate_identity");
    const invalid = evaluateCalculationBatch(expression, [
      { objectId: "good", inputs: { value: 4, divisor: 2 } },
      { objectId: "bad", inputs: { value: 6, divisor: 0 } }
    ]);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.problems[0]?.objectId, "bad");
    assert.deepEqual(invalid.values, {});
  });
});
