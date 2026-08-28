import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateCalculationJoin,
  validateCalculationJoinDefinition
} from "./calculation_join.js";

describe("calculation join", () => {
  it("performs a deterministic many-to-one inner join", () => {
    const result = evaluateCalculationJoin(definition("inner", "many_to_one"), [
      { id: "v-1", zone: "east" },
      { id: "v-2", zone: "west" },
      { id: "v-3", zone: "east" }
    ], [
      { zone: "east", wind: 12 },
      { zone: "west", wind: 8 }
    ]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.rows, [
      { vessel: { id: "v-1", zone: "east" }, weather: { zone: "east", wind: 12 } },
      { vessel: { id: "v-2", zone: "west" }, weather: { zone: "west", wind: 8 } },
      { vessel: { id: "v-3", zone: "east" }, weather: { zone: "east", wind: 12 } }
    ]);
  });

  it("preserves unmatched left rows as explicit null values", () => {
    const result = evaluateCalculationJoin(definition("left", "many_to_one"), [
      { id: "v-1", zone: "east" },
      { id: "v-2", zone: "unknown" }
    ], [{ zone: "east", wind: 12 }]);
    assert.deepEqual(result.rows, [
      { vessel: { id: "v-1", zone: "east" }, weather: { zone: "east", wind: 12 } },
      { vessel: { id: "v-2", zone: "unknown" }, weather: null }
    ]);
  });

  it("supports one-to-many expansion with stable source order", () => {
    const result = evaluateCalculationJoin(definition("inner", "one_to_many"), [
      { id: "port-1", zone: "east" }
    ], [
      { zone: "east", station: "a" },
      { zone: "east", station: "b" }
    ]);
    assert.deepEqual(result.rows, [
      { vessel: { id: "port-1", zone: "east" }, weather: { zone: "east", station: "a" } },
      { vessel: { id: "port-1", zone: "east" }, weather: { zone: "east", station: "b" } }
    ]);
  });

  it("fails closed on cardinality violations and missing keys", () => {
    assert.equal(evaluateCalculationJoin(definition("inner", "many_to_one"), [
      { zone: "east" }
    ], [
      { zone: "east", station: "a" },
      { zone: "east", station: "b" }
    ]).problems[0]?.code, "calculation_duplicate_identity");
    assert.equal(evaluateCalculationJoin(definition("inner", "many_to_one"), [
      { id: "missing-zone" }
    ], []).problems[0]?.code, "calculation_input_missing");
  });

  it("validates paths, aliases, and output limits", () => {
    assert.equal(validateCalculationJoinDefinition({
      ...definition("left", "many_to_one"),
      rightAlias: "__proto__"
    })[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationJoin(definition("inner", "one_to_many"), [
      { zone: "east" }
    ], [
      { zone: "east", station: "a" },
      { zone: "east", station: "b" }
    ], { maxOutputItems: 1 }).problems[0]?.code, "calculation_collection_limit_exceeded");
  });
});

function definition(
  joinType: "inner" | "left",
  cardinality: "one_to_one" | "many_to_one" | "one_to_many"
) {
  return {
    id: "vessel-weather",
    joinType,
    cardinality,
    leftKeyPath: "zone",
    rightKeyPath: "zone",
    leftAlias: "vessel",
    rightAlias: "weather"
  } as const;
}
