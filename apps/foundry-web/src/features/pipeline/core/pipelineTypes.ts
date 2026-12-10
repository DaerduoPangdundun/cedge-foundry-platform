import type { CSSProperties } from "react";
import { pipelineNodeViewColors } from "#shared/pipeline";
import type {
  PipelineCanvasViewport,
  PipelineColorGroupDefinition as SharedPipelineColorGroupDefinition,
  PipelineCheckpointDefinition as SharedPipelineCheckpointDefinition,
  PipelineCheckpointStrategy as SharedPipelineCheckpointStrategy,
  PipelineDatasetReference as SharedPipelineDatasetReference,
  PipelineDeploymentRecord as SharedPipelineDeploymentRecord,
  PipelineGraphEdge,
  PipelineGraphJoinTransform,
  PipelineGraphUnionTransform,
  PipelineGraphNode,
  PipelineLocalDeploymentStatus as SharedPipelineLocalDeploymentStatus,
  PipelineLocalFilePreview as SharedPipelineLocalFilePreview,
  PipelineLocalOutputRecord as SharedPipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft as SharedPipelineMappingBlueprintDraft,
  PipelineLocalTransformRecord as SharedPipelineLocalTransformRecord,
  PipelineLocalUploadRecord as SharedPipelineLocalUploadRecord,
  PipelineNodePosition,
  PipelineNodeFolder as SharedPipelineNodeFolder,
  PipelineNodeViewColor as SharedPipelineNodeViewColor,
  PipelineNodeViewState as SharedPipelineNodeViewState,
  PipelineOutputsPanelMode as SharedPipelineOutputsPanelMode,
  PipelinePreviewTab,
  PipelineSamplingStrategy as SharedPipelineSamplingStrategy,
  PipelineSyncReadMode as SharedPipelineSyncReadMode,
  PipelineTransformCastType as SharedPipelineTransformCastType,
  PipelineTransformStep as SharedPipelineTransformStep,
  PipelineWelcomeActionId as SharedPipelineWelcomeActionId,
  PipelineWorkspaceLayout
} from "#shared/pipeline";
import type { DataConnectionRegistryResponse } from "../../../shared/types";

export type Source = DataConnectionRegistryResponse["sources"][number];
export type Sync = DataConnectionRegistryResponse["syncs"][number];
export type PipelineSyncTransactionType = NonNullable<Sync["transactionType"]>;
export type PipelineTab = "graph" | "proposals" | "history";
export type PipelineDeployPanelEntryTab = "settings" | "buildReport";
export type PipelineDeployPanelSession = { initialTab: PipelineDeployPanelEntryTab };
export type PreviewTab = PipelinePreviewTab;
export type PipelineActionId = "select" | "remove" | "layout" | "text" | "addData" | "parameters" | "customFunctions" | "transform" | "split" | "join" | "union" | "useLlm" | "generate" | "explain" | "trainedModel" | "addOutput" | "inspectOutput" | "addPipelineOutput";
export type PipelineWelcomeActionId = SharedPipelineWelcomeActionId;
export type PipelineExecutionMode = "batch" | "streaming";
export type PipelineCreateRequest = {
  name: string;
  executionMode: PipelineExecutionMode;
  startAction: PipelineWelcomeActionId;
};
export type PipelineTransformCastType = SharedPipelineTransformCastType;
export type PipelineTransformStep = SharedPipelineTransformStep;
export type PipelineDatasetReference = SharedPipelineDatasetReference;
export type PipelineDeploymentRecord = SharedPipelineDeploymentRecord;
export type PipelineLocalFilePreview = SharedPipelineLocalFilePreview;
export type PipelineLocalUploadRecord = SharedPipelineLocalUploadRecord;
export type PipelineLocalTransformRecord = SharedPipelineLocalTransformRecord;
export type PipelineLocalOutputRecord = SharedPipelineLocalOutputRecord;
export type PipelineMappingBlueprintDraft = SharedPipelineMappingBlueprintDraft;
export type PipelineLocalDeploymentStatus = SharedPipelineLocalDeploymentStatus;
export type PipelineOutputsPanelMode = SharedPipelineOutputsPanelMode;
export type PipelineSamplingStrategy = SharedPipelineSamplingStrategy;
export type PipelineSyncReadMode = SharedPipelineSyncReadMode;
export type PipelineNodeViewColor = SharedPipelineNodeViewColor;
export type PipelineColorGroupDefinition = SharedPipelineColorGroupDefinition;
export type PipelineNodeViewState = SharedPipelineNodeViewState;
export type PipelineNodeFolder = SharedPipelineNodeFolder;
export type PipelineCheckpointDefinition = SharedPipelineCheckpointDefinition;
export type PipelineCheckpointStrategy = SharedPipelineCheckpointStrategy;
export { pipelineNodeViewColors };

export const defaultPipelineSyncReadMode: PipelineSyncReadMode = "snapshot";
export const defaultPipelineSamplingStrategy: PipelineSamplingStrategy = "none";

export type PendingPipelineUploadFile = {
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  contentBase64: string;
  preview: PipelineLocalFilePreview;
};

export type PipelineNode = PipelineGraphNode & {
  localPreview?: PipelineLocalFilePreview;
  localPreviewIsSample?: boolean;
  localResourceId?: string;
  localResourceName?: string;
  localUploadedAt?: string;
  localTransform?: {
    sourceNodeId: string;
    steps: PipelineTransformStep[];
    parameterDigest?: string;
    customFunctionDigest?: string;
    checkpoint?: PipelineCheckpointDefinition;
  };
  trainedModelOutput?: boolean;
};

export type PipelineEdge = PipelineGraphEdge;

export type NodePosition = PipelineNodePosition;

export type NodeBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerY: number;
};

export type CanvasViewport = PipelineCanvasViewport;

export type NodeDragState = {
  nodeId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  maxX: number;
  moved: boolean;
};

export type CanvasPanState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

export type PipelineNodeContextMenuState = {
  nodeId: string;
  x: number;
  y: number;
} | null;

export type PipelineNodeRenameState = {
  nodeId: string;
  originalName: string;
  value: string;
} | null;

export type PipelineCustomTransformDraftRequest = {
  requestId: number;
  transformIds: string[];
} | null;

export type PipelineLayoutStorage = PipelineWorkspaceLayout;

export type ActiveNodeOverlayStyles = {
  label: CSSProperties;
  edit: CSSProperties;
  menu: CSSProperties;
};

export type JoinDraft = {
  leftNodeId: string;
  rightNodeId?: string;
  mode?: "join" | "union";
  inputNodeIds?: string[];
};

export type JoinConfig = {
  transformId?: string;
  label?: string;
  leftNodeId: string;
  rightNodeId: string;
  joinType: "inner" | "left" | "right" | "full" | "knn";
  leftKey: string;
  rightKey: string;
  rightPrefix?: string;
  rightSelectedColumnKeys?: string[];
  neighborCount?: number;
  distanceOutputColumnKey?: string;
};

export type JoinTransform = PipelineGraphJoinTransform;
export type UnionTransform = PipelineGraphUnionTransform;
export type UnionDraft = {
  inputNodeIds: string[];
};
