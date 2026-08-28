import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  objectLinkAggregationRequestSchema,
  objectLinkTraversalRequestSchema
} from "./object_link_request_schemas.js";

describe("object link request schemas", () => {
  it("normalizes bounded traversal and aggregation requests", () => {
    assert.deepEqual(objectLinkTraversalRequestSchema.parse({
      objectTypeId: " delivery ",
      objectId: " delivery-one ",
      linkTypeId: " supplier "
    }), {
      objectTypeId: "delivery",
      objectId: "delivery-one",
      linkTypeId: "supplier",
      direction: "outgoing",
      limit: 25
    });
    assert.deepEqual(objectLinkAggregationRequestSchema.parse({
      objectTypeId: "delivery",
      objectIds: ["one", "one", "two"],
      linkedObjectTypeId: "supplier",
      linkTypeId: "supplier"
    }).objectIds, ["one", "two"]);
  });

  it("rejects unknown fields, invalid directions, and malformed filters", () => {
    assert.equal(objectLinkTraversalRequestSchema.safeParse({
      objectTypeId: "delivery",
      objectId: "one",
      linkTypeId: "supplier",
      direction: "sideways"
    }).success, false);
    assert.equal(objectLinkAggregationRequestSchema.safeParse({
      objectTypeId: "delivery",
      objectIds: ["one"],
      linkedObjectTypeId: "supplier",
      linkTypeId: "supplier",
      filterExpression: { kind: "not-a-filter" },
      unexpected: true
    }).success, false);
  });
});
