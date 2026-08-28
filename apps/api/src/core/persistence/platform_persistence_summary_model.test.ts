import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  emptyPlatformPersistenceSummary,
  platformPersistenceSummary
} from "./platform_persistence_summary_model.js";

describe("platform persistence summary model", () => {
  it("builds totals across all persistence usage sections", () => {
    const status = { enabled: true, backend: "postgres" as const, state: "ready" as const };
    const summary = platformPersistenceSummary({
      generatedAt: "2026-05-24T00:00:00.000Z",
      status,
      records: [
        { namespace: "default", area: "projects", recordType: "project", records: 2 },
        { namespace: "default", area: "projects", recordType: "project-resource", records: 3 }
      ],
      values: [
        { namespace: "default", area: "config", values: 4 }
      ],
      events: [
        { namespace: "default", area: "projects", eventType: "created", events: 5 }
      ],
      assetGraphs: [
        { namespace: "default", runtimeId: "runtime-1", snapshots: 6, nodes: 7, edges: 8 }
      ],
      workflowLineage: [
        {
          namespace: "default",
          runtimeId: "runtime-1",
          relationshipRows: 9,
          activeRelationships: 6,
          deletedRelationships: 3,
          removedEdgeRows: 10,
          activeRemovedEdges: 4
        }
      ],
      ontologyDefinitions: [
        { namespace: "default", status: "published", definitionType: "object-type", definitions: 11 }
      ],
      projectResources: [
        { namespace: "default", projectId: "project-a", resourceType: "runtime-logic", status: "active", resources: 14 }
      ],
      logicDrafts: [
        { namespace: "default", projectId: "project-a", status: "publish_ready", drafts: 15 }
      ],
      projectResourceFiles: [
        { namespace: "default", files: 12, bytes: 13 },
        { namespace: "sandbox", files: 1, bytes: 2 }
      ],
      schemaBaseline: ["00_reset_and_schema_status", "10_core_runtime"]
    });

    assert.equal(summary.ok, true);
    assert.deepEqual(summary.totals, {
      records: 5,
      values: 4,
      events: 5,
      schemaBaselineModules: 2,
      assetGraphSnapshots: 6,
      assetGraphNodes: 7,
      assetGraphEdges: 8,
      workflowLineageRelationshipRows: 9,
      workflowLineageRemovedEdgeRows: 10,
      ontologyDefinitions: 11,
      projectResources: 14,
      logicDrafts: 15,
      projectResourceFiles: 13,
      projectResourceFileBytes: 15
    });
    assert.equal(summary.records.length, 2);
    assert.equal(summary.projectResourceFiles.length, 2);
  });

  it("builds an empty failed summary with zero totals", () => {
    const summary = emptyPlatformPersistenceSummary(
      "2026-05-24T00:00:00.000Z",
      { enabled: true, backend: "postgres", state: "error", error: "boom" }
    );

    assert.equal(summary.ok, false);
    assert.equal(summary.status.state, "error");
    assert.equal(summary.records.length, 0);
    assert.equal(summary.projectResources.length, 0);
    assert.equal(summary.logicDrafts.length, 0);
    assert.equal(summary.projectResourceFiles.length, 0);
    assert.deepEqual(summary.totals, {
      records: 0,
      values: 0,
      events: 0,
      schemaBaselineModules: 0,
      assetGraphSnapshots: 0,
      assetGraphNodes: 0,
      assetGraphEdges: 0,
      workflowLineageRelationshipRows: 0,
      workflowLineageRemovedEdgeRows: 0,
      ontologyDefinitions: 0,
      projectResources: 0,
      logicDrafts: 0,
      projectResourceFiles: 0,
      projectResourceFileBytes: 0
    });
  });
});
