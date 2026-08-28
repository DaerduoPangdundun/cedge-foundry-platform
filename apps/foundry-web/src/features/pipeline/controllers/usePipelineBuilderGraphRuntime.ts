import type {
  PipelineDataConnectionInputBinding,
  PipelineGraphJoinDraft,
  PipelineGraphResponse
} from "#shared/pipeline";
import { useMemo } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  JoinConfig,
  JoinDraft,
  JoinTransform,
  UnionTransform,
  NodePosition,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineNodeContextMenuState,
  PipelineWelcomeActionId
} from "../core/pipelineTypes";
import { usePipelineGraphController } from "./usePipelineGraphController";
import { pipelineLocalUploadGraphLabels } from "../local/pipelineLocalUploads";
import {
  usePipelineGraphViewController,
  type PipelineGraphViewController
} from "./usePipelineGraphViewController";

export function usePipelineBuilderGraphRuntime({
  activeNodeId,
  dataConnectionInputs,
  dataConnectionAvailable,
  deploymentRunningStage,
  effectiveQuery,
  i18n,
  joinConfig,
  joinDraft,
  joinTransforms,
  unionTransforms = [],
  localDeploymentStatus,
  localOutputs,
  localTransforms,
  localUploads,
  nodeContextMenu,
  nodePositions,
  pipelinePathPrefix,
  pipelineStarted,
  pipelineStartMode,
  resourceWorkspaceActive,
  scopedPipelineUrl,
  transformEditorNodeId
}: {
  activeNodeId: string | null;
  dataConnectionInputs: PipelineDataConnectionInputBinding[];
  dataConnectionAvailable: boolean;
  deploymentRunningStage: "initializing" | "building";
  effectiveQuery: string;
  i18n: I18nApi;
  joinConfig: JoinConfig | null;
  joinDraft: JoinDraft | null;
  joinTransforms: JoinTransform[];
  unionTransforms?: UnionTransform[];
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  localUploads: PipelineLocalUploadRecord[];
  nodeContextMenu: PipelineNodeContextMenuState;
  nodePositions: Record<string, NodePosition>;
  pipelinePathPrefix: string;
  pipelineStarted: boolean;
  pipelineStartMode: PipelineWelcomeActionId | null;
  resourceWorkspaceActive?: boolean;
  scopedPipelineUrl: (path: string) => string;
  transformEditorNodeId: string | null;
}): PipelineGraphViewController & {
  loadGraphWithJoins: (joins: PipelineGraphJoinDraft[], unions?: import("#shared/pipeline").PipelineGraphUnionDraft[]) => Promise<PipelineGraphResponse>;
  pipelineGraph: PipelineGraphResponse | null;
  pipelineGraphLoading: boolean;
} {
  const {
    loadGraphWithJoins,
    pipelineGraph,
    pipelineGraphLoading
  } = usePipelineGraphController({
    dataConnectionInputs,
    dataConnectionAvailable,
    effectiveQuery,
    joinTransforms,
    unionTransforms,
    scopedPipelineUrl
  });
  const localUploadLabels = useMemo(() => pipelineLocalUploadGraphLabels(i18n), [i18n]);

  const graphView = usePipelineGraphViewController({
    activeNodeId,
    deploymentRunningStage,
    joinConfig,
    joinDraft,
    joinTransforms,
    unionTransforms,
    localDeploymentStatus,
    localOutputs,
    localTransforms,
    localUploads,
    localUploadLabels,
    nodeContextMenu,
    nodePositions,
    pipelineGraph,
    pipelinePathPrefix,
    pipelineStarted,
    pipelineStartMode,
    resourceWorkspaceActive,
    transformEditorNodeId
  });

  return {
    ...graphView,
    loadGraphWithJoins,
    pipelineGraph,
    pipelineGraphLoading
  };
}
