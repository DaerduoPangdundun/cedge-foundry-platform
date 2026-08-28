import { modelBatchInferenceStep } from "../local/pipelineLocalTransforms";
import type { I18nApi } from "../../../i18n";
import { nodeIcon } from "./pipelineGraphUtils";
import { pipelineColorGroupNodeColor } from "./pipelineCanvasGraphViewModel";
import type {
  JoinConfig,
  JoinDraft,
  PipelineNodeViewState,
  PipelineSyncReadMode,
  PipelineNode,
  Source,
  Sync
} from "../core/pipelineTypes";

export interface PipelineNodeDisplayLabels {
  schemaError: string;
  noSchema: string;
  joinedDataset: string;
  columnsCount: (count: number) => string;
  outputsCount: (count: number) => string;
  readMode: (mode: PipelineSyncReadMode) => string;
  configuredSource: string;
  connectorTemplate: string;
  configurationRequired: string;
  staleHealth: string;
  blockersCount: (count: number) => string;
}

export function pipelineNodeDisplayLabels(i18n: I18nApi): PipelineNodeDisplayLabels {
  return {
    schemaError: i18n.t("pipeline.schemaError"),
    noSchema: i18n.t("pipeline.noSchema"),
    joinedDataset: i18n.t("pipeline.preview.joinedDataset"),
    columnsCount: (count: number) => i18n.t("pipeline.columnsCount", { count: i18n.number(count) }),
    outputsCount: (count: number) => i18n.t("pipeline.outputsCount", { count: i18n.number(count) }),
    configuredSource: i18n.t("pipeline.node.configuredSource"),
    connectorTemplate: i18n.t("pipeline.node.connectorTemplate"),
    configurationRequired: i18n.t("pipeline.node.configurationRequired"),
    staleHealth: i18n.t("pipeline.node.staleHealth"),
    blockersCount: (count: number) => i18n.t("pipeline.node.blockersCount", { count: i18n.number(count) }),
    readMode: (mode: PipelineSyncReadMode) => i18n.t(
      mode === "incremental" ? "pipeline.context.readMode.incremental" : "pipeline.context.readMode.snapshot"
    )
  };
}

export function pipelineNodeMetaText(
  node: PipelineNode,
  labels: PipelineNodeDisplayLabels,
  options: { syncReadMode?: PipelineSyncReadMode } = {}
): string {
  if (pipelineColorGroupNodeColor(node)) return node.subtitle;
  if (node.kind === "output" && node.subtitle) return node.subtitle;
  if (pipelineNodeHasBatchInferenceSchemaError(node)) return labels.schemaError;
  if (node.localPreview) {
    if (node.localPreview.kind === "unstructured") return labels.noSchema;
    return labels.columnsCount(node.localPreview.columns.length);
  }
  if (node.kind === "source") {
    if (node.operationalState?.kind === "configuration_required") return labels.configurationRequired;
    if (node.operationalState?.kind === "stale") return labels.staleHealth;
    if (node.operationalState?.kind === "configured_source") return labels.configuredSource;
    if (node.operationalState?.kind === "catalog_template") return labels.connectorTemplate;
    return labels.columnsCount((node.payload as Source).ontologyDataSources.length);
  }
  if (node.kind === "sync") {
    const syncMode = (node.payload as Sync).mode;
    const blockerCount = node.operationalState?.blockers.length ?? 0;
    if (blockerCount) return `${syncMode} · ${labels.blockersCount(blockerCount)}`;
    return options.syncReadMode ? `${syncMode} · ${labels.readMode(options.syncReadMode)}` : syncMode;
  }
  if (node.kind === "join") {
    return labels.joinedDataset;
  }
  return labels.outputsCount((node.payload as { syncs: Sync[] }).syncs.length);
}

export function pipelineNodeTitle(node: PipelineNode): string {
  return [
    node.label,
    ...((node.operationalState?.blockers ?? []).slice(0, 3))
  ].join("\n");
}

export function pipelineNodeCanvasIcon(node: PipelineNode): string {
  if (pipelineColorGroupNodeColor(node)) return "group-objects";
  if (pipelineNodeIsBatchInference(node)) return "cube";
  if (node.localTransform?.steps.some((step) => step.kind === "extractTextFromImage")) return "media";
  if (node.localTransform?.steps.some((step) => step.kind === "imageToEmbeddings")) return "search-template";
  return node.localPreview?.kind === "unstructured" ? "document" : nodeIcon(node.kind);
}

export function pipelineNodeMatchesSearch(node: PipelineNode, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;
  return pipelineNodeSearchText(node).includes(normalizedQuery);
}

function pipelineNodeSearchText(node: PipelineNode): string {
  const values: unknown[] = [
    node.id,
    node.kind,
    node.label,
    node.subtitle,
    node.status,
    node.sourceId,
    node.syncId,
    node.target,
    node.payload
  ];
  try {
    return JSON.stringify(values).toLowerCase();
  } catch {
    return values.map((value) => String(value ?? "")).join(" ").toLowerCase();
  }
}

export function pipelineNodeHasBatchInferenceSchemaError(node: PipelineNode): boolean {
  return Boolean(modelBatchInferenceStep(node.localTransform?.steps)?.missingParameterIds?.length);
}

export function pipelineNodeIsBatchInference(node: PipelineNode): boolean {
  return Boolean(modelBatchInferenceStep(node.localTransform?.steps));
}

export function pipelineNodeClassName({
  activeNodeId,
  draggingNodeId,
  joinConfig,
  joinDraft,
  node,
  nodeViewState
}: {
  activeNodeId: string | null;
  draggingNodeId: string | null;
  joinConfig: JoinConfig | null;
  joinDraft: JoinDraft | null;
  node: PipelineNode;
  nodeViewState?: PipelineNodeViewState;
}): string {
  return [
    "pipeline-node",
    node.kind,
    node.status,
    activeNodeId === node.id ? "active" : "",
    node.localTransform ? "local-transform" : "",
    nodeViewState?.color ? `view-color-${nodeViewState.color}` : "",
    nodeViewState?.hidden ? "view-hidden" : "",
    pipelineNodeIsBatchInference(node) ? "model-inference" : "",
    pipelineNodeHasBatchInferenceSchemaError(node) ? "schema-error" : "",
    draggingNodeId === node.id ? "dragging" : "",
    joinDraft?.leftNodeId === node.id || joinConfig?.leftNodeId === node.id ? "join-left" : "",
    joinDraft?.rightNodeId === node.id || joinConfig?.rightNodeId === node.id ? "join-right" : "",
    joinDraft && joinDraft.leftNodeId !== node.id ? "join-pickable" : ""
  ].filter(Boolean).join(" ");
}
