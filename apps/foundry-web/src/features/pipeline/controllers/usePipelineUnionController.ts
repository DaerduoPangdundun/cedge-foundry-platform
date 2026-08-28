import { useCallback, type Dispatch, type SetStateAction } from "react";
import type {
  PipelineGraphResponse,
  PipelineGraphUnionDraft
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { buildLocalUnionPreviewResponse, localUnionTransformFromNodes } from "../local/pipelineLocalUnion";
import type {
  JoinDraft,
  JoinConfig,
  JoinTransform,
  PipelineNode,
  UnionTransform
} from "../core/pipelineTypes";

export interface PipelineUnionControllerInput {
  i18n: I18nApi;
  joinDraft: JoinDraft | null;
  joinTransforms: JoinTransform[];
  unionTransforms: UnionTransform[];
  loadGraphWithJoins: (joins: JoinTransform[], unions?: PipelineGraphUnionDraft[]) => Promise<PipelineGraphResponse>;
  nodeById: Map<string, PipelineNode>;
  onLayoutChanged: () => void;
  onNotice: (notice: string | null) => void;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  setJoinDraft: Dispatch<SetStateAction<JoinDraft | null>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  setPreviewTab: Dispatch<SetStateAction<import("../core/pipelineTypes").PreviewTab>>;
  setUnionTransforms: Dispatch<SetStateAction<UnionTransform[]>>;
}

function unionPayload(node: PipelineNode | undefined): UnionTransform | null {
  if (node?.kind !== "union") return null;
  const payload = node.payload as { union?: UnionTransform };
  return payload.union ?? null;
}

export function usePipelineUnionController({
  i18n,
  joinDraft,
  joinTransforms,
  unionTransforms,
  loadGraphWithJoins,
  nodeById,
  onLayoutChanged,
  onNotice,
  setActionMenuOpen,
  setActiveNodeId,
  setJoinConfig,
  setJoinDraft,
  setPendingRevealNodeId,
  setPreviewTab,
  setUnionTransforms
}: PipelineUnionControllerInput) {
  const beginUnionDraftFromNode = useCallback((node: PipelineNode | null): boolean => {
    if (!node) return true;
    if (node.localPreview?.kind !== "tabular" && node.kind !== "sync" && node.kind !== "output") {
      onNotice(i18n.t("pipeline.notice.transformRequiresTabularPreview"));
      return true;
    }
    setJoinDraft({ mode: "union", leftNodeId: node.id, inputNodeIds: [node.id] });
    setJoinConfig(null);
    setActiveNodeId(node.id);
    onNotice(null);
    return true;
  }, [i18n, onNotice, setActiveNodeId, setJoinConfig, setJoinDraft]);

  const applyUnion = useCallback(async (inputNodeIds: string[]) => {
    const inputNodes = inputNodeIds.map((nodeId) => nodeById.get(nodeId)).filter((node): node is PipelineNode => Boolean(node));
    if (inputNodes.length < 2) return false;
    const label = `${i18n.t("pipeline.action.union")} ${inputNodes[0]!.label}`;
    const localPreview = buildLocalUnionPreviewResponse(label, inputNodes);
    if (localPreview) {
      if (!localPreview.ok) {
        onNotice(localPreview.provenance.diagnostics.join(" "));
        setPreviewTab("selection");
        return false;
      }
      const transform = localUnionTransformFromNodes(label, inputNodes);
      setUnionTransforms((current) => [...current.filter((item) => item.id !== transform.id), transform]);
      setActiveNodeId(transform.id);
      setPendingRevealNodeId(transform.id);
      setActionMenuOpen(false);
      setPreviewTab("selection");
      onLayoutChanged();
      onNotice(i18n.t("pipeline.notice.actionStaged", {
        action: i18n.t("pipeline.action.union"),
        target: inputNodes[0]!.label
      }));
      return true;
    }
    const draft: PipelineGraphUnionDraft = { label, inputNodeIds };
    try {
      const graph = await loadGraphWithJoins(joinTransforms, [
        ...unionTransforms.filter((item) => item.id !== draft.id),
        draft
      ]);
      const union = graph.nodes.map(unionPayload).find((candidate) => candidate?.inputNodeIds.every((id) => inputNodeIds.includes(id)));
      if (!union) throw new Error("Union transform was not returned by the pipeline graph API.");
      setUnionTransforms((current) => [...current.filter((item) => item.id !== union.id), union]);
      setActiveNodeId(union.id);
      setPendingRevealNodeId(union.id);
      setActionMenuOpen(false);
      setPreviewTab("selection");
      onLayoutChanged();
      onNotice(i18n.t("pipeline.notice.actionStaged", {
        action: i18n.t("pipeline.action.union"),
        target: inputNodes[0]!.label
      }));
      return true;
    } catch (error) {
      onNotice(error instanceof Error ? error.message : i18n.t("pipeline.notice.actionStaged", {
        action: i18n.t("pipeline.action.union"),
        target: inputNodes[0]!.label
      }));
      return false;
    }
  }, [i18n, joinTransforms, loadGraphWithJoins, nodeById, onLayoutChanged, onNotice, setActionMenuOpen, setActiveNodeId, setPendingRevealNodeId, setPreviewTab, setUnionTransforms, unionTransforms]);

  const selectUnionInputNode = useCallback((node: PipelineNode): boolean => {
    if (joinDraft?.mode !== "union") return false;
    const inputNodeIds = [...new Set([...(joinDraft.inputNodeIds ?? [joinDraft.leftNodeId]), node.id])];
    if (inputNodeIds.length < 2) return true;
    setJoinDraft(null);
    void applyUnion(inputNodeIds);
    return true;
  }, [applyUnion, joinDraft, setJoinDraft]);

  return { beginUnionDraftFromNode, selectUnionInputNode };
}
