import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { describe, expect, it } from "vitest";
import {
  workflowLineageNodeDependencyModel,
  workflowLineageOfficialHiddenEdge
} from "./useWorkflowLineageNodeDependencies";

describe("workflowLineageNodeDependencyModel", () => {
  it("defaults official action input edges to hidden and groups them by adjacent node type", () => {
    const action = node("action", "action", "build");
    const object = node("object", "ontology", "cube");
    const workshop = node("workshop", "workshop", "applications");
    const inputEdge = edge("input", "action", "object", "action_reads_object_type");
    const appEdge = edge("app", "object", "workshop", "resource_used_by_application");

    expect(workflowLineageOfficialHiddenEdge(inputEdge)).toBe(true);
    const model = workflowLineageNodeDependencyModel(
      [action, object, workshop],
      [inputEdge, appEdge]
    );

    expect(model.visibleEdgeIds.has("input")).toBe(false);
    expect(model.visibleEdgeIds.has("app")).toBe(true);
    expect(model.groupsByNodeId.get("object")?.map((group) => ({
      count: group.count,
      direction: group.direction,
      expanded: group.expanded,
      kind: group.kind
    }))).toEqual([
      { count: 1, direction: "downstream", expanded: true, kind: "workshop" },
      { count: 1, direction: "upstream", expanded: false, kind: "action" }
    ]);
  });

  it("uses explicit edge visibility overrides to reveal and hide real graph relationships", () => {
    const action = node("action", "action", "build");
    const object = node("object", "ontology", "cube");
    const inputEdge = edge("input", "action", "object", "action_reads_object_type");

    const revealed = workflowLineageNodeDependencyModel(
      [action, object],
      [inputEdge],
      { input: true }
    );
    expect(revealed.visibleEdgeIds.has("input")).toBe(true);
    expect(revealed.groupsByNodeId.get("object")?.[0]?.expanded).toBe(true);

    const hidden = workflowLineageNodeDependencyModel(
      [action, object],
      [inputEdge],
      { input: false }
    );
    expect(hidden.visibleEdgeIds.has("input")).toBe(false);
    expect(hidden.groupsByNodeId.get("action")?.[0]?.expanded).toBe(false);
  });
});

function node(id: string, kind: WorkflowLineageNode["kind"], icon: string): WorkflowLineageNode {
  return {
    branchState: "live",
    icon,
    id,
    kind,
    label: id,
    provenance: {
      confidence: "declared",
      diagnostics: [],
      sourceContract: "test"
    },
    status: "ready",
    subtitle: "",
    x: 0,
    y: 0
  };
}

function edge(
  id: string,
  from: string,
  to: string,
  relationType: string
): WorkflowLineageEdge {
  return {
    branchState: "live",
    from,
    id,
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    },
    relationType,
    to
  };
}
