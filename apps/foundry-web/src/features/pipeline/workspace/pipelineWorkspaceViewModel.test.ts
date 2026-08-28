import { describe, expect, it } from "vitest";
import type { PipelineWorkspaceCache } from "./pipelineWorkspacePersistence";
import {
  pipelineWorkspaceCacheFromViewState,
  pipelineWorkspaceDefaultViewState,
  pipelineWorkspaceLayoutFromViewState,
  pipelineWorkspaceSnapshotFromViewState,
  pipelineWorkspaceViewStateFromCache
} from "./pipelineWorkspaceViewModel";
import type { PipelineLocalFilePreview } from "../core/pipelineTypes";

const defaultViewport = { x: 4, y: 8, zoom: 1.25 };

function emptyCache(): PipelineWorkspaceCache {
  return {
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
}

function preview(datasetName = "orders"): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: `${datasetName}.csv`,
    sizeBytes: 64,
    columns: [{ key: "order_id", label: "Order ID", type: "String" }],
    rows: [["A-1"]],
    rowCount: 1,
    datasetName
  };
}

describe("pipelineWorkspaceViewModel", () => {
  it("builds a clean default Builder view without cached local graph records", () => {
    expect(pipelineWorkspaceDefaultViewState({ viewport: defaultViewport })).toEqual({
      activeNodeId: null,
      buildSettings: {
        computeProfile: "medium",
        mode: "batch",
        nativeAcceleration: false,
        profileManagement: "fixed"
      },
      collapsedColorGroups: [],
      colorGroups: [],
      customFunctions: [],
      dataConnectionInputs: [],
      datasetOutputSettings: {},
      deployment: null,
      geotemporalSeriesSyncOutputs: [],
      joinTransforms: [],
      unionTransforms: [],
      localDeploymentStatus: "idle",
      localOutputs: [],
      mappingBlueprints: [],
      localTransforms: [],
      localUploads: [],
      nodeFolders: [],
      nodePositions: {},
      nodeViewStates: {},
      ontologyLinkOutputs: [],
      outputFolderSelected: true,
      outputsCollapsed: false,
      outputsPanelMode: "outputs",
      pipelineCoachVisible: false,
      parameters: [],
      pipelineStarted: false,
      pipelineStartMode: null,
      previewCollapsed: false,
      previewTab: "selection",
      samplingStrategies: {},
      syncReadModes: {},
      timeSeriesSyncOutputs: [],
      viewport: defaultViewport
    });
  });

  it("builds the Builder view state from sparse workspace cache defaults", () => {
    expect(pipelineWorkspaceViewStateFromCache(emptyCache(), { viewport: defaultViewport })).toEqual({
      activeNodeId: null,
      buildSettings: {
        computeProfile: "medium",
        mode: "batch",
        nativeAcceleration: false,
        profileManagement: "fixed"
      },
      collapsedColorGroups: [],
      colorGroups: [],
      customFunctions: [],
      dataConnectionInputs: [],
      datasetOutputSettings: {},
      deployment: null,
      geotemporalSeriesSyncOutputs: [],
      joinTransforms: [],
      unionTransforms: [],
      localDeploymentStatus: "idle",
      localOutputs: [],
      mappingBlueprints: [],
      localTransforms: [],
      localUploads: [],
      nodeFolders: [],
      nodePositions: {},
      nodeViewStates: {},
      ontologyLinkOutputs: [],
      outputFolderSelected: true,
      outputsCollapsed: false,
      outputsPanelMode: "outputs",
      pipelineCoachVisible: false,
      parameters: [],
      pipelineStarted: false,
      pipelineStartMode: null,
      previewCollapsed: false,
      previewTab: "selection",
      samplingStrategies: {},
      syncReadModes: {},
      timeSeriesSyncOutputs: [],
      viewport: defaultViewport
    });
  });

  it("preserves cached layout, local records, and caller-provided fallbacks", () => {
    const upload = {
      resourceId: "upload-1",
      resourceName: "Upload 1",
      uploadedAt: "2026-06-03T00:00:00.000Z",
      files: [preview()]
    };
    const output = {
      id: "local-output:upload-1",
      sourceNodeId: "local-upload:upload-1:0",
      targetName: "clean_orders",
      createdAt: "2026-06-03T00:01:00.000Z",
      preview: preview("clean_orders")
    };
    const join = {
      id: "join-1",
      label: "Join orders",
      leftNodeId: "local-upload:upload-1:0",
      rightNodeId: "local-upload:upload-1:0",
      joinType: "inner" as const,
      leftKey: "order_id",
      rightKey: "order_id",
      x: 40,
      y: 50
    };
    const cache: PipelineWorkspaceCache = {
      dataConnectionInputs: [{
        sourceId: "source-orders",
        syncIds: ["sync-orders"]
      }],
      deployment: {
        status: "succeeded",
        deployedAt: "2026-06-03T00:02:00.000Z"
      },
      layout: {
        activeNodeId: "join-1",
        coachVisible: true,
        nodePositions: { "join-1": { x: 41, y: 51 } },
        nodeViewStates: { "join-1": { color: "blue" } },
        outputFolderSelected: false,
        outputsCollapsed: true,
        outputsPanelMode: "deploy",
        pipelineStarted: true,
        pipelineStartMode: "uploadLocal",
        previewCollapsed: true,
        previewTab: "join",
        samplingStrategies: { "source-1": "firstRows" }
      },
      localUploads: [upload],
      localTransforms: [],
      localJoins: [join],
      localOutputs: [output]
    };

    const view = pipelineWorkspaceViewStateFromCache(cache, {
      localDeploymentStatus: "dirty",
      previewTab: "preview",
      viewport: defaultViewport
    });

    expect(view).toMatchObject({
      activeNodeId: "join-1",
      deployment: {
        status: "succeeded",
        deployedAt: "2026-06-03T00:02:00.000Z"
      },
      localDeploymentStatus: "dirty",
      nodePositions: { "join-1": { x: 41, y: 51 } },
      nodeViewStates: { "join-1": { color: "blue" } },
      outputFolderSelected: false,
      outputsCollapsed: true,
      outputsPanelMode: "deploy",
      pipelineCoachVisible: true,
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: true,
      previewTab: "join",
      samplingStrategies: { "source-1": "firstRows" },
      viewport: defaultViewport
    });
    expect(view.localUploads).toBe(cache.localUploads);
    expect(view.joinTransforms).toBe(cache.localJoins);
    expect(view.localOutputs).toBe(cache.localOutputs);
  });

  it("builds persisted layout and workspace snapshots from the Builder view state", () => {
    const cache: PipelineWorkspaceCache = {
      dataConnectionInputs: [{
        sourceId: "source-orders",
        syncIds: ["sync-orders"]
      }],
      deployment: {
        status: "succeeded",
        deployedAt: "2026-06-03T00:02:00.000Z"
      },
      layout: {
        activeNodeId: "local-output:upload-1",
        coachVisible: true,
        collapsedColorGroups: ["blue"],
        colorGroups: [{ color: "blue", name: "Reviewed outputs" }],
        localDeploymentStatus: "dirty",
        nodePositions: { "local-output:upload-1": { x: 75, y: 40 } },
        nodeViewStates: { "local-output:upload-1": { color: "blue", hidden: true } },
        outputFolderSelected: false,
        outputsCollapsed: false,
        outputsPanelMode: "deploy",
        pipelineStarted: true,
        pipelineStartMode: "uploadLocal",
        previewCollapsed: true,
        previewTab: "preview",
        samplingStrategies: {
          "sync-orders": "profiledRows"
        },
        syncReadModes: {
          "sync-orders": "incremental"
        },
        viewport: { x: 10, y: 12, zoom: 1.4 }
      },
      localUploads: [{
        resourceId: "upload-1",
        resourceName: "Upload 1",
        uploadedAt: "2026-06-03T00:00:00.000Z",
        files: [preview()]
      }],
      localTransforms: [],
      localJoins: [],
      localOutputs: [{
        id: "local-output:upload-1",
        sourceNodeId: "local-upload:upload-1:0",
        targetName: "clean_orders",
        createdAt: "2026-06-03T00:01:00.000Z",
        preview: preview("clean_orders")
      }]
    };
    const view = pipelineWorkspaceViewStateFromCache(cache, { viewport: defaultViewport });

    expect(pipelineWorkspaceLayoutFromViewState(view)).toEqual({
      activeNodeId: "local-output:upload-1",
      coachVisible: true,
      collapsedColorGroups: ["blue"],
      colorGroups: [{ color: "blue", name: "Reviewed outputs" }],
      localDeploymentStatus: "dirty",
      nodePositions: { "local-output:upload-1": { x: 75, y: 40 } },
      nodeViewStates: { "local-output:upload-1": { color: "blue", hidden: true } },
      outputFolderSelected: false,
      outputsCollapsed: false,
      outputsPanelMode: "deploy",
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: true,
      previewTab: "preview",
      samplingStrategies: {
        "sync-orders": "profiledRows"
      },
      syncReadModes: {
        "sync-orders": "incremental"
      },
      viewport: { x: 10, y: 12, zoom: 1.4 }
    });
    expect(pipelineWorkspaceCacheFromViewState(view)).toEqual({
      buildSettings: {
        computeProfile: "medium",
        mode: "batch",
        nativeAcceleration: false,
        profileManagement: "fixed"
      },
      customFunctions: [],
      dataConnectionInputs: cache.dataConnectionInputs,
      datasetOutputSettings: {},
      deployment: {
        status: "succeeded",
        deployedAt: "2026-06-03T00:02:00.000Z"
      },
      geotemporalSeriesSyncOutputs: [],
      layout: pipelineWorkspaceLayoutFromViewState(view),
      localUploads: cache.localUploads,
      localTransforms: cache.localTransforms,
      localJoins: cache.localJoins,
      localOutputs: cache.localOutputs,
      localUnions: [],
      mappingBlueprints: [],
      ontologyLinkOutputs: [],
      parameters: [],
      timeSeriesSyncOutputs: []
    });

    const workspace = pipelineWorkspaceSnapshotFromViewState({
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceName: "Orders pipeline",
      deploymentStatus: "succeeded",
      view
    });

    expect(workspace?.projectBinding).toEqual({
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Orders pipeline"
    });
    expect(workspace?.deployment).toEqual({
      status: "succeeded",
      deployedAt: "2026-06-03T00:02:00.000Z"
    });
    expect(workspace?.dataConnectionInputs).toEqual(cache.dataConnectionInputs);
    expect(workspace?.layout.localDeploymentStatus).toBe("succeeded");
    expect(workspace?.localUploads).toBe(cache.localUploads);
    expect(workspace?.localOutputs).toBe(cache.localOutputs);
    expect(pipelineWorkspaceSnapshotFromViewState({
      projectId: "project-1",
      resourceId: null,
      view
    })).toBeNull();
  });
});
