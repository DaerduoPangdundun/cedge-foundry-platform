import { afterEach, describe, expect, it, vi } from "vitest";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import {
  pipelineDeploymentStatusAfterLocalChange,
  pipelineWorkspaceCacheFromRemote,
  pipelineWorkspaceFromInput,
  pipelineWorkspaceLayoutFromInput,
  pipelineWorkspaceSnapshotFromInput,
  readPipelineWorkspaceCache,
  writePipelineWorkspaceCache
} from "./pipelineWorkspacePersistence";
import type { PipelineLocalFilePreview } from "../core/pipelineTypes";

function stubLocalStorage() {
  const items = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
      clear: () => items.clear()
    }
  });
  return items;
}

const preview: PipelineLocalFilePreview = {
  kind: "tabular",
  fileName: "orders.csv",
  sizeBytes: 64,
  columns: [{ key: "order_id", label: "Order ID", type: "String" }],
  rows: [["A-1"]],
  rowCount: 1,
  datasetName: "orders"
};

describe("pipelineWorkspacePersistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds layout and workspace state from current UI state", () => {
    const layout = pipelineWorkspaceLayoutFromInput({
      activeNodeId: "node-1",
      localDeploymentStatus: "dirty",
      nodePositions: { "node-1": { x: 20, y: 30 } },
      nodeViewStates: { "node-1": { color: "purple", hidden: true } },
      nodeFolders: [{ id: "folder-1", name: "Inputs", nodeIds: ["node-1"] }],
      collapsedColorGroups: ["purple"],
      colorGroups: [{ color: "purple", name: "Critical inputs" }],
      outputFolderSelected: true,
      outputsCollapsed: false,
      outputsPanelMode: "parameters",
      pipelineCoachVisible: false,
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: true,
      previewTab: "preview",
      samplingStrategies: {
        "sync-1": "firstRows"
      },
      syncReadModes: {
        "sync-1": "incremental"
      },
      viewport: { x: 1, y: 2, zoom: 1.2 }
    });

    expect(layout).toEqual({
      activeNodeId: "node-1",
      localDeploymentStatus: "dirty",
      nodePositions: { "node-1": { x: 20, y: 30 } },
      nodeViewStates: { "node-1": { color: "purple", hidden: true } },
      nodeFolders: [{ id: "folder-1", name: "Inputs", nodeIds: ["node-1"] }],
      collapsedColorGroups: ["purple"],
      colorGroups: [{ color: "purple", name: "Critical inputs" }],
      outputFolderSelected: true,
      outputsCollapsed: false,
      outputsPanelMode: "parameters",
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: true,
      previewTab: "preview",
      samplingStrategies: {
        "sync-1": "firstRows"
      },
      syncReadModes: {
        "sync-1": "incremental"
      },
      viewport: { x: 1, y: 2, zoom: 1.2 }
    });

    const workspace = pipelineWorkspaceFromInput({
      dataConnectionInputs: [{
        sourceId: "source-weather",
        syncIds: ["sync-wind-speed"]
      }],
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceName: "Orders pipeline",
      layout,
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      mappingBlueprints: [{
        id: "mapping-blueprint:pipeline-1:weather",
        name: "Weather",
        importedAt: "2026-07-21T00:00:00.000Z",
        sourceJson: "{}",
        inputSourceIds: ["source-weather"],
        outputNames: ["weather-output"],
        targetObjectTypeId: "WeatherObservation",
        maxObservationAgeMinutes: 30,
        status: "prepared"
      }],
      deploymentStatus: "dirty"
    });

    expect(workspace?.projectBinding).toEqual({
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Orders pipeline"
    });
    expect(workspace?.deployment).toEqual({ status: "dirty" });
    expect(workspace?.dataConnectionInputs).toEqual([{
      sourceId: "source-weather",
      syncIds: ["sync-wind-speed"]
    }]);
    expect(workspace?.mappingBlueprints?.[0]?.targetObjectTypeId).toBe("WeatherObservation");
    expect(pipelineWorkspaceFromInput({
      projectId: "project-1",
      resourceId: null,
      layout,
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      deploymentStatus: "dirty"
    })).toBeNull();
    expect(pipelineWorkspaceSnapshotFromInput({
      activeNodeId: "node-1",
      deploymentStatus: "dirty",
      localDeploymentStatus: "dirty",
      localJoins: [],
      localOutputs: [],
      localTransforms: [],
      localUploads: [],
      nodePositions: { "node-1": { x: 20, y: 30 } },
      nodeViewStates: { "node-1": { color: "purple", hidden: true } },
      nodeFolders: [{ id: "folder-1", name: "Inputs", nodeIds: ["node-1"] }],
      collapsedColorGroups: ["purple"],
      colorGroups: [{ color: "purple", name: "Critical inputs" }],
      outputFolderSelected: true,
      outputsCollapsed: false,
      outputsPanelMode: "parameters",
      pipelineCoachVisible: false,
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: true,
      previewTab: "preview",
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceName: "Orders pipeline",
      samplingStrategies: {
        "sync-1": "firstRows"
      },
      syncReadModes: {
        "sync-1": "incremental"
      },
      viewport: { x: 1, y: 2, zoom: 1.2 }
    })?.layout).toEqual(layout);
  });

  it("maps remote deployment state into the cached layout", () => {
    const workspace: PipelineWorkspaceState = {
      version: 1,
      projectBinding: {
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline"
      },
      layout: {
        pipelineStarted: true
      },
      dataConnectionInputs: [{
        sourceId: "source-weather",
        syncIds: ["sync-wind-speed"]
      }],
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      deployment: {
        status: "succeeded"
      }
    };

    expect(pipelineWorkspaceCacheFromRemote(workspace).layout.localDeploymentStatus).toBe("succeeded");
    expect(pipelineWorkspaceCacheFromRemote(workspace).dataConnectionInputs).toEqual(workspace.dataConnectionInputs);
    expect(pipelineWorkspaceCacheFromRemote({
      ...workspace,
      layout: {
        ...workspace.layout,
        localDeploymentStatus: "dirty"
      }
    }).layout.localDeploymentStatus).toBe("dirty");
    expect(pipelineDeploymentStatusAfterLocalChange("succeeded")).toBe("dirty");
    expect(pipelineDeploymentStatusAfterLocalChange("running")).toBe("running");
  });

  it("keeps browser-local pipeline cache limited to layout state", () => {
    stubLocalStorage();

    writePipelineWorkspaceCache("pipeline-cache", {
      layout: {
        activeNodeId: "local-upload:upload-1:0",
        localDeploymentStatus: "idle",
        pipelineStarted: true,
        previewTab: "selection",
        syncReadModes: {
          "sync-good": "snapshot",
          "sync-bad": "replace" as never
        },
        samplingStrategies: {
          "source-good": "profiledRows",
          "source-bad": "fullScan" as never
        },
        nodeViewStates: {
          "node-good": { color: "purple", hidden: true },
          "node-bad": { color: "red" as never }
        },
        colorGroups: [
          { color: "purple", name: "Critical inputs" },
          { color: "purple", name: "Duplicate color" },
          { color: "orange", name: "   " }
        ],
        viewport: { x: 5, y: 6, zoom: 1.1 }
      },
      localUploads: [{
        resourceId: "upload-1",
        resourceName: "Upload 1",
        uploadedAt: "2026-06-02T00:00:00.000Z",
        files: [preview]
      }],
      localTransforms: [],
      localJoins: [{
        id: "join-1",
        label: "Joined orders",
        leftNodeId: "local-upload:upload-1:0",
        rightNodeId: "local-upload:upload-1:0",
        joinType: "inner",
        leftKey: "order_id",
        rightKey: "order_id",
        x: 40,
        y: 50
      }],
      localOutputs: [{
        id: "local-output:join-1",
        sourceNodeId: "join-1",
        targetName: "joined_orders",
        createdAt: "2026-06-02T00:00:00.000Z",
        preview
      }]
    });

    const cache = readPipelineWorkspaceCache("pipeline-cache");

    expect(cache.layout).toEqual({
      activeNodeId: "local-upload:upload-1:0",
      localDeploymentStatus: "idle",
      pipelineStarted: true,
      previewTab: "selection",
      syncReadModes: {
        "sync-good": "snapshot"
      },
      samplingStrategies: {
        "source-good": "profiledRows"
      },
      nodeViewStates: {
        "node-good": { color: "purple", hidden: true }
      },
      colorGroups: [{ color: "purple", name: "Critical inputs" }],
      viewport: { x: 5, y: 6, zoom: 1.1 }
    });
    expect(cache.localUploads).toEqual([]);
    expect(cache.localTransforms).toEqual([]);
    expect(cache.localJoins).toEqual([]);
    expect(cache.localOutputs).toEqual([]);
  });
});
