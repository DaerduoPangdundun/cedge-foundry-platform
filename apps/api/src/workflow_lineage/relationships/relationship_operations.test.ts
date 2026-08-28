import assert from "node:assert/strict";
import { test } from "node:test";
import { relationshipStateOperations } from "./relationship_operations.js";

test("workflow lineage mutations emit only changed normalized rows", () => {
  const relationships = {
    relationships: Array.from({ length: 10_000 }, (_, index) => ({
      id: `relationship-${index}`,
      from: `source-${index}`,
      to: `target-${index}`,
      relationType: "feeds",
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBy: "tester"
    })),
    removedEdgeIds: Array.from({ length: 10_000 }, (_, index) => `removed-${index}`),
    updatedAt: "2026-08-09T00:00:00.000Z",
    updatedBy: "tester"
  };

  const operations = relationshipStateOperations(
    "runtime-1",
    relationships,
    "workflow-lineage.relationship.upserted",
    "tester",
    { relationship: { id: "relationship-5000" } }
  );

  assert.equal(operations.length, 2);
  assert.deepEqual(operations.map((operation) => operation.kind), [
    "workflow-lineage.relationship-state.upsert",
    "workflow-lineage.removed-edge-state.upsert"
  ]);
});

test("workflow lineage generated-edge deletion emits one removed-edge row", () => {
  const operations = relationshipStateOperations(
    "runtime-1",
    {
      relationships: [],
      removedEdgeIds: ["generated-edge"],
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBy: "tester"
    },
    "workflow-lineage.relationship.deleted",
    "tester",
    {
      relationshipId: "generated-edge",
      relationshipExisted: false,
      generatedEdgeRemoved: true
    }
  );

  assert.equal(operations.length, 1);
  assert.equal(operations[0]?.kind, "workflow-lineage.removed-edge-state.upsert");
});
