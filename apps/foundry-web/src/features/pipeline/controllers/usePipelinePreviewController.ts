import {
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type {
  PipelineGraphJoinDraft,
  PipelinePreviewResponse
} from "#shared/pipeline";
import { PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { loadPipelineJoinPreview, loadPipelinePreview } from "../clients/pipelineGraphClient";
import { previewRequestForNode } from "../graph/pipelineGraphUtils";
import {
  pipelinePreviewRequestWithSamplingStrategy,
  pipelineSamplingStrategyNodeId
} from "../domain/pipelineSamplingStrategyModel";
import { pipelinePreviewRequestWithSyncReadMode } from "../domain/pipelineSyncReadModeModel";
import { buildLocalJoinPreviewResponse } from "../local/pipelineLocalJoins";
import { suggestedEmbeddingJoinKeys } from "../domain/pipelineJoinModel";
import {
  readPipelinePreviewBehavior,
  writePipelinePreviewBehavior,
  type PipelinePreviewBehavior
} from "../preview/pipelinePreviewPreference";
import {
  pipelineLocalPreviewDiagnostics,
  pipelinePreviewFromLocalNode
} from "../local/pipelineLocalUploads";
import type {
  JoinConfig,
  PipelineNode,
  PipelineSamplingStrategy,
  PipelineSyncReadMode
} from "../core/pipelineTypes";

export type PipelineJoinPreviewDraftFactory = (
  config: JoinConfig,
  leftNode: PipelineNode,
  rightNode: PipelineNode,
  forcedId?: string
) => PipelineGraphJoinDraft;

export interface UsePipelinePreviewControllerInput {
  activeNode: PipelineNode | null;
  effectiveQuery: string;
  graphJoinDraftForConfig: PipelineJoinPreviewDraftFactory;
  i18n: I18nApi;
  initialPreviewBehavior?: PipelinePreviewBehavior;
  joinConfig: JoinConfig | null;
  joinConfigLeftNode: PipelineNode | null;
  joinConfigRightNode: PipelineNode | null;
  joinTransforms: PipelineGraphJoinDraft[];
  previewRefreshKey?: number;
  samplingStrategies: Record<string, PipelineSamplingStrategy>;
  scopedPipelineUrl: ScopedPipelineUrl;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  syncReadModes: Record<string, PipelineSyncReadMode>;
}

export interface PipelinePreviewController {
  joinEditorPreview: PipelinePreviewResponse | null;
  pipelinePreview: PipelinePreviewResponse | null;
  pipelinePreviewError: string | null;
  pipelinePreviewLoading: boolean;
  pipelinePreviewBehavior: PipelinePreviewBehavior;
  pipelinePreviewConfirmationRequired: boolean;
  confirmPipelinePreview: () => void;
  setPipelinePreviewBehavior: (behavior: PipelinePreviewBehavior) => void;
  retryPipelinePreview: () => void;
}

const emptySamplingStrategies: Record<string, PipelineSamplingStrategy> = {};
const emptySyncReadModes: Record<string, PipelineSyncReadMode> = {};

export function pipelinePreviewRequestForActiveNode(
  activeNode: PipelineNode | null,
  samplingStrategies: Record<string, PipelineSamplingStrategy> = emptySamplingStrategies,
  syncReadModes: Record<string, PipelineSyncReadMode> = emptySyncReadModes
) {
  const baseRequest = previewRequestForNode(activeNode);
  if (!baseRequest) return null;
  const strategy = activeNode
    ? samplingStrategies[pipelineSamplingStrategyNodeId(activeNode)] ?? "none"
    : "none";
  const samplingRequest = pipelinePreviewRequestWithSamplingStrategy(baseRequest, strategy);
  const syncId = activeNode?.kind === "sync" ? activeNode.syncId ?? activeNode.id : null;
  const syncReadMode = syncId ? syncReadModes[syncId] ?? "snapshot" : undefined;
  return pipelinePreviewRequestWithSyncReadMode(samplingRequest, syncReadMode);
}

export function repairedJoinConfigForPreview(
  joinConfig: JoinConfig | null,
  preview: PipelinePreviewResponse | null
): JoinConfig | null {
  const leftColumns = preview?.inputs?.left?.columns ?? [];
  const rightColumns = preview?.inputs?.right?.columns ?? [];
  const fallbackLeftKey = leftColumns[0]?.key;
  const fallbackRightKey = rightColumns[0]?.key;
  if (!joinConfig || !fallbackLeftKey || !fallbackRightKey) return joinConfig;

  const leftKeys = new Set(leftColumns.map((column) => column.key));
  const rightKeys = new Set(rightColumns.map((column) => column.key));
  const embeddingKeys = joinConfig.joinType === "knn"
    ? suggestedEmbeddingJoinKeys(leftColumns, rightColumns)
    : null;
  const nextLeftKey = joinConfig.leftKey === "auto" || leftKeys.has(joinConfig.leftKey)
    ? joinConfig.leftKey
    : embeddingKeys?.leftKey ?? fallbackLeftKey;
  const nextRightKey = joinConfig.rightKey === "auto" || rightKeys.has(joinConfig.rightKey)
    ? joinConfig.rightKey
    : embeddingKeys?.rightKey ?? fallbackRightKey;

  if (nextLeftKey === joinConfig.leftKey && nextRightKey === joinConfig.rightKey) return joinConfig;
  return {
    ...joinConfig,
    leftKey: nextLeftKey,
    rightKey: nextRightKey
  };
}

export function usePipelinePreviewController({
  activeNode,
  effectiveQuery,
  graphJoinDraftForConfig,
  i18n,
  initialPreviewBehavior,
  joinConfig,
  joinConfigLeftNode,
  joinConfigRightNode,
  joinTransforms,
  previewRefreshKey = 0,
  samplingStrategies,
  scopedPipelineUrl,
  setJoinConfig,
  syncReadModes
}: UsePipelinePreviewControllerInput): PipelinePreviewController {
  const [pipelinePreview, setPipelinePreview] = useState<PipelinePreviewResponse | null>(null);
  const [pipelinePreviewError, setPipelinePreviewError] = useState<string | null>(null);
  const [pipelinePreviewLoading, setPipelinePreviewLoading] = useState(false);
  const [pipelinePreviewRetryKey, setPipelinePreviewRetryKey] = useState(0);
  const [pipelinePreviewBehavior, setPipelinePreviewBehaviorState] =
    useState<PipelinePreviewBehavior>(() => initialPreviewBehavior ?? readPipelinePreviewBehavior());
  const [confirmedPreviewKey, setConfirmedPreviewKey] = useState<string | null>(null);
  const [joinEditorPreview, setJoinEditorPreview] = useState<PipelinePreviewResponse | null>(null);
  const localPreviewDiagnostics = useMemo(() => pipelineLocalPreviewDiagnostics(i18n), [i18n]);
  const effectiveSamplingStrategies = samplingStrategies ?? emptySamplingStrategies;
  const effectiveSyncReadModes = syncReadModes ?? emptySyncReadModes;
  const localPreview = useMemo(
    () => pipelinePreviewFromLocalNode(activeNode, localPreviewDiagnostics),
    [activeNode, localPreviewDiagnostics]
  );
  const activePreviewRequest = useMemo(
    () => pipelinePreviewRequestForActiveNode(activeNode, effectiveSamplingStrategies, effectiveSyncReadModes),
    [activeNode, effectiveSamplingStrategies, effectiveSyncReadModes]
  );
  const activePreviewKey = useMemo(() => activePreviewRequest
    ? JSON.stringify({
        activeNodeId: activeNode?.id ?? null,
        previewRefreshKey,
        previewRetryKey: pipelinePreviewRetryKey,
        request: activePreviewRequest
      })
    : null, [activeNode?.id, activePreviewRequest, pipelinePreviewRetryKey, previewRefreshKey]);
  const pipelinePreviewConfirmationRequired = pipelinePreviewBehavior === "confirmation"
    && !localPreview
    && Boolean(activePreviewKey)
    && confirmedPreviewKey !== activePreviewKey;

  useEffect(() => {
    writePipelinePreviewBehavior(pipelinePreviewBehavior);
  }, [pipelinePreviewBehavior]);

  useEffect(() => {
    if (localPreview) {
      setPipelinePreview(localPreview);
      setPipelinePreviewError(null);
      setPipelinePreviewLoading(false);
      return;
    }
    const request = activePreviewRequest;
    if (!request) {
      setPipelinePreview(null);
      setPipelinePreviewError(null);
      setPipelinePreviewLoading(false);
      return;
    }
    if (pipelinePreviewConfirmationRequired) {
      setPipelinePreview(null);
      setPipelinePreviewError(null);
      setPipelinePreviewLoading(false);
      return;
    }
    const controller = new AbortController();
    setPipelinePreview(null);
    setPipelinePreviewError(null);
    setPipelinePreviewLoading(true);
    loadPipelinePreview(scopedPipelineUrl, request, controller.signal)
      .then((preview) => {
        if (controller.signal.aborted) return;
        setPipelinePreview(preview);
        setPipelinePreviewLoading(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setPipelinePreview(null);
        setPipelinePreviewError(error instanceof Error && error.message.trim() ? error.message : "preview_request_failed");
        setPipelinePreviewLoading(false);
      });
    return () => controller.abort();
  }, [activePreviewKey, localPreview, pipelinePreviewConfirmationRequired, scopedPipelineUrl]);

  useEffect(() => {
    if (!joinConfig || !joinConfigLeftNode || !joinConfigRightNode) {
      setJoinEditorPreview(null);
      return;
    }
    const localJoinPreview = buildLocalJoinPreviewResponse(joinConfig, joinConfigLeftNode, joinConfigRightNode);
    if (localJoinPreview) {
      setJoinEditorPreview(localJoinPreview);
      return;
    }
    const controller = new AbortController();
    const previewDraftId = joinConfig.transformId ?? "join:preview";
    const previewDraft = graphJoinDraftForConfig(joinConfig, joinConfigLeftNode, joinConfigRightNode, previewDraftId);
    const joins = [
      ...joinTransforms.filter((join) => join.id !== joinConfig.transformId && join.id !== previewDraft.id),
      previewDraft
    ];
    const handle = window.setTimeout(() => {
      loadPipelineJoinPreview(scopedPipelineUrl, {
        query: effectiveQuery,
        joins,
        limit: PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT
      }, previewDraftId, controller.signal)
        .then((preview) => {
          if (!controller.signal.aborted) setJoinEditorPreview(preview);
        })
        .catch(() => {
          if (!controller.signal.aborted) setJoinEditorPreview(null);
        });
    }, 150);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
  }, [effectiveQuery, graphJoinDraftForConfig, joinConfig, joinConfigLeftNode, joinConfigRightNode, joinTransforms, scopedPipelineUrl]);

  useEffect(() => {
    const repaired = repairedJoinConfigForPreview(joinConfig, joinEditorPreview);
    if (repaired === joinConfig) return;
    setJoinConfig((current) => repairedJoinConfigForPreview(current, joinEditorPreview));
  }, [joinConfig, joinEditorPreview, setJoinConfig]);

  return {
    joinEditorPreview,
    pipelinePreview,
    pipelinePreviewError,
    pipelinePreviewLoading,
    pipelinePreviewBehavior,
    pipelinePreviewConfirmationRequired,
    confirmPipelinePreview: () => {
      if (activePreviewKey) setConfirmedPreviewKey(activePreviewKey);
    },
    setPipelinePreviewBehavior: (behavior) => {
      setPipelinePreviewBehaviorState(behavior);
      if (behavior === "automatic" && activePreviewKey) setConfirmedPreviewKey(activePreviewKey);
    },
    retryPipelinePreview: () => setPipelinePreviewRetryKey((current) => current + 1)
  };
}
