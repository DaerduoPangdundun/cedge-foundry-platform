// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";
import {
  buildPipelineNodeContextMenuProps,
  pipelineContextMenuOutputTargetNode
} from "./pipelineNodeContextMenuRuntime";
import type { PipelineNode } from "../core/pipelineTypes";

describe("pipelineNodeContextMenuRuntime", () => {
  it("keeps source menu actions bound to data connection navigation and selection preview", () => {
    const closeNodeContextMenu = vi.fn();
    const onNavigate = vi.fn();
    const setNotice = vi.fn();
    const setPreviewCollapsed = vi.fn();
    const setPreviewTab = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: sourceNode(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      onNavigate,
      samplingStrategies: {},
      setNotice,
      setPreviewCollapsed,
      setPreviewTab,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onImportSyncedData?.();
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(1);
    expect(setPreviewCollapsed).toHaveBeenCalledWith(false);
    expect(setPreviewTab).toHaveBeenCalledWith("selection");
    expect(setNotice).toHaveBeenCalledWith("pipeline.context.importSyncedDataReady");
    expect(props?.onConfigureSource).toBeTypeOf("function");
    expect(props?.onExploreSource).toBeTypeOf("function");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("binds sync read mode and sampling to the sync contract id", () => {
    const closeNodeContextMenu = vi.fn();
    const setSamplingStrategy = vi.fn();
    const setSyncReadMode = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: syncNode(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      samplingStrategies: {},
      setSamplingStrategy,
      setSyncReadMode,
      setPreviewCollapsed: vi.fn(),
      setPreviewTab: vi.fn(),
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    expect(props?.syncReadMode).toBe("snapshot");
    expect(props?.samplingStrategy).toBe("none");
    props?.onSetReadMode?.("incremental");
    expect(setSyncReadMode).toHaveBeenCalledWith("sync-parts", "incremental");
    props?.onSetSamplingStrategy?.("firstRows");
    expect(setSamplingStrategy).toHaveBeenCalledWith("sync-parts", "firstRows");
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
  });

  it("opens source and sync nodes through clean Data Connection deep-link navigation", () => {
    window.history.replaceState(null, "", "/foundry/?section=pipeline&projectId=p1&resourceId=r1&resourceType=data-pipeline&resourceName=Orders");
    const pushState = vi.spyOn(window.history, "pushState");
    const closeNodeContextMenu = vi.fn();
    const onNavigate = vi.fn();
    const openContextMenuNode = vi.fn();
    const sourceProps = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: sourceNode(),
      dataConnection: dataConnectionRegistry(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      onNavigate,
      openContextMenuNode,
      samplingStrategies: {},
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);
    sourceProps?.onOpen?.();

    const syncProps = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: syncNode(),
      dataConnection: dataConnectionRegistry(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      onNavigate,
      openContextMenuNode,
      samplingStrategies: {},
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);
    syncProps?.onOpen?.();

    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
    expect(onNavigate).toHaveBeenCalledTimes(2);
    expect(onNavigate).toHaveBeenNthCalledWith(1, "dataConnection");
    expect(onNavigate).toHaveBeenNthCalledWith(2, "dataConnection");
    expect(pushState).toHaveBeenNthCalledWith(
      1,
      { foundryProjectId: "p1" },
      "",
      "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=overview"
    );
    expect(pushState).toHaveBeenNthCalledWith(
      2,
      { foundryProjectId: "p1" },
      "",
      "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-parts"
    );
    expect(openContextMenuNode).not.toHaveBeenCalled();
    pushState.mockRestore();
  });

  it("opens source configuration on the Data Connection settings tab", () => {
    window.history.replaceState(null, "", "/foundry/?section=pipeline&projectId=p1&resourceId=r1&resourceType=data-pipeline&resourceName=Orders");
    const pushState = vi.spyOn(window.history, "pushState");
    const closeNodeContextMenu = vi.fn();
    const onNavigate = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: sourceNode(),
      dataConnection: dataConnectionRegistry(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      onNavigate,
      samplingStrategies: {},
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onConfigureSource?.();

    expect(closeNodeContextMenu).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("dataConnection");
    expect(pushState).toHaveBeenCalledWith(
      { foundryProjectId: "p1" },
      "",
      "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=connectionSettings"
    );
    pushState.mockRestore();
  });

  it("does not rewrite a sync read mode when the selected option is already active", () => {
    const setSyncReadMode = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu: vi.fn(),
      contextMenuNode: syncNode(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      samplingStrategies: {},
      setSyncReadMode,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onSetReadMode?.("snapshot");
    expect(setSyncReadMode).not.toHaveBeenCalled();
  });

  it("binds official node actions to transform and join workflows", () => {
    const beginJoinDraftFromNode = vi.fn();
    const closeNodeContextMenu = vi.fn();
    const openTransformEditorForNode = vi.fn();
    const node = syncNode();
    const props = buildPipelineNodeContextMenuProps({
      beginJoinDraftFromNode,
      closeNodeContextMenu,
      contextMenuNode: node,
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      openTransformEditorForNode,
      samplingStrategies: {},
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onTransform?.();
    expect(openTransformEditorForNode).toHaveBeenCalledWith(node);
    props?.onJoin?.();
    expect(beginJoinDraftFromNode).toHaveBeenCalledWith(node);
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
  });

  it("binds graph clipboard actions only when their capabilities are available", () => {
    const copyGraphNode = vi.fn();
    const duplicateGraphNode = vi.fn();
    const pasteGraphNode = vi.fn();
    const node = {
      ...sourceNode(),
      id: "local-upload:resource-one:0",
      localPreview: {}
    } as PipelineNode;
    const props = buildPipelineNodeContextMenuProps({
      canCopyGraphNode: () => true,
      canDuplicateGraphNode: () => true,
      canPasteGraphNode: () => true,
      closeNodeContextMenu: vi.fn(),
      contextMenuNode: node,
      copyGraphNode,
      duplicateGraphNode,
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      pasteGraphNode,
      samplingStrategies: {},
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onCopy?.();
    props?.onDuplicate?.();
    props?.onPaste?.();

    expect(copyGraphNode).toHaveBeenCalledWith(node);
    expect(duplicateGraphNode).toHaveBeenCalledWith(node);
    expect(pasteGraphNode).toHaveBeenCalledTimes(1);
  });

  it("sets and clears node view colors explicitly", () => {
    const closeNodeContextMenu = vi.fn();
    const setNodeColor = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: syncNode(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      samplingStrategies: {},
      setNodeColor,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onSetNodeColor?.("orange");
    expect(setNodeColor).toHaveBeenCalledWith("sync:sync-parts", "orange");
    props?.onSetNodeColor?.(null);
    expect(setNodeColor).toHaveBeenCalledWith("sync:sync-parts", null);
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
  });

  it("creates a named color group and assigns every selected node", () => {
    const first = syncNode();
    const second = { ...syncNode(), id: "sync:second" };
    const closeNodeContextMenu = vi.fn();
    const setNodeColor = vi.fn();
    const updateColorGroup = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      colorGroups: [],
      contextMenuNode: first,
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      samplingStrategies: {},
      selectedTransformNodeIds: [first.id, second.id],
      setNodeColor,
      syncReadModes: {},
      updateColorGroup
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onCreateColorGroup?.({
      color: "blue",
      name: "Selected inputs"
    });

    expect(updateColorGroup).toHaveBeenCalledWith(null, {
      color: "blue",
      name: "Selected inputs"
    });
    expect(setNodeColor).toHaveBeenNthCalledWith(1, first.id, "blue");
    expect(setNodeColor).toHaveBeenNthCalledWith(2, second.id, "blue");
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(1);
  });

  it("collapses and expands color groups from the node context menu", () => {
    const first = syncNode();
    const second = { ...syncNode(), id: "sync:second" };
    const updateCollapsedColorGroups = vi.fn();
    const common = {
      closeNodeContextMenu: vi.fn(),
      collapsedColorGroups: [],
      displayNodes: [first, second],
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {
        [first.id]: { color: "blue" },
        [second.id]: { color: "blue" }
      },
      samplingStrategies: {},
      syncReadModes: {},
      updateCollapsedColorGroups
    } as unknown as PipelineBuilderRuntimeViewModelArgs;
    const collapseProps = buildPipelineNodeContextMenuProps({
      ...common,
      contextMenuNode: first
    });

    collapseProps?.onCollapseColorGroup?.();
    expect(updateCollapsedColorGroups).toHaveBeenCalledWith(["blue"]);

    const collapsedGroup = {
      ...first,
      id: "color-group:blue",
      provenance: {
        confidence: "derived",
        sourceContract: "pipeline_color_group_view"
      }
    } as PipelineNode;
    const expandProps = buildPipelineNodeContextMenuProps({
      ...common,
      collapsedColorGroups: ["blue"],
      contextMenuNode: collapsedGroup
    });

    expandProps?.onExpandColorGroup?.();
    expect(updateCollapsedColorGroups).toHaveBeenLastCalledWith([]);
  });

  it("hides the selected nodes or all other nodes from the official submenu", () => {
    const first = syncNode();
    const second = { ...syncNode(), id: "sync:second" };
    const third = { ...syncNode(), id: "sync:third" };
    const setNodesHidden = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu: vi.fn(),
      contextMenuNode: first,
      displayNodes: [first, second, third],
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      samplingStrategies: {},
      selectedTransformNodeIds: [first.id, second.id],
      setNodesHidden,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onHideSelectedNodes?.();
    expect(setNodesHidden).toHaveBeenCalledWith([first.id, second.id], true);

    setNodesHidden.mockClear();
    props?.onHideOtherNodes?.();
    expect(setNodesHidden).toHaveBeenNthCalledWith(1, [third.id], true);
    expect(setNodesHidden).toHaveBeenNthCalledWith(2, [first.id, second.id], false);
  });

  it("persists checkpoint strategy changes for local transforms", () => {
    const closeNodeContextMenu = vi.fn();
    const setTransformCheckpoint = vi.fn();
    const transform = {
      ...syncNode(),
      id: "local-transform:checkpoint",
      localTransform: {
        sourceNodeId: "sync:source",
        steps: [],
        checkpoint: { strategy: "shortTermDisk" }
      }
    } as PipelineNode;
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: transform,
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      samplingStrategies: {},
      setTransformCheckpoint,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onSetCheckpointStrategy?.("outputData");
    props?.onSetCheckpointStrategy?.(null);

    expect(setTransformCheckpoint).toHaveBeenNthCalledWith(
      1,
      "local-transform:checkpoint",
      "outputData"
    );
    expect(setTransformCheckpoint).toHaveBeenNthCalledWith(
      2,
      "local-transform:checkpoint",
      null
    );
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
  });

  it("opens output runtime panels with the output sync contracts selected", () => {
    const closeNodeContextMenu = vi.fn();
    const setActiveNodeId = vi.fn();
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const setSelectedSyncIds = vi.fn();
    const resetDeployPanelTab = vi.fn();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: outputNode(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      resetDeployPanelTab,
      samplingStrategies: {},
      setActiveNodeId,
      setOutputsCollapsed,
      setOutputsPanelMode,
      setSelectedSyncIds,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props?.onAssignJobGroup?.();
    expect(setActiveNodeId).toHaveBeenCalledWith("output:windchill-parts");
    expect(setSelectedSyncIds).toHaveBeenCalledWith(["sync-parts", "sync-bom"]);
    expect(setOutputsCollapsed).toHaveBeenCalledWith(false);
    expect(setOutputsPanelMode).toHaveBeenCalledWith("jobGroup");
    expect(resetDeployPanelTab).not.toHaveBeenCalled();

    props?.onPackaging?.();
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
    expect(resetDeployPanelTab).toHaveBeenCalledTimes(1);
    expect(setOutputsPanelMode).toHaveBeenLastCalledWith("deploy");
  });

  it("opens output runtime panels from sync nodes with only that sync contract selected", () => {
    const closeNodeContextMenu = vi.fn();
    const setActiveNodeId = vi.fn();
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const setSelectedSyncIds = vi.fn();
    const resetDeployPanelTab = vi.fn();
    const output = outputNode();
    const sync = syncNode();
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu,
      contextMenuNode: sync,
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      outputNodes: [output],
      resetDeployPanelTab,
      samplingStrategies: {},
      setActiveNodeId,
      setOutputsCollapsed,
      setOutputsPanelMode,
      setSelectedSyncIds,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    expect(pipelineContextMenuOutputTargetNode(sync, [output])?.id).toBe("output:windchill-parts");

    props?.onAssignJobGroup?.();
    expect(setActiveNodeId).toHaveBeenCalledWith("output:windchill-parts");
    expect(setSelectedSyncIds).toHaveBeenCalledWith(["sync-parts"]);
    expect(setOutputsCollapsed).toHaveBeenCalledWith(false);
    expect(setOutputsPanelMode).toHaveBeenCalledWith("jobGroup");
    expect(resetDeployPanelTab).not.toHaveBeenCalled();

    props?.onPackaging?.();
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
    expect(setSelectedSyncIds).toHaveBeenLastCalledWith(["sync-parts"]);
    expect(resetDeployPanelTab).toHaveBeenCalledTimes(1);
    expect(setOutputsPanelMode).toHaveBeenLastCalledWith("deploy");
  });

  it("keeps output runtime panels unavailable for sync nodes without downstream outputs", () => {
    const props = buildPipelineNodeContextMenuProps({
      closeNodeContextMenu: vi.fn(),
      contextMenuNode: syncNode(),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: {},
      outputNodes: [],
      samplingStrategies: {},
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    expect(props?.onAssignJobGroup).toBeUndefined();
    expect(props?.onPackaging).toBeUndefined();
  });
});

function sourceNode(): PipelineNode {
  return {
    id: "source:source-windchill-wrs-core",
    kind: "source",
    label: "Windchill WRS/OData",
    sourceId: "source-windchill-wrs-core"
  } as PipelineNode;
}

function syncNode(): PipelineNode {
  return {
    id: "sync:sync-parts",
    kind: "sync",
    label: "Windchill parts and BOM",
    syncId: "sync-parts"
  } as PipelineNode;
}

function outputNode(): PipelineNode {
  return {
    id: "output:windchill-parts",
    kind: "output",
    label: "Windchill parts and BOM",
    payload: {
      syncs: [
        { id: "sync-parts", sourceId: "source-windchill-wrs-core" },
        { id: "sync-bom", sourceId: "source-windchill-wrs-core" }
      ]
    }
  } as PipelineNode;
}

function dataConnectionRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-01-01T00:00:00.000Z",
    root: "/",
    version: "test",
    configuration: {
      configured: true,
      mode: "test",
      root: "/",
      files: [],
      validation: { warnings: [] }
    },
    governance: {
      credentialStorage: "",
      writebackPolicy: "",
      audit: []
    },
    summary: {
      sources: 1,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0
    },
    gaps: [],
    sourceTypes: [],
    sources: [{
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      kind: "local_store",
      status: "ready",
      runtime: "local_store",
      system: "Windchill",
      description: "",
      owner: "",
      authMode: "none",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-parts"],
      agentIds: [],
      webhookIds: [],
      health: { configured: true, diagnostics: [] }
    }],
    syncs: [{
      id: "sync-parts",
      sourceId: "source-windchill-wrs-core",
      name: "Windchill parts and BOM",
      mode: "batch",
      status: "ready",
      target: "ontology/windchill_parts",
      description: "",
      schedule: "",
      tools: [],
      blockers: []
    }],
    agents: [],
    webhooks: []
  } as unknown as DataConnectionRegistryResponse;
}
