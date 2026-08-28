import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizePlatformCollectionValue,
  stableValueIdentity
} from "./collection_values.js";

describe("platform collection values", () => {
  it("validates typed arrays and lists", () => {
    assert.deepEqual(normalizePlatformCollectionValue("array", [1, 2, 3], {
      elementType: "integer"
    }).value, [1, 2, 3]);
    assert.equal(normalizePlatformCollectionValue("list", [1, 2.5], {
      elementType: "integer"
    }).problems[0]?.code, "calculation_input_type_mismatch");
  });

  it("normalizes sets by type-stable deterministic identity", () => {
    assert.deepEqual(normalizePlatformCollectionValue("set", [
      { b: 2, a: 1 },
      { a: 1, b: 2 },
      "1",
      1
    ]).value, [
      { b: 2, a: 1 },
      "1",
      1
    ]);
    assert.notEqual(stableValueIdentity("1"), stableValueIdentity(1));
  });

  it("orders map keys and validates typed map values", () => {
    const result = normalizePlatformCollectionValue("map", {
      z: 2,
      a: 1
    }, { mapValueType: "short" });
    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.value as object), ["a", "z"]);
    assert.equal(normalizePlatformCollectionValue("map", {
      value: 40_000
    }, { mapValueType: "short" }).ok, false);
  });

  it("normalizes open and closed numeric, date, and timestamp ranges", () => {
    assert.deepEqual(normalizePlatformCollectionValue("range", {
      min: 1,
      max: 10
    }, { rangeValueType: "integer" }).value, { min: 1, max: 10 });
    assert.deepEqual(normalizePlatformCollectionValue("range", {
      min: "2026-07-27"
    }, { rangeValueType: "date" }).value, { min: "2026-07-27" });
    assert.equal(normalizePlatformCollectionValue("range", {
      min: "2026-07-28",
      max: "2026-07-27"
    }, { rangeValueType: "date" }).problems[0]?.code, "calculation_invalid_definition");
    assert.equal(normalizePlatformCollectionValue("range", {
      min: "2026-07-27T08:00:00"
    }, { rangeValueType: "timestamp" }).problems[0]?.code, "calculation_input_type_mismatch");
  });

  it("fails closed for limits and unsafe map keys", () => {
    assert.equal(normalizePlatformCollectionValue("array", [1, 2], {
      maxItems: 1
    }).problems[0]?.code, "calculation_collection_limit_exceeded");
    const unsafe = Object.create(null) as Record<string, unknown>;
    unsafe.__proto__ = "bad";
    assert.equal(normalizePlatformCollectionValue("map", unsafe)
      .problems[0]?.code, "calculation_invalid_path");
  });
});
