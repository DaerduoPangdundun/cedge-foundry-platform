import { describe, expect, it } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { workflowLineageActionActivityReference } from "./WorkflowLineageActionLog";

describe("workflowLineageActionActivityReference", () => {
  it("uses the governed Action identity and project scope", () => {
    expect(workflowLineageActionActivityReference(actionNode(), "project-fallback")).toEqual({
      id: "inspect-part",
      projectId: "project-a",
      resourceId: "inspect-part-resource",
      resourceType: "action-type"
    });
  });

  it("does not query activity for unrelated or unscoped nodes", () => {
    expect(workflowLineageActionActivityReference({ ...actionNode(), kind: "source" }, "project-a")).toBeNull();
    expect(workflowLineageActionActivityReference({
      ...actionNode(),
      payload: { id: "inspect-part" }
    }, null)).toBeNull();
  });
});

function actionNode(): WorkflowLineageNode {
  return {
    id: "action-inspect-part",
    kind: "action",
    label: "Inspect Part",
    subtitle: "proposal_only",
    status: "ready",
    x: 0,
    y: 0,
    icon: "build",
    branchState: "live",
    payload: {
      id: "inspect-part",
      workflowLineageGovernance: {
        projectId: "project-a",
        resourceId: "inspect-part-resource",
        resourceType: "action-type"
      }
    },
    provenance: { sourceContract: "action_type.registry", confidence: "declared", diagnostics: [] }
  };
}
