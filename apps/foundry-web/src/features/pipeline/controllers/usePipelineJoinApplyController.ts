import { useCallback } from "react";
import type {
  PipelineGraphJoinDraft,
  PipelineGraphResponse
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { joinMatchesConfig, joinPayload } from "../graph/pipelineGraphUtils";
import {
  buildLocalJoinPreviewResponse,
  localJoinTransformFromConfig
} from "../local/pipelineLocalJoins";
import type {
  JoinConfig,
  JoinTransform,
  PipelineNode
} from "../core/pipelineTypes";

export function usePipelineJoinApplyController({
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
}: {
  applyResolvedJoinTransform: (nextTransform: JoinTransform, label: string) => void;
  defaultJoinLabel: () => string;
  graphJoinDraftForConfig: (
    config: JoinConfig,
    leftNode: PipelineNode,
    rightNode: PipelineNode,
    forcedId?: string
  ) => PipelineGraphJoinDraft;
  i18n: I18nApi;
  joinConfig: JoinConfig | null;
  joinConfigLeftNode: PipelineNode | null;
  joinConfigRightNode: PipelineNode | null;
  joinTransforms: JoinTransform[];
  loadGraphWithJoins: (joins: PipelineGraphJoinDraft[]) => Promise<PipelineGraphResponse>;
  onNotice: (notice: string | null) => void;
}) {
  return useCallback(async () => {
    if (!joinConfig || !joinConfigLeftNode || !joinConfigRightNode) return;
    const localJoinPreview = buildLocalJoinPreviewResponse(joinConfig, joinConfigLeftNode, joinConfigRightNode);
    if (localJoinPreview?.inputs?.left && localJoinPreview.inputs.right) {
      const label = joinConfig.label?.trim() || defaultJoinLabel();
      const existingTransform = joinConfig.transformId
        ? joinTransforms.find((join) => join.id === joinConfig.transformId)
        : undefined;
      const nextTransform = localJoinTransformFromConfig({
        config: joinConfig,
        label,
        leftNode: joinConfigLeftNode,
        rightNode: joinConfigRightNode,
        leftColumns: localJoinPreview.inputs.left.columns,
        rightColumns: localJoinPreview.inputs.right.columns,
        existingTransform
      });
      applyResolvedJoinTransform(nextTransform, label);
      return;
    }
    const draft = graphJoinDraftForConfig(joinConfig, joinConfigLeftNode, joinConfigRightNode);
    const joins = [
      ...joinTransforms.filter((join) => join.id !== joinConfig.transformId && join.id !== draft.id),
      draft
    ];
    try {
      const graphResponse = await loadGraphWithJoins(joins);
      const nextTransform = graphResponse.nodes
        .map((node) => joinPayload(node))
        .find((join): join is JoinTransform => Boolean(join && (draft.id ? join.id === draft.id : joinMatchesConfig(join, joinConfig))));
      if (!nextTransform) {
        throw new Error("Join transform was not returned by the pipeline graph API.");
      }
      applyResolvedJoinTransform(nextTransform, nextTransform.label);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : i18n.t("pipeline.notice.actionStaged", {
        action: i18n.t("pipeline.action.join"),
        target: joinConfigLeftNode.label
      }));
    }
  }, [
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
  ]);
}
