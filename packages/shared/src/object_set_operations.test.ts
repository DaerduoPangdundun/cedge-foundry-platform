import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateObjectSetOperation } from "./object_set_operations.js";

describe("ObjectSet operations", () => {
  const first = [
    { objectTypeId: "Asset", objectId: "A", properties: { rank: 1 } },
    { objectTypeId: "Asset", objectId: "B", properties: { rank: 2 } }
  ];
  const second = [
    { objectTypeId: "Asset", objectId: "B", properties: { rank: 20 } },
    { objectTypeId: "Asset", objectId: "C", properties: { rank: 3 } }
  ];
  const definition = {
    id: "asset-sets",
    identityPath: "objectId",
    objectTypePath: "objectTypeId"
  } as const;

  it("unions sets in stable source order and preserves the first object representation", () => {
    const result = evaluateObjectSetOperation({
      ...definition,
      operation: "union"
    }, [first, second]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.records.map((record) => record.objectId), ["A", "B", "C"]);
    assert.deepEqual(result.records[1]?.properties, { rank: 2 });
  });

  it("intersects and subtracts by configured Ontology object identity", () => {
    const intersection = evaluateObjectSetOperation({
      ...definition,
      operation: "intersect"
    }, [first, second]);
    assert.deepEqual(intersection.records.map((record) => record.objectId), ["B"]);

    const subtraction = evaluateObjectSetOperation({
      ...definition,
      operation: "subtract"
    }, [first, second]);
    assert.deepEqual(subtraction.records.map((record) => record.objectId), ["A"]);
  });

  it("fails closed for duplicate identities, mixed object types, unsafe paths, and limits", () => {
    assert.equal(evaluateObjectSetOperation({
      ...definition,
      operation: "union"
    }, [first, [first[0]!]]).ok, true);
    assert.equal(evaluateObjectSetOperation({
      ...definition,
      operation: "union"
    }, [[first[0]!, first[0]!]]).problems[0]?.code, "calculation_duplicate_identity");
    assert.equal(evaluateObjectSetOperation({
      ...definition,
      operation: "union"
    }, [first, [{ objectTypeId: "Vehicle", objectId: "V" }]])
      .problems[0]?.code, "calculation_input_type_mismatch");
    assert.equal(evaluateObjectSetOperation({
      ...definition,
      identityPath: "__proto__.id",
      operation: "union"
    }, [first]).problems[0]?.code, "calculation_invalid_path");
    assert.equal(evaluateObjectSetOperation({
      ...definition,
      operation: "union"
    }, [first], { maxItems: 1 }).problems[0]?.code, "calculation_collection_limit_exceeded");
  });
});
