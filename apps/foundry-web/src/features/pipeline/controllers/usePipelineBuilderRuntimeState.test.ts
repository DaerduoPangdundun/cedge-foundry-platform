import { describe, expect, it } from "vitest";
import { defaultViewport } from "../core/pipelineConstants";
import { pipelineWorkspaceDefaultViewState } from "../workspace/pipelineWorkspaceViewModel";
import {
  pipelineBuilderInitialWorkspaceView,
  pipelineDatasetHandoffSelectionKey,
  pipelineRuntimeScopedUrl
} from "./usePipelineBuilderRuntimeState";

describe("pipelineRuntimeScopedUrl", () => {
  it("keeps the pipeline resource scope for ordinary workspace requests", () => {
    expect(pipelineRuntimeScopedUrl("/api/pipeline/graph", "project-1", "pipeline-1")).toBe(
      "/api/pipeline/graph?projectId=project-1&resourceId=pipeline-1&resourceType=data-pipeline"
    );
  });

  it("uses project scope while importing a Data Connection source into Pipeline Builder", () => {
    expect(pipelineRuntimeScopedUrl("/api/pipeline/graph", "project-1", "pipeline-1", true)).toBe(
      "/api/pipeline/graph?projectId=project-1"
    );
  });
});

describe("pipelineBuilderInitialWorkspaceView", () => {
  it("uses a clean workspace for Data Connection source handoff instead of cached local nodes", () => {
    const storedWorkspaceView = {
      ...pipelineWorkspaceDefaultViewState({ viewport: defaultViewport }),
      activeNodeId: "local-upload:parts:0",
      localUploads: [{
        resourceId: "parts",
        resourceName: "Parts",
        uploadedAt: "2026-06-28T00:00:00.000Z",
        files: []
      }],
      pipelineStarted: true as const,
      pipelineStartMode: "uploadLocal" as const
    };

    const initialView = pipelineBuilderInitialWorkspaceView({
      contourHandoffView: null,
      sourceHandoffActive: true,
      storedWorkspaceView
    });

    expect(initialView.localUploads).toEqual([]);
    expect(initialView.activeNodeId).toBeNull();
    expect(initialView.pipelineStarted).toBe(false);
  });

  it("forces a resource-bound pipeline workspace out of stale welcome cache state", () => {
    const storedWorkspaceView = {
      ...pipelineWorkspaceDefaultViewState({ viewport: defaultViewport }),
      pipelineStarted: false as const,
      pipelineStartMode: "foundryData" as const,
      previewTab: "preview" as const
    };

    const initialView = pipelineBuilderInitialWorkspaceView({
      contourHandoffView: null,
      resourceWorkspaceActive: true,
      sourceHandoffActive: false,
      storedWorkspaceView
    });

    expect(initialView.pipelineStarted).toBe(true);
    expect(initialView.pipelineStartMode).toBeNull();
    expect(initialView.previewTab).toBe("preview");
  });

  it("does not reopen an unbound cached draft without a real pipeline resource", () => {
    const storedWorkspaceView = {
      ...pipelineWorkspaceDefaultViewState({ viewport: defaultViewport }),
      pipelineStarted: true as const,
      pipelineStartMode: "manualEntry" as const
    };

    const initialView = pipelineBuilderInitialWorkspaceView({
      contourHandoffView: null,
      resourceWorkspaceActive: false,
      sourceHandoffActive: false,
      storedWorkspaceView
    });

    expect(initialView.pipelineStarted).toBe(false);
    expect(initialView.pipelineStartMode).toBeNull();
  });

  it("keeps source handoff clean even if the URL also carries an old pipeline resource", () => {
    const storedWorkspaceView = {
      ...pipelineWorkspaceDefaultViewState({ viewport: defaultViewport }),
      pipelineStarted: true as const,
      pipelineStartMode: "foundryData" as const
    };

    const initialView = pipelineBuilderInitialWorkspaceView({
      contourHandoffView: null,
      resourceWorkspaceActive: true,
      sourceHandoffActive: true,
      storedWorkspaceView
    });

    expect(initialView.pipelineStarted).toBe(false);
    expect(initialView.pipelineStartMode).toBeNull();
  });
});

describe("pipelineDatasetHandoffSelectionKey", () => {
  it("tracks both Dataset Preview and Contour pipeline handoffs", () => {
    expect(pipelineDatasetHandoffSelectionKey({
      type: "pipelineDatasetHandoff",
      id: "dataset:project:parts",
      payload: {}
    })).toBe("pipelineDatasetHandoff:dataset:project:parts");
    expect(pipelineDatasetHandoffSelectionKey({
      type: "pipelineContourHandoff",
      id: "contour:project:parts",
      payload: {}
    })).toBe("pipelineContourHandoff:contour:project:parts");
  });

  it("ignores ordinary selections", () => {
    expect(pipelineDatasetHandoffSelectionKey(null)).toBeNull();
    expect(pipelineDatasetHandoffSelectionKey({
      type: "projectfile",
      id: "file-1",
      payload: {}
    })).toBeNull();
  });
});
