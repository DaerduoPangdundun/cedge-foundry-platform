import type { PipelineBuilderAppViewProps } from "../view/PipelineBuilderAppView";
import {
  projectIdFromWorkspaceUrl,
  workspaceHistoryStateWithProjectId,
  workspacePathWithoutProjectId
} from "../../../shared/workspace-route-state";
import {
  defaultPipelineSamplingStrategy,
  defaultPipelineSyncReadMode,
  type PipelineNode,
  type PipelineNodeViewColor,
  type PipelineSamplingStrategy,
  type PipelineSyncReadMode
} from "../core/pipelineTypes";
import { currentDataConnectionSourceHref } from "../integrations/pipelineDataConnectionNavigation";
import { pipelineOutputSyncIds } from "../graph/pipelineGraphUtils";
import { pipelineColorGroupNodeColor } from "../graph/pipelineCanvasGraphViewModel";
import { pipelineSamplingStrategyNodeId } from "../domain/pipelineSamplingStrategyModel";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";

export function buildPipelineNodeContextMenuProps({
  closeNodeContextMenu,
  contextMenuNode,
  canCopyGraphNode,
  canDuplicateGraphNode,
  canPasteGraphNode,
  collapsedColorGroups = [],
  colorGroups = [],
  copyGraphNode,
  copyNodeRid,
  duplicateGraphNode,
  beginJoinDraftFromNode,
  dataConnection,
  displayNodes = [],
  i18n,
  nodeContextMenu,
  nodeViewStates,
  onNavigate,
  openTransformEditorForNode,
  openContextMenuNode,
  openNodeRename,
  outputNodes,
  pasteGraphNode,
  removeLocalPipelineNode,
  resetDeployPanelTab,
  samplingStrategies,
  setActiveNodeId,
  setNotice,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setPreviewCollapsed,
  setPreviewTab,
  setNodeColor,
  setTransformCheckpoint,
  setSamplingStrategy,
  setSelectedSyncIds,
  setSyncReadMode,
  syncReadModes,
  setNodesHidden,
  selectedTransformNodeIds = [],
  updateCollapsedColorGroups,
  updateColorGroup
}: PipelineBuilderRuntimeViewModelArgs): PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"] {
  if (!nodeContextMenu || !contextMenuNode) return null;

  const activeContextMenuNode = contextMenuNode;
  const effectiveNodeViewStates = nodeViewStates ?? {};
  const effectiveSamplingStrategies = samplingStrategies ?? {};
  const effectiveSyncReadModes = syncReadModes ?? {};
  const outputTargetNode = pipelineContextMenuOutputTargetNode(contextMenuNode, outputNodes ?? []);
  const contextMenuColor = pipelineColorGroupNodeColor(contextMenuNode)
    ?? effectiveNodeViewStates[contextMenuNode.id]?.color;
  const storedNodeViewState = effectiveNodeViewStates[contextMenuNode.id];
  const colorGroupNodeCount = contextMenuColor
    ? displayNodes.filter((node) => effectiveNodeViewStates[node.id]?.color === contextMenuColor).length
    : 0;
  const selectedNodeIds = selectedTransformNodeIds.includes(contextMenuNode.id)
    ? selectedTransformNodeIds
    : [contextMenuNode.id];

  function openSourceInDataConnection(sourceId: string, tab: "overview" | "connectionSettings" | "exploreSource" | "editSyncs", syncId?: string) {
    const href = currentDataConnectionSourceHref(sourceId, tab, syncId);
    closeNodeContextMenu();
    if (typeof window !== "undefined") {
      const routeProjectId = projectIdFromWorkspaceUrl(href);
      window.history.pushState(
        workspaceHistoryStateWithProjectId(window.history.state, routeProjectId),
        "",
        workspacePathWithoutProjectId(href)
      );
    }
    onNavigate("dataConnection");
  }

  function contextMenuSyncSourceId(): string | null {
    if (activeContextMenuNode.kind !== "sync") return null;
    const syncId = activeContextMenuNode.syncId ?? activeContextMenuNode.id;
    const payload = activeContextMenuNode.payload;
    if (payload && typeof payload === "object" && "sourceId" in payload && typeof payload.sourceId === "string") {
      return payload.sourceId;
    }
    return dataConnection?.syncs.find((sync) => sync.id === syncId)?.sourceId ?? null;
  }

  function openNodeFromContextMenu() {
    if (activeContextMenuNode.kind === "source" && activeContextMenuNode.sourceId) {
      openSourceInDataConnection(activeContextMenuNode.sourceId as string, "overview");
      return;
    }
    const syncSourceId = contextMenuSyncSourceId();
    if (syncSourceId) {
      openSourceInDataConnection(syncSourceId, "editSyncs", activeContextMenuNode.syncId ?? activeContextMenuNode.id);
      return;
    }
    openContextMenuNode(activeContextMenuNode);
  }

  function contextMenuNodeSyncIdsForRuntimePanel(): string[] | null {
    if (activeContextMenuNode.kind !== "sync") return null;
    const syncId = activeContextMenuNode.syncId ?? activeContextMenuNode.id;
    return syncId ? [syncId] : null;
  }

  function openOutputPanel(
    mode: "outputs" | "deploy" | "jobGroup",
    targetNode = outputTargetNode,
    syncIds = pipelineOutputSyncIds(targetNode)
  ) {
    if (!targetNode) return;
    closeNodeContextMenu();
    setActiveNodeId(targetNode.id);
    setSelectedSyncIds(syncIds);
    setOutputsCollapsed(false);
    if (mode === "deploy") resetDeployPanelTab();
    setOutputsPanelMode(mode);
  }

  function setNodeSamplingStrategy(strategy: PipelineSamplingStrategy) {
    closeNodeContextMenu();
    if (!contextMenuNode) return;
    setSamplingStrategy(pipelineSamplingStrategyNodeId(contextMenuNode), strategy);
    setPreviewCollapsed(false);
    setPreviewTab("selection");
  }

  function setNodeReadMode(mode: PipelineSyncReadMode) {
    closeNodeContextMenu();
    if (!contextMenuNode) return;
    const syncId = contextMenuNode.syncId ?? contextMenuNode.id;
    const currentMode = effectiveSyncReadModes[syncId] ?? defaultPipelineSyncReadMode;
    if (currentMode === mode) return;
    setSyncReadMode(syncId, mode);
  }

  function setContextMenuNodeColor(color: PipelineNodeViewColor | null) {
    closeNodeContextMenu();
    if (!contextMenuNode) return;
    setNodeColor(contextMenuNode.id, color);
  }

  function createContextMenuColorGroup(group: {
    color: PipelineNodeViewColor;
    name: string;
  }) {
    closeNodeContextMenu();
    updateColorGroup(null, group);
    selectedNodeIds.forEach((nodeId) => setNodeColor(nodeId, group.color));
  }

  function startTransformFromContextMenu() {
    closeNodeContextMenu();
    if (!contextMenuNode) return;
    openTransformEditorForNode(contextMenuNode);
  }

  function startJoinFromContextMenu() {
    closeNodeContextMenu();
    if (!contextMenuNode) return;
    beginJoinDraftFromNode(contextMenuNode);
  }

  return {
    i18n,
    node: contextMenuNode,
    x: nodeContextMenu.x,
    y: nodeContextMenu.y,
    onClose: closeNodeContextMenu,
    onAssignJobGroup: outputTargetNode ? () => openOutputPanel(
      "jobGroup",
      outputTargetNode,
      contextMenuNodeSyncIdsForRuntimePanel() ?? pipelineOutputSyncIds(outputTargetNode)
    ) : undefined,
    onConfigureSource: contextMenuNode.kind === "source" && contextMenuNode.sourceId
      ? () => openSourceInDataConnection(contextMenuNode.sourceId as string, "connectionSettings")
      : undefined,
    onCreateColorGroup: pipelineColorGroupNodeColor(contextMenuNode)
      ? undefined
      : createContextMenuColorGroup,
    onCopy: canCopyGraphNode?.(contextMenuNode) ? () => copyGraphNode(contextMenuNode) : undefined,
    onCopyRid: () => copyNodeRid(contextMenuNode),
    onDuplicate: canDuplicateGraphNode?.(contextMenuNode) ? () => duplicateGraphNode(contextMenuNode) : undefined,
    onExploreSource: contextMenuNode.kind === "source" && contextMenuNode.sourceId
      ? () => openSourceInDataConnection(contextMenuNode.sourceId as string, "exploreSource")
      : undefined,
    onImportSyncedData: contextMenuNode.kind === "source"
      ? () => {
          closeNodeContextMenu();
          setPreviewCollapsed(false);
          setPreviewTab("selection");
          setNotice(i18n.t("pipeline.context.importSyncedDataReady"));
      }
      : undefined,
    onJoin: startJoinFromContextMenu,
    onCollapseColorGroup: contextMenuColor
      && colorGroupNodeCount >= 2
      && !collapsedColorGroups.includes(contextMenuColor)
      ? () => {
          closeNodeContextMenu();
          updateCollapsedColorGroups([...collapsedColorGroups, contextMenuColor]);
        }
      : undefined,
    onExpandColorGroup: contextMenuColor && collapsedColorGroups.includes(contextMenuColor)
      ? () => {
          closeNodeContextMenu();
          updateCollapsedColorGroups(collapsedColorGroups.filter((color) => color !== contextMenuColor));
        }
      : undefined,
    onHideSelectedNodes: pipelineColorGroupNodeColor(contextMenuNode)
      ? undefined
      : () => {
          closeNodeContextMenu();
          setNodesHidden(selectedNodeIds, true);
        },
    onHideOtherNodes: pipelineColorGroupNodeColor(contextMenuNode)
      ? undefined
      : () => {
          closeNodeContextMenu();
          const selectedNodeIdSet = new Set(selectedNodeIds);
          setNodesHidden(displayNodes.filter((node) => !selectedNodeIdSet.has(node.id)).map((node) => node.id), true);
          setNodesHidden(selectedNodeIds, false);
        },
    onOpen: openNodeFromContextMenu,
    onPackaging: outputTargetNode ? () => openOutputPanel(
      "deploy",
      outputTargetNode,
      contextMenuNodeSyncIdsForRuntimePanel() ?? pipelineOutputSyncIds(outputTargetNode)
    ) : undefined,
    onPaste: canPasteGraphNode?.() ? pasteGraphNode : undefined,
    onRemove: () => removeLocalPipelineNode(contextMenuNode.id),
    onRename: () => openNodeRename(contextMenuNode),
    onTransform: startTransformFromContextMenu,
    onSetSamplingStrategy: contextMenuNode.kind === "source" || contextMenuNode.kind === "sync"
      ? setNodeSamplingStrategy
      : undefined,
    onSetReadMode: contextMenuNode.kind === "sync" ? setNodeReadMode : undefined,
    onSetNodeColor: pipelineColorGroupNodeColor(contextMenuNode) ? undefined : setContextMenuNodeColor,
    onSetCheckpointStrategy: contextMenuNode.localTransform
      ? (strategy) => {
          closeNodeContextMenu();
          setTransformCheckpoint(contextMenuNode.id, strategy);
        }
      : undefined,
    onShowNode: effectiveNodeViewStates[contextMenuNode.id]?.hidden ? () => {
      closeNodeContextMenu();
      setNodesHidden([contextMenuNode.id], false);
    } : undefined,
    onToggleNodeHidden: undefined,
    nodeViewState: storedNodeViewState || contextMenuColor
      ? { ...storedNodeViewState, color: contextMenuColor }
      : undefined,
    colorGroups,
    samplingStrategy: (contextMenuNode.kind === "source" || contextMenuNode.kind === "sync")
      ? effectiveSamplingStrategies[pipelineSamplingStrategyNodeId(contextMenuNode)] ?? defaultPipelineSamplingStrategy
      : undefined,
    syncReadMode: contextMenuNode.kind === "sync"
      ? effectiveSyncReadModes[contextMenuNode.syncId ?? contextMenuNode.id] ?? defaultPipelineSyncReadMode
      : undefined
  };
}

export function pipelineContextMenuOutputTargetNode(
  contextMenuNode: PipelineNode | null,
  outputNodes: PipelineNode[]
): PipelineNode | null {
  if (!contextMenuNode) return null;
  if (contextMenuNode.kind === "output") return contextMenuNode;
  if (contextMenuNode.kind !== "sync") return null;
  const syncId = contextMenuNode.syncId ?? contextMenuNode.id;
  return outputNodes.find((node) => pipelineOutputSyncIds(node).includes(syncId)) ?? null;
}
