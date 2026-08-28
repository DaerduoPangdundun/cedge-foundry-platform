import { describe, expect, it, vi } from "vitest";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";
import { buildPipelineBuilderOverlayProps } from "./pipelineBuilderOverlayViewModel";
import type { PipelineNode } from "../core/pipelineTypes";

function sourceNode(id: string): PipelineNode {
  return {
    id,
    kind: "source",
    label: "Windchill WRS/OData",
    subtitle: "1 column",
    status: "ready",
    x: 0,
    y: 0,
    sourceId: "source-windchill-wrs-core",
    payload: {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData"
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

describe("pipelineBuilderOverlayViewModel", () => {
  it("defaults missing workspace state maps while building source node menus", () => {
    const props = buildPipelineBuilderOverlayProps({
      contextMenuNode: sourceNode("source:source-windchill-wrs-core"),
      i18n: { t: (key: string) => key },
      nodeContextMenu: { x: 10, y: 20 },
      nodeViewStates: undefined,
      samplingStrategies: undefined,
      syncReadModes: undefined
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    expect(props.contextMenuProps?.nodeViewState).toBeUndefined();
    expect(props.contextMenuProps?.samplingStrategy).toBe("none");
    expect(props.contextMenuProps?.syncReadMode).toBeUndefined();
  });

  it("wires output menu actions to the existing outputs and deploy panels", () => {
    const closeNodeContextMenu = vi.fn();
    const resetDeployPanelTab = vi.fn();
    const setActiveNodeId = vi.fn();
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const setSelectedSyncIds = vi.fn();
    const props = buildPipelineBuilderOverlayProps({
      closeNodeContextMenu,
      contextMenuNode: outputNode("output:windchill-parts"),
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

    props.contextMenuProps?.onAssignJobGroup?.();
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(1);
    expect(setActiveNodeId).toHaveBeenCalledWith("output:windchill-parts");
    expect(setSelectedSyncIds).toHaveBeenCalledWith(["sync-parts", "sync-bom"]);
    expect(setOutputsCollapsed).toHaveBeenCalledWith(false);
    expect(setOutputsPanelMode).toHaveBeenCalledWith("jobGroup");
    expect(resetDeployPanelTab).not.toHaveBeenCalled();

    props.contextMenuProps?.onPackaging?.();
    expect(closeNodeContextMenu).toHaveBeenCalledTimes(2);
    expect(resetDeployPanelTab).toHaveBeenCalledTimes(1);
    expect(setOutputsPanelMode).toHaveBeenLastCalledWith("deploy");
  });
});

function outputNode(id: string): PipelineNode {
  return {
    id,
    kind: "output",
    label: "Windchill parts and BOM",
    subtitle: "2 sync contracts",
    status: "ready",
    target: "platform://data-connection/windchill/parts",
    x: 0,
    y: 0,
    payload: {
      target: "platform://data-connection/windchill/parts",
      syncs: [
        { id: "sync-parts", sourceId: "source-windchill-wrs-core" },
        { id: "sync-bom", sourceId: "source-windchill-wrs-core" }
      ]
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}
