import { describe, expect, it } from "vitest";
import type { PlatformObjectQueryResponse } from "#shared/objects";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  workflowLineageObjectPreviewRequest,
  workflowLineageObjectPreviewTable
} from "./WorkflowLineageObjectPreviewModel";

describe("WorkflowLineageObjectPreviewModel", () => {
  it("builds a project-scoped object query only for declared object-type nodes", () => {
    expect(workflowLineageObjectPreviewRequest(objectNode(), "project-one")).toEqual({
      objectTypeId: "vessel",
      url: "/api/objects?objectTypeId=vessel&projectId=project-one&limit=12"
    });
    expect(workflowLineageObjectPreviewRequest({ ...objectNode(), kind: "source" }, "project-one")).toBeNull();
    expect(workflowLineageObjectPreviewRequest(objectNode(), null)).toBeNull();
    expect(workflowLineageObjectPreviewRequest({
      ...objectNode(),
      provenance: { sourceContract: "dataset.registry", confidence: "declared", diagnostics: [] }
    }, "project-one")).toBeNull();
  });

  it("projects authoritative object records into the existing preview-table contract", () => {
    const table = workflowLineageObjectPreviewTable(objectNode(), response(), "zh-CN");
    expect(table.columns).toEqual([
      { id: "imo", label: "IMO 编号", type: "string" },
      { id: "speed", label: "航速", type: "double" }
    ]);
    expect(table.identityColumnId).toBe("imo");
    expect(table.rows).toEqual([{ imo: "IMO-001", speed: "12.5" }]);
    expect(table.totalRows).toBe(37);
  });
});

function objectNode(): WorkflowLineageNode {
  return {
    id: "ontology-vessel",
    kind: "ontology",
    label: "Vessel",
    subtitle: "ontology object",
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    payload: {
      id: "vessel",
      primaryKey: "imo",
      properties: [
        { id: "imo", displayName: { default: "IMO", "zh-CN": "IMO 编号" }, type: "string" },
        { id: "speed", displayName: { default: "Speed", "zh-CN": "航速" }, type: "double" }
      ]
    },
    provenance: { sourceContract: "ontology.object_type", confidence: "declared", diagnostics: [] }
  };
}

function response(): PlatformObjectQueryResponse {
  return {
    ok: true,
    kind: "object_query",
    generatedAt: "2026-08-01T00:00:00.000Z",
    objectTypeId: "vessel",
    total: 37,
    items: [{
      objectTypeId: "vessel",
      objectId: "IMO-001",
      properties: { imo: "IMO-001", speed: 12.5 }
    }],
    page: { limit: 12, nextCursor: null }
  };
}
