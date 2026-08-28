import { describe, expect, it } from "vitest";
import { workflowLineageWorkshopLandingGraphSelection } from "./useWorkflowLineageHomeNavigation";

describe("workflowLineageWorkshopLandingGraphSelection", () => {
  it("opens a Workshop application with its directly governed backing resources", () => {
    const response = lineageResponse();
    expect(workflowLineageWorkshopLandingGraphSelection(response, "readiness app")).toEqual({
      hiddenNodeIds: ["object-port-call", "unrelated"],
      workshopNodeId: "workshop-readiness-app"
    });
  });

  it("keeps Workshop quick-start isolated from unrelated saved graph members", () => {
    const response = lineageResponse();
    response.settings.graph = {
      version: 4,
      colorMode: "nodeType",
      dependencyScope: "direct",
      filter: "all",
      leftCollapsed: false,
      nodePositions: {},
      previewCollapsed: false,
      rightCollapsed: false,
      selectedNodeIds: [],
      memberNodeIds: ["unrelated"],
      viewport: { x: 0, y: 0, zoom: 1 }
    };
    expect(workflowLineageWorkshopLandingGraphSelection(response, "readiness app")?.hiddenNodeIds)
      .toEqual(["object-port-call", "unrelated"]);
  });
});

function lineageResponse(): any {
  return {
    settings: { workflowName: "Test", updatedAt: "2026-08-01T00:00:00.000Z" },
    nodes: [
      { id: "object-port-call", kind: "ontology" },
      { id: "action-review", kind: "action" },
      { id: "workshop-readiness-app", kind: "workshop" },
      { id: "unrelated", kind: "source" }
    ],
    edges: [
      { from: "object-port-call", to: "action-review" },
      { from: "action-review", to: "workshop-readiness-app" }
    ]
  };
}
