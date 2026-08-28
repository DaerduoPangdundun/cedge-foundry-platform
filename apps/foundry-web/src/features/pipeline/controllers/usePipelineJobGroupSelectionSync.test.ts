import { describe, expect, it } from "vitest";
import { shouldSyncPipelineActiveNodeSelection } from "./usePipelineJobGroupSelectionSync";

describe("shouldSyncPipelineActiveNodeSelection", () => {
  const activeSelection = {
    type: "pipelineSource",
    id: "source-windchill-wrs-core",
    payload: {}
  };

  it("does not overwrite a Dataset Preview pipeline handoff with the default active graph node", () => {
    expect(shouldSyncPipelineActiveNodeSelection({
      type: "pipelineDatasetHandoff",
      id: "dataset:project-demo-3149a44b:windchill-parts",
      payload: {}
    }, activeSelection)).toBe(false);
  });

  it("does not overwrite a Contour pipeline handoff with the default active graph node", () => {
    expect(shouldSyncPipelineActiveNodeSelection({
      type: "pipelineContourHandoff",
      id: "contour:project-demo-3149a44b:parts",
      payload: {}
    }, activeSelection)).toBe(false);
  });

  it("keeps ordinary active node selection synchronization", () => {
    expect(shouldSyncPipelineActiveNodeSelection(null, activeSelection)).toBe(true);
    expect(shouldSyncPipelineActiveNodeSelection({
      type: "pipelineSync",
      id: "sync-windchill-parts-bom",
      payload: {}
    }, activeSelection)).toBe(true);
    expect(shouldSyncPipelineActiveNodeSelection(activeSelection, activeSelection)).toBe(false);
  });
});
