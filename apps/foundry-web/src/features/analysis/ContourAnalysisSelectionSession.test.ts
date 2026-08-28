import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformProjectResourceRecord, Selection } from "../../shared/types";
import { datasetPreviewPipelineHandoffSelection } from "../pipeline/integrations/pipelineContourHandoff";
import {
  CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY,
  PIPELINE_DATASET_HANDOFF_SELECTION_STORAGE_KEY,
  contourAnalysisSessionSelection,
  rememberContourAnalysisSelection,
  rememberWorkspaceSectionSelection,
  restoreContourAnalysisSelectionForSection,
  restoreWorkspaceSelectionForSection
} from "./ContourAnalysisSelectionSession";

let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("window", {
    sessionStorage: {
      clear: () => storage.clear(),
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
      setItem: (key: string, value: string) => storage.set(key, value)
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ContourAnalysisSelectionSession", () => {
  it("restores a saved Contour analysis selection only for the analysis section", () => {
    const selection = contourAnalysisSessionSelection({
      analysisResource,
      requestedAt: "2026-06-30T05:39:00.000Z",
      resource: dataset,
      source: "contour-autosave"
    });

    rememberContourAnalysisSelection(selection);

    expect(restoreContourAnalysisSelectionForSection("analysis")).toEqual(selection);
    expect(restoreContourAnalysisSelectionForSection("files")).toBeNull();
  });

  it("clears the cached Contour selection when another selection is chosen", () => {
    rememberContourAnalysisSelection(contourAnalysisSessionSelection({ resource: dataset }));

    rememberContourAnalysisSelection({
      type: "projectfile",
      id: "file-1",
      payload: { resourceId: "file-1" }
    });

    expect(window.sessionStorage.getItem(CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY)).toBeNull();
  });

  it("ignores corrupted or non-Contour session payloads", () => {
    window.sessionStorage.setItem(CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY, "{bad json");
    expect(restoreContourAnalysisSelectionForSection("analysis")).toBeNull();

    window.sessionStorage.setItem(CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY, JSON.stringify({
      type: "projectfile",
      id: "file-1",
      payload: {}
    } satisfies Selection));
    expect(restoreContourAnalysisSelectionForSection("analysis")).toBeNull();
  });

  it("restores a saved Dataset Preview pipeline handoff only for the pipeline section", () => {
    const selection = datasetPreviewPipelineHandoffSelection({
      source: "dataset-preview",
      createdAt: "2026-07-06T08:17:00.000Z",
      dataConnectionSourceId: "source-windchill-wrs-core",
      datasetName: "Windchill Parts",
      datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
      location: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
      projectId: "project-demo-3149a44b",
      resourceType: "Dataset",
      sourceResourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
      sourceTitle: "Windchill Parts",
      table: {
        columns: [{ id: "Name", label: "Name", type: "string" }],
        rows: [{ Name: "WCAI Robotics Platform" }],
        totalRows: 25
      }
    });

    rememberWorkspaceSectionSelection(selection);

    expect(restoreWorkspaceSelectionForSection("pipeline")).toEqual(selection);
    expect(restoreWorkspaceSelectionForSection("analysis")).toBeNull();
    expect(restoreWorkspaceSelectionForSection("files")).toBeNull();
  });

  it("clears the cached Dataset Preview pipeline handoff when another selection is chosen", () => {
    rememberWorkspaceSectionSelection(datasetPreviewPipelineHandoffSelection({
      source: "dataset-preview",
      createdAt: "2026-07-06T08:17:00.000Z",
      datasetName: "Windchill Parts",
      projectId: "project-demo-3149a44b",
      sourceResourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
      sourceTitle: "Windchill Parts",
      table: {
        columns: [{ id: "Name", label: "Name", type: "string" }],
        rows: [{ Name: "WCAI Robotics Platform" }],
        totalRows: 25
      }
    }));

    rememberWorkspaceSectionSelection({
      type: "projectfile",
      id: "file-1",
      payload: { resourceId: "file-1" }
    });

    expect(window.sessionStorage.getItem(PIPELINE_DATASET_HANDOFF_SELECTION_STORAGE_KEY)).toBeNull();
  });
});

const dataset: PlatformProjectResourceRecord = {
  createdAt: "2026-06-30T05:00:00.000Z",
  createdBy: "platform-admin",
  fileCount: 1,
  icon: "database",
  kind: "file",
  metadata: {},
  name: "hauntology_houses",
  projectId: "official-demo-project",
  resourceId: "dataset-1",
  resourceType: "upload-files",
  section: "analysis",
  status: "active",
  tags: [],
  updatedAt: "2026-06-30T05:00:00.000Z",
  updatedBy: "platform-admin"
};

const analysisResource: PlatformProjectResourceRecord = {
  ...dataset,
  kind: "workspace",
  metadata: {
    requestedAt: "2026-06-30T05:01:00.000Z",
    sourceDatasetProjectId: "official-demo-project",
    sourceDatasetResourceId: "dataset-1"
  },
  name: "New Analysis - 2026-06-30 03:50:41",
  resourceId: "analysis-1",
  resourceType: "runtime-analysis",
  updatedAt: "2026-06-30T05:39:00.000Z"
};
