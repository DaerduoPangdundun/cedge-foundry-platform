import { useCallback, type Dispatch, type SetStateAction } from "react";
import type {
  PipelineGraphJoinDraft,
  PipelineGraphResponse
} from "#shared/pipeline";
import type { I18nApi, MessageKey } from "../../../i18n";
import {
  joinPayload
} from "../graph/pipelineGraphUtils";
import {
  graphJoinDraftFromConfig,
} from "../local/pipelineLocalJoins";
import type {
  JoinConfig,
  JoinDraft,
  JoinTransform,
  PipelineNode,
  PreviewTab
} from "../core/pipelineTypes";
import {
  pipelineJoinConfigFromNodes,
  pipelineJoinConfigFromTransform,
  pipelineJoinDefaultLabel,
  pipelineJoinTransformsWithAppliedTransform,
  swappedPipelineJoinConfig
} from "./pipelineJoinControllerModel";
import { usePipelineJoinApplyController } from "./usePipelineJoinApplyController";
import { usePipelineJoinDraftActions } from "./usePipelineJoinDraftActions";

export interface UsePipelineJoinControllerInput {
  i18n: I18nApi;
  joinConfig: JoinConfig | null;
  joinConfigLeftNode: PipelineNode | null;
  joinConfigRightNode: PipelineNode | null;
  joinDraft: JoinDraft | null;
  joinLeftNode: PipelineNode | null;
  joinRightNode: PipelineNode | null;
  joinTransforms: JoinTransform[];
  loadGraphWithJoins: (joins: PipelineGraphJoinDraft[]) => Promise<PipelineGraphResponse>;
  markDeploymentDirtyIfBuilt: () => void;
  nodeById: Map<string, PipelineNode>;
  onLayoutChanged: () => void;
  onNotice: (notice: string | null) => void;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setAppliedJoinConfigId: Dispatch<SetStateAction<string | null>>;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  setJoinDraft: Dispatch<SetStateAction<JoinDraft | null>>;
  setJoinTransforms: Dispatch<SetStateAction<JoinTransform[]>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  setPreviewTab: Dispatch<SetStateAction<PreviewTab>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
}

export interface PipelineJoinController {
  applyJoinConfig: () => Promise<void>;
  beginJoinDraftFromNode: (node: PipelineNode | null) => boolean;
  cancelJoinConfig: () => void;
  clearJoinState: () => void;
  graphJoinDraftForConfig: (
    config: JoinConfig,
    leftNode: PipelineNode,
    rightNode: PipelineNode,
    forcedId?: string
  ) => PipelineGraphJoinDraft;
  openExistingJoinConfig: (node: PipelineNode) => boolean;
  selectJoinRightNode: (node: PipelineNode) => boolean;
  startJoinDraft: () => boolean;
  swapJoinInputs: () => void;
  updateJoinConfig: (patch: Partial<JoinConfig>) => void;
}

export function usePipelineJoinController({
  i18n,
  joinConfig,
  joinConfigLeftNode,
  joinConfigRightNode,
  joinLeftNode,
  joinRightNode,
  joinTransforms,
  loadGraphWithJoins,
  markDeploymentDirtyIfBuilt,
  nodeById,
  onLayoutChanged,
  onNotice,
  setActionMenuOpen,
  setActiveNodeId,
  setAppliedJoinConfigId,
  setJoinConfig,
  setJoinDraft,
  setJoinTransforms,
  setPendingRevealNodeId,
  setPreviewTab,
  setTransformEditorNodeId
}: UsePipelineJoinControllerInput): PipelineJoinController {
  const defaultJoinLabel = useCallback(() => (
    pipelineJoinDefaultLabel(joinTransforms.length, i18n.t("pipeline.action.join"))
  ), [i18n, joinTransforms.length]);

  const graphJoinDraftForConfig = useCallback((
    config: JoinConfig,
    leftNode: PipelineNode,
    rightNode: PipelineNode,
    forcedId?: string
  ) => {
    const existingTransform = config.transformId
      ? joinTransforms.find((join) => join.id === config.transformId)
      : undefined;
    const existingJoinNode = config.transformId ? nodeById.get(config.transformId) : undefined;
    return graphJoinDraftFromConfig({
      config,
      leftNode,
      rightNode,
      existingTransform,
      existingJoinNode,
      forcedId
    });
  }, [joinTransforms, nodeById]);

  const {
    beginJoinDraftFromNode,
    cancelJoinConfig,
    clearJoinState,
    openExistingJoinConfig,
    selectJoinRightNode,
    startJoinDraft,
    swapJoinInputs,
    updateJoinConfig
  } = usePipelineJoinDraftActions({
    defaultJoinLabel,
    joinUnavailableNotice: i18n.t("pipeline.notice.joinRequiresTabularPreview"),
    joinLeftNode,
    joinRightNode,
    onNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setAppliedJoinConfigId,
    setJoinConfig,
    setJoinDraft,
    setTransformEditorNodeId
  });

  const applyResolvedJoinTransform = useCallback((nextTransform: JoinTransform, label: string) => {
    if (!joinConfig || !joinConfigLeftNode || !joinConfigRightNode) return;
    setJoinTransforms((current) => pipelineJoinTransformsWithAppliedTransform(current, joinConfig, nextTransform));
    setActiveNodeId(nextTransform.id);
    setPendingRevealNodeId(nextTransform.id);
    setActionMenuOpen(false);
    setPreviewTab("join");
    onNotice(i18n.t("pipeline.notice.joinConfigured", {
      left: joinConfigLeftNode.label,
      right: joinConfigRightNode.label,
      type: i18n.t(`pipeline.join.type.${joinConfig.joinType}` as MessageKey),
      leftKey: joinConfig.leftKey,
      rightKey: joinConfig.rightKey
    }));
    setJoinConfig({ ...joinConfig, transformId: nextTransform.id, label });
    setAppliedJoinConfigId(nextTransform.id);
    markDeploymentDirtyIfBuilt();
    onLayoutChanged();
  }, [
    i18n,
    joinConfig,
    joinConfigLeftNode,
    joinConfigRightNode,
    markDeploymentDirtyIfBuilt,
    onLayoutChanged,
    onNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setAppliedJoinConfigId,
    setJoinConfig,
    setJoinTransforms,
    setPendingRevealNodeId,
    setPreviewTab
  ]);

  const applyJoinConfig = usePipelineJoinApplyController({
    applyResolvedJoinTransform,
    defaultJoinLabel,
    graphJoinDraftForConfig,
    i18n,
    joinConfig,
    joinConfigLeftNode,
    joinConfigRightNode,
    joinTransforms,
    loadGraphWithJoins,
    onNotice
  });

  return {
    applyJoinConfig,
    beginJoinDraftFromNode,
    cancelJoinConfig,
    clearJoinState,
    graphJoinDraftForConfig,
    openExistingJoinConfig,
    selectJoinRightNode,
    startJoinDraft,
    swapJoinInputs,
    updateJoinConfig
  };
}
