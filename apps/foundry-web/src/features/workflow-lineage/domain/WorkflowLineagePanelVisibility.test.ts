import { describe, expect, it } from "vitest";
import { workflowLineagePanelVisibility } from "./WorkflowLineagePanelVisibility";

describe("workflowLineagePanelVisibility", () => {
  it("keeps Selection details closed until a node is selected", () => {
    expect(workflowLineagePanelVisibility({
      leftCollapsed: false,
      presentationMode: false,
      previewCollapsed: true
    })).toEqual({ detailsPanelOpen: false, workshopPanelOpen: false });
  });

  it("opens Selection details for a selected graph node", () => {
    expect(workflowLineagePanelVisibility({
      leftCollapsed: false,
      presentationMode: false,
      previewCollapsed: true,
      selectedNodeKind: "ontology"
    })).toEqual({ detailsPanelOpen: true, workshopPanelOpen: false });
  });

  it("gives the Workshop panel priority over Selection details", () => {
    expect(workflowLineagePanelVisibility({
      leftCollapsed: false,
      presentationMode: false,
      previewCollapsed: false,
      selectedNodeKind: "workshop"
    })).toEqual({ detailsPanelOpen: false, workshopPanelOpen: true });
  });

  it("keeps the Workshop preview open while Selection details follows a backing node", () => {
    expect(workflowLineagePanelVisibility({
      leftCollapsed: false,
      presentationMode: false,
      previewCollapsed: false,
      selectedNodeKind: "ontology",
      workshopPreviewAvailable: true
    })).toEqual({ detailsPanelOpen: true, workshopPanelOpen: true });
  });

  it("omits side panels while a presentation frame is active", () => {
    expect(workflowLineagePanelVisibility({
      leftCollapsed: false,
      presentationMode: true,
      previewCollapsed: false,
      selectedNodeKind: "workshop"
    })).toEqual({ detailsPanelOpen: false, workshopPanelOpen: false });
  });
});
