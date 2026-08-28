import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("memory workflow lineage persistence", () => {
  it("caps paged overlay reads at the production keyset page size", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "memory-workflow-lineage-page-test";
    const runtimeId = "runtime-1";
    const updatedAt = "2026-06-20T00:00:00.000Z";

    await persistence.writeBatch(Array.from({ length: 1002 }, (_value, index) => {
      const id = String(index).padStart(4, "0");
      return {
        kind: "workflow-lineage.relationship-state.upsert" as const,
        namespace,
        state: {
          version: 1,
          runtimeId,
          relationshipId: `relationship-${id}`,
          state: "active" as const,
          relationship: {
            id: `relationship-${id}`,
            from: `source-${id}`,
            to: `target-${id}`,
            relationType: "feeds",
            updatedAt,
            updatedBy: "tester"
          },
          updatedAt,
          updatedBy: "tester"
        }
      };
    }));
    await persistence.writeBatch(Array.from({ length: 1002 }, (_value, index) => {
      const id = String(index).padStart(4, "0");
      return {
        kind: "workflow-lineage.removed-edge-state.upsert" as const,
        namespace,
        state: {
          version: 1,
          runtimeId,
          edgeId: `edge-${id}`,
          state: "active" as const,
          updatedAt,
          updatedBy: "tester"
        }
      };
    }));

    const relationships = await persistence.workflowLineage?.listRelationshipStatesPage?.(namespace, runtimeId, {}, {
      limit: 5000
    });
    const removedEdges = await persistence.workflowLineage?.listRemovedEdgeStatesPage?.(namespace, runtimeId, {}, {
      limit: 5000
    });

    assert.equal(relationships?.states.length, 1000);
    assert.deepEqual(relationships?.nextCursor, {
      updatedAt,
      id: "relationship-0002"
    });
    assert.equal(removedEdges?.states.length, 1000);
    assert.deepEqual(removedEdges?.nextCursor, {
      updatedAt,
      id: "edge-0002"
    });
  });
});
