import { describe, expect, it } from "vitest";
import {
  contourPipelineHandoffSelection,
  contourPipelineWorkspaceViewStateFromSelection,
  datasetPreviewPipelineHandoffSelection,
  pipelineDatasetWorkspaceViewStateFromSelection
} from "./pipelineContourHandoff";

describe("pipelineContourHandoff", () => {
  it("initializes Pipeline Builder from a Contour projected table selection", () => {
    const selection = contourPipelineHandoffSelection({
      source: "contour-analysis",
      createdAt: "2026-06-15T04:30:00.000Z",
      datasetName: "parts result",
      projectId: "project-1",
      sourceResourceId: "parts-csv",
      sourceTitle: "Untitled Multi-Column Editor Board",
      table: {
        columns: [
          { id: "part_id", label: "part_id", type: "string" },
          { id: "eq_id", label: "eq_id", type: "string" },
          { id: "part_cost", label: "part_cost", type: "double" }
        ],
        rows: [
          { part_id: "P-100", eq_id: "EQ-1", part_cost: "12.50" }
        ],
        totalRows: 3428
      }
    });

    const state = contourPipelineWorkspaceViewStateFromSelection(selection);

    expect(state).toMatchObject({
      activeNodeId: "local-upload:contour-result:parts-csv:parts-result:0",
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: false
    });
    expect(state?.localUploads[0]).toMatchObject({
      resourceId: "contour-result:parts-csv:parts-result",
      resourceName: "Untitled Multi-Column Editor Board"
    });
    expect(state?.localUploads[0]?.files[0]).toMatchObject({
      datasetName: "parts result",
      rowCount: 3428,
      rows: [["P-100", "EQ-1", "12.50"]]
    });
    expect(state?.localUploads[0]?.files[0]?.columns.map((column) => column.key)).toEqual([
      "part_id",
      "eq_id",
      "part_cost"
    ]);
  });

  it("ignores unrelated selections", () => {
    expect(contourPipelineWorkspaceViewStateFromSelection(null)).toBeNull();
    expect(contourPipelineWorkspaceViewStateFromSelection({ type: "projectfile", id: "x", payload: {} })).toBeNull();
  });

  it("initializes Pipeline Builder from a Dataset Preview Foundry dataset selection", () => {
    const selection = datasetPreviewPipelineHandoffSelection({
      source: "dataset-preview",
      createdAt: "2026-07-06T08:17:00.000Z",
      dataConnectionSourceId: "source-windchill-wrs-core",
      dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
      datasetName: "Windchill Parts",
      datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
      location: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
      projectId: "project-1",
      resourceType: "Dataset",
      sourceResourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
      sourceTitle: "Windchill Parts",
      table: {
        columns: [
          { id: "Name", label: "Name", type: "string" },
          { id: "Number", label: "Number", type: "string" }
        ],
        rows: [
          { Name: "WCAI Robotics Platform", Number: "WCAI-LIVE-20260614182835" }
        ],
        totalRows: 25
      }
    });

    const state = pipelineDatasetWorkspaceViewStateFromSelection(selection);

    expect(state).toMatchObject({
      activeNodeId: "local-upload:foundry-dataset:windchill_wrs_core_entityset_prodmgmt_parts:windchill-parts:0",
      pipelineStarted: true,
      previewCollapsed: false,
      previewTab: "selection"
    });
    expect(state?.localUploads[0]).toMatchObject({
      resourceId: "foundry-dataset:windchill_wrs_core_entityset_prodmgmt_parts:windchill-parts",
      resourceName: "Windchill Parts",
      sourceDataset: {
        datasetId: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
        name: "Windchill Parts",
        path: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
        projectId: "project-1",
        resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
        resourceType: "Dataset",
        sourceId: "source-windchill-wrs-core"
      }
    });
    expect(state?.localUploads[0]?.files[0]).toMatchObject({
      datasetName: "Windchill Parts",
      rowCount: 25,
      rows: [["WCAI Robotics Platform", "WCAI-LIVE-20260614182835"]]
    });
  });
});
