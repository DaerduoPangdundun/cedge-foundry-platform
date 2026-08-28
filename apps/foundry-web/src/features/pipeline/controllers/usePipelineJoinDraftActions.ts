import { useCallback, type Dispatch, type SetStateAction } from "react";
import { joinPayload } from "../graph/pipelineGraphUtils";
import type {
  JoinConfig,
  JoinDraft,
  JoinTransform,
  PipelineNode
} from "../core/pipelineTypes";
import {
  pipelineCanConfigureJoinNode,
  pipelineJoinConfigFromNodes,
  pipelineJoinConfigFromTransform,
  swappedPipelineJoinConfig
} from "./pipelineJoinControllerModel";

export function usePipelineJoinDraftActions({
  defaultJoinLabel,
  joinUnavailableNotice,
  joinLeftNode,
  joinRightNode,
  onNotice,
  setActionMenuOpen,
  setActiveNodeId,
  setAppliedJoinConfigId,
  setJoinConfig,
  setJoinDraft,
  setTransformEditorNodeId
}: {
  defaultJoinLabel: () => string;
  joinUnavailableNotice: string;
  joinLeftNode: PipelineNode | null;
  joinRightNode: PipelineNode | null;
  onNotice: (notice: string | null) => void;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setAppliedJoinConfigId: Dispatch<SetStateAction<string | null>>;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  setJoinDraft: Dispatch<SetStateAction<JoinDraft | null>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
}) {
  const clearJoinState = useCallback(() => {
    setJoinDraft(null);
    setJoinConfig(null);
    setAppliedJoinConfigId(null);
  }, [setAppliedJoinConfigId, setJoinConfig, setJoinDraft]);

  const cancelJoinConfig = useCallback(() => {
    setJoinConfig(null);
    setAppliedJoinConfigId(null);
  }, [setAppliedJoinConfigId, setJoinConfig]);

  const openJoinConfig = useCallback((leftNode: PipelineNode, rightNode: PipelineNode): boolean => {
    if (!pipelineCanConfigureJoinNode(leftNode) || !pipelineCanConfigureJoinNode(rightNode)) {
      setAppliedJoinConfigId(null);
      setJoinConfig(null);
      setJoinDraft(null);
      setTransformEditorNodeId(null);
      setActiveNodeId(leftNode.id);
      onNotice(joinUnavailableNotice);
      return true;
    }
    setAppliedJoinConfigId(null);
    setJoinConfig(pipelineJoinConfigFromNodes({
      label: defaultJoinLabel(),
      leftNode,
      rightNode
    }));
    setActiveNodeId(leftNode.id);
    setJoinDraft(null);
    onNotice(null);
    return true;
  }, [
    defaultJoinLabel,
    joinUnavailableNotice,
    onNotice,
    setActiveNodeId,
    setAppliedJoinConfigId,
    setJoinConfig,
    setJoinDraft,
    setTransformEditorNodeId
  ]);

  const openExistingJoinConfig = useCallback((node: PipelineNode): boolean => {
    const join = joinPayload(node) as JoinTransform | null;
    if (!join) return false;
    setAppliedJoinConfigId(join.id);
    setJoinConfig(pipelineJoinConfigFromTransform(join));
    setTransformEditorNodeId(null);
    setActiveNodeId(node.id);
    setActionMenuOpen(false);
    onNotice(null);
    return true;
  }, [
    onNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setAppliedJoinConfigId,
    setJoinConfig,
    setTransformEditorNodeId
  ]);

  const beginJoinDraftFromNode = useCallback((node: PipelineNode | null): boolean => {
    if (!node) return true;
    if (!pipelineCanConfigureJoinNode(node)) {
      setJoinDraft(null);
      setJoinConfig(null);
      setAppliedJoinConfigId(null);
      setTransformEditorNodeId(null);
      setActiveNodeId(node.id);
      onNotice(joinUnavailableNotice);
      return true;
    }
    setJoinDraft({ leftNodeId: node.id });
    setJoinConfig(null);
    setAppliedJoinConfigId(null);
    setActiveNodeId(node.id);
    onNotice(null);
    return true;
  }, [
    joinUnavailableNotice,
    onNotice,
    setActiveNodeId,
    setAppliedJoinConfigId,
    setJoinConfig,
    setJoinDraft,
    setTransformEditorNodeId
  ]);

  const selectJoinRightNode = useCallback((node: PipelineNode): boolean => {
    if (!joinLeftNode || node.id === joinLeftNode.id) return false;
    const opened = openJoinConfig(joinLeftNode, node);
    setActionMenuOpen(false);
    return opened;
  }, [joinLeftNode, openJoinConfig, setActionMenuOpen]);

  const startJoinDraft = useCallback((): boolean => {
    if (!joinLeftNode || !joinRightNode) return false;
    return openJoinConfig(joinLeftNode, joinRightNode);
  }, [joinLeftNode, joinRightNode, openJoinConfig]);

  const updateJoinConfig = useCallback((patch: Partial<JoinConfig>) => {
    setAppliedJoinConfigId(null);
    setJoinConfig((current) => current ? { ...current, ...patch } : current);
  }, [setAppliedJoinConfigId, setJoinConfig]);

  const swapJoinInputs = useCallback(() => {
    setJoinConfig(swappedPipelineJoinConfig);
  }, [setJoinConfig]);

  return {
    beginJoinDraftFromNode,
    cancelJoinConfig,
    clearJoinState,
    openExistingJoinConfig,
    selectJoinRightNode,
    startJoinDraft,
    swapJoinInputs,
    updateJoinConfig
  };
}
