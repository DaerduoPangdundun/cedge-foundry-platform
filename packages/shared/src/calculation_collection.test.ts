import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateCalculationCollection,
  validateCalculationCollectionDefinition
} from "./calculation_collection.js";

describe("calculation collection", () => {
  it("concatenates and validates typed list output", () => {
    const result = evaluateCalculationCollection({
      id: "merge-speed-samples",
      operation: "concat",
      outputType: "list",
      elementType: "double"
    }, [[1, 2], [3.5]]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, [1, 2, 3.5]);
  });

  it("deduplicates and evaluates deterministic set algebra", () => {
    assert.deepEqual(evaluateCalculationCollection({
      id: "shared",
      operation: "set_intersect",
      outputType: "set"
    }, [[{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]]).value, [{ id: "b" }]);
    assert.deepEqual(evaluateCalculationCollection({
      id: "remaining",
      operation: "set_subtract",
      outputType: "set"
    }, [[1, 2, 2, 3], [2]]).value, [1, 3]);
  });

  it("sorts, slices, and extracts map values without mutating inputs", () => {
    const source = [3, 1, 2];
    assert.deepEqual(evaluateCalculationCollection({
      id: "ordered",
      operation: "sort",
      direction: "ascending",
      outputType: "list",
      elementType: "integer"
    }, [source]).value, [1, 2, 3]);
    assert.deepEqual(source, [3, 1, 2]);
    assert.deepEqual(evaluateCalculationCollection({
      id: "page",
      operation: "slice",
      start: 1,
      end: 3,
      outputType: "array"
    }, [[0, 1, 2, 3]]).value, [1, 2]);
    assert.deepEqual(evaluateCalculationCollection({
      id: "values",
      operation: "map_values",
      outputType: "list"
    }, [{ z: 2, a: 1 }]).value, [1, 2]);
  });

  it("checks typed open and closed ranges", () => {
    assert.equal(evaluateCalculationCollection({
      id: "within",
      operation: "range_contains",
      outputType: "boolean",
      rangeValueType: "integer"
    }, [{ min: 5, max: 10 }, 7]).value, true);
    assert.equal(evaluateCalculationCollection({
      id: "outside",
      operation: "range_contains",
      outputType: "boolean",
      rangeValueType: "date"
    }, [{ min: "2026-07-27" }, "2026-07-26"]).value, false);
  });

  it("fails closed for invalid definitions and limits", () => {
    assert.equal(validateCalculationCollectionDefinition({
      id: "bad",
      operation: "range_contains",
      outputType: "boolean"
    })[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationCollection({
      id: "too-many",
      operation: "concat",
      outputType: "list"
    }, [[1], [2]], { maxItems: 1 }).problems[0]?.code, "calculation_collection_limit_exceeded");
  });
});
