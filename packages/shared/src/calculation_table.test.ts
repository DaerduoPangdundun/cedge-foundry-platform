import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCalculationTable, type CalculationTableDefinition } from "./calculation_table.js";

describe("calculation table projection", () => {
  const definition: CalculationTableDefinition = {
    id: "vessel-speed-projection",
    filter: {
      kind: "operator",
      operator: "greater_than_or_equal",
      args: [
        { kind: "input", path: "row.tonnage" },
        { kind: "input", path: "parameters.minimumTonnage" }
      ]
    },
    fields: [
      { id: "vesselId", expression: { kind: "input", path: "row.vesselId" } },
      {
        id: "recommendedSpeed",
        expression: {
          kind: "operator",
          operator: "clamp",
          args: [
            {
              kind: "operator",
              operator: "subtract",
              args: [
                { kind: "input", path: "row.baseSpeed" },
                { kind: "input", path: "row.windPenalty" }
              ]
            },
            { kind: "literal", value: 2 },
            { kind: "literal", value: 30 }
          ]
        }
      }
    ],
    sort: [{
      expression: { kind: "input", path: "row.tonnage" },
      direction: "descending"
    }],
    limit: 2
  };

  it("filters, projects, sorts, and limits object records deterministically", () => {
    const result = evaluateCalculationTable(definition, [
      { vesselId: "a", tonnage: 8_000, baseSpeed: 13, windPenalty: 1 },
      { vesselId: "b", tonnage: 15_000, baseSpeed: 14, windPenalty: 2 },
      { vesselId: "c", tonnage: 12_000, baseSpeed: 11, windPenalty: 1 },
      { vesselId: "d", tonnage: 18_000, baseSpeed: 16, windPenalty: 3 }
    ], { minimumTonnage: 10_000 });

    assert.equal(result.ok, true);
    assert.deepEqual(result.rows.map((row) => ({ ...row })), [
      { vesselId: "d", recommendedSpeed: 13 },
      { vesselId: "b", recommendedSpeed: 12 }
    ]);
  });

  it("preserves source order when sort values are equal", () => {
    const result = evaluateCalculationTable({
      id: "stable",
      fields: [{ id: "id", expression: { kind: "input", path: "row.id" } }],
      sort: [{ expression: { kind: "input", path: "row.rank" }, direction: "ascending" }]
    }, [
      { id: "first", rank: 1 },
      { id: "second", rank: 1 }
    ]);
    assert.deepEqual(result.rows.map((row) => row.id), ["first", "second"]);
  });

  it("keeps explicit null placement independent of sort direction", () => {
    const result = evaluateCalculationTable({
      id: "nulls-first-descending",
      fields: [{ id: "id", expression: { kind: "input", path: "row.id" } }],
      sort: [{
        expression: { kind: "input", path: "row.rank", defaultValue: null },
        direction: "descending",
        nulls: "first"
      }]
    }, [
      { id: "low", rank: 1 },
      { id: "missing" },
      { id: "high", rank: 3 }
    ]);

    assert.deepEqual(result.rows.map((row) => row.id), ["missing", "high", "low"]);
  });

  it("fails invalid definitions and row calculations before returning partial output", () => {
    assert.equal(evaluateCalculationTable({
      id: "invalid",
      fields: [{ id: "__proto__", expression: { kind: "literal", value: 1 } }]
    }, []).problems[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationTable(definition, [{
      vesselId: "bad",
      tonnage: 12_000,
      baseSpeed: "not-a-number",
      windPenalty: 1
    }], { minimumTonnage: 10_000 }).problems[0]?.code, "calculation_invalid_number");
    assert.equal(evaluateCalculationTable(definition, [], {}, {
      maxInputItems: 1
    }).ok, true);
    assert.equal(evaluateCalculationTable(definition, [{}, {}], {}, {
      maxInputItems: 1
    }).problems[0]?.code, "calculation_collection_limit_exceeded");
  });
});
