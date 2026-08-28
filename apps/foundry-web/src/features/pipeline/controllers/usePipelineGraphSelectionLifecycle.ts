import { useEffect, type Dispatch, type SetStateAction } from "react";
import type {
  JoinConfig,
  JoinDraft,
  PipelineNode,
  PipelineOutputsPanelMode
} from "../core/pipelineTypes";

export function visiblePipelineNodeIds(nodes: PipelineNode[]): Set<string> {
  return new Set(nodes.map((node) => node.id));
}

export function nextPipelineActiveNodeId({
  activeNodeId,
  nodeIds,
  pendingRevealNodeId
}: {
  activeNodeId: string | null;
  nodeIds: Set<string>;
  pendingRevealNodeId: string | null;
}): string | null {
  if (!nodeIds.size) return null;
  if (pendingRevealNodeId && nodeIds.has(pendingRevealNodeId)) return pendingRevealNodeId;
  if (activeNodeId && nodeIds.has(activeNodeId)) return activeNodeId;
  if (activeNodeId === null) return null;
  return nodeIds.values().next().value ?? null;
}

export function nextPipelineJobGroupActiveNodeId({
  activeNodeId,
  activeNodeKind,
  activeOutputNodeId,
  outputsPanelMode
}: {
  activeNodeId: string | null;
  activeNodeKind: PipelineNode["kind"] | null;
  activeOutputNodeId: string | null;
  outputsPanelMode: PipelineOutputsPanelMode;
}): string | null {
  if (outputsPanelMode !== "jobGroup") return activeNodeId;
  if (activeNodeId && activeNodeKind === "output") return activeNodeId;
  return activeOutputNodeId;
}

export function nextPipelineJobGroupSelectedSyncIds({
  activeOutputSyncIds,
  outputsPanelMode,
  selectedSyncIds
}: {
  activeOutputSyncIds: string[];
  outputsPanelMode: PipelineOutputsPanelMode;
  selectedSyncIds: string[];
}): string[] {
  if (outputsPanelMode !== "jobGroup") return selectedSyncIds;
  if (
    selectedSyncIds.length === activeOutputSyncIds.length
    && selectedSyncIds.every((syncId, index) => syncId === activeOutputSyncIds[index])
  ) {
    return selectedSyncIds;
  }
  return activeOutputSyncIds;
}

export function pipelineJoinDraftForVisibleNodes(
  draft: JoinDraft | null,
  nodeIds: Set<string>
): JoinDraft | null {
  if (!draft || nodeIds.has(draft.leftNodeId)) return draft;
  return null;
}

export function pipelineJoinConfigForVisibleNodes(
  config: JoinConfig | null,
  nodeIds: Set<string>
): JoinConfig | null {
  if (!config || (nodeIds.has(config.leftNodeId) && nodeIds.has(config.rightNodeId))) return config;
  return null;
}

export function pipelineTransformEditorNodeForVisibleNodes(
  nodeId: string | null,
  nodeIds: Set<string>
): string | null {
  if (!nodeId || nodeIds.has(nodeId)) return nodeId;
  return null;
}

export function usePipelineGraphSelectionLifecycle({
  activeNodeId,
  graphLoading = false,
  graphNodes,
  pendingRevealNodeId,
  setActionMenuOpen,
  setActiveNodeId,
  setJoinConfig,
  setJoinDraft,
  setPendingRevealNodeId,
  setTransformEditorNodeId
}: {
  activeNodeId: string | null;
  graphLoading?: boolean;
  graphNodes: PipelineNode[];
  pendingRevealNodeId: string | null;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  setJoinDraft: Dispatch<SetStateAction<JoinDraft | null>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
}): void {
  useEffect(() => {
    if (graphLoading) return;
    const nodeIds = visiblePipelineNodeIds(graphNodes);
    const nextActiveNodeId = nextPipelineActiveNodeId({ activeNodeId, nodeIds, pendingRevealNodeId });
    if (nextActiveNodeId !== activeNodeId) setActiveNodeId(nextActiveNodeId);
    if (pendingRevealNodeId && nextActiveNodeId === pendingRevealNodeId) {
      setActionMenuOpen(true);
      setPendingRevealNodeId(null);
    }
  }, [activeNodeId, graphLoading, graphNodes, pendingRevealNodeId, setActionMenuOpen, setActiveNodeId, setPendingRevealNodeId]);

  useEffect(() => {
    if (graphLoading) return;
    const nodeIds = visiblePipelineNodeIds(graphNodes);
    setJoinDraft((current) => pipelineJoinDraftForVisibleNodes(current, nodeIds));
    setJoinConfig((current) => pipelineJoinConfigForVisibleNodes(current, nodeIds));
    setTransformEditorNodeId((current) => pipelineTransformEditorNodeForVisibleNodes(current, nodeIds));
  }, [graphLoading, graphNodes, setJoinConfig, setJoinDraft, setTransformEditorNodeId]);
}
