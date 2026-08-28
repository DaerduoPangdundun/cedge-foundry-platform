import {
  useMemo,
  type Dispatch,
  type SetStateAction
} from "react";
import type { I18nApi } from "../../../i18n";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { pipelineLocalPreviewDiagnostics } from "../local/pipelineLocalUploads";
import type { PipelinePreviewBehavior } from "../preview/pipelinePreviewPreference";
import type { JoinConfig, JoinTransform, PipelineNode, PipelineSamplingStrategy, PipelineSyncReadMode } from "../core/pipelineTypes";
import { pipelineTransformEditorPreview } from "./usePipelineGraphViewController";
import {
  usePipelinePreviewController,
  type PipelineJoinPreviewDraftFactory
} from "./usePipelinePreviewController";

export function usePipelineBuilderPreviewRuntime({
  activeNode,
  effectiveQuery,
  graphJoinDraftForConfig,
  i18n,
  joinConfig,
  joinConfigLeftNode,
  joinConfigRightNode,
  joinTransforms,
  previewRefreshKey,
  samplingStrategies,
  scopedPipelineUrl,
  setJoinConfig,
  syncReadModes,
  transformEditorNode
}: {
  activeNode: PipelineNode | null;
  effectiveQuery: string;
  graphJoinDraftForConfig: PipelineJoinPreviewDraftFactory;
  i18n: I18nApi;
  joinConfig: JoinConfig | null;
  joinConfigLeftNode: PipelineNode | null;
  joinConfigRightNode: PipelineNode | null;
  joinTransforms: JoinTransform[];
  previewRefreshKey?: number;
  samplingStrategies: Record<string, PipelineSamplingStrategy>;
  scopedPipelineUrl: ScopedPipelineUrl;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  syncReadModes: Record<string, PipelineSyncReadMode>;
  transformEditorNode: PipelineNode | null;
}) {
  const {
    joinEditorPreview,
    pipelinePreview,
    pipelinePreviewError,
    pipelinePreviewLoading,
    pipelinePreviewBehavior,
    pipelinePreviewConfirmationRequired,
    confirmPipelinePreview,
    setPipelinePreviewBehavior,
    retryPipelinePreview
  } = usePipelinePreviewController({
    activeNode,
    effectiveQuery,
    graphJoinDraftForConfig,
    i18n,
    joinConfig,
    joinConfigLeftNode,
    joinConfigRightNode,
    joinTransforms,
    previewRefreshKey,
    samplingStrategies,
    scopedPipelineUrl,
    setJoinConfig,
    syncReadModes
  });
  const localPreviewDiagnostics = useMemo(() => pipelineLocalPreviewDiagnostics(i18n), [i18n]);
  const transformEditorPreview = pipelineTransformEditorPreview({
    activeNode,
    localPreviewDiagnostics,
    pipelinePreview,
    transformEditorNode
  });

  return {
    joinEditorPreview,
    pipelinePreview,
    pipelinePreviewError,
    pipelinePreviewLoading,
    pipelinePreviewBehavior,
    pipelinePreviewConfirmationRequired,
    confirmPipelinePreview,
    setPipelinePreviewBehavior,
    retryPipelinePreview,
    transformEditorPreview
  };
}
