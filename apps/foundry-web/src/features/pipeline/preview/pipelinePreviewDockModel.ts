import type { PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi, MessageKey } from "../../../i18n";
import {
  activeNodeLocation,
  activeNodeRowCount,
  compactLabel,
  pipelineLocationLabels
} from "../graph/pipelineGraphUtils";
import { modelBatchInferenceStep } from "../local/pipelineLocalTransforms";
import {
  buildPipelinePreviewProfileModel,
  type PipelinePreviewProfileModel
} from "./pipelinePreviewProfileModel";
import { pipelineSamplingStrategyLabelKey, samplingPercentage } from "../domain/pipelineSamplingStrategyModel";
import {
  profileRows,
  sortRows,
  type PreviewFilter,
  type PreviewSort
} from "./pipelinePreviewTableUtils";
import type {
  PipelineLocalFilePreview,
  PipelineNode,
  PipelineTransformStep,
  PreviewTab,
  Source
} from "../core/pipelineTypes";

export type { PreviewFilter, PreviewSort } from "./pipelinePreviewTableUtils";

export type PipelinePreviewDockGraphSummary = {
  sources: number;
  syncs: number;
  agents: number;
};

export type PipelinePreviewDockTab = {
  id: PreviewTab;
  label: string;
  icon: string;
};

export type PipelinePreviewProvenanceSummary = {
  actionable: boolean;
  actionabilityLabel: string;
  diagnostics: string[];
  providerLabel: string;
};

export type PipelinePreviewDockModel = {
  batchInferenceStep: PipelineTransformStep | null;
  batchSchemaErrors: string[];
  datasetName: string;
  displayName: string;
  filteredRows: string[][];
  graphSummary: PipelinePreviewDockGraphSummary;
  isBatchInferencePreview: boolean;
  isTrainedModelDownstreamPreview: boolean;
  isTrainedModelPreview: boolean;
  location: string;
  previewProfile: PipelinePreviewProfileModel;
  previewProvenance: PipelinePreviewProvenanceSummary | null;
  previewCanShowTotalCount: boolean;
  previewRowLabel: string;
  previewTotalRowCount: number;
  previewTabs: PipelinePreviewDockTab[];
  profiledRows: string[][];
  showColumnSidebar: boolean;
  tableColumns: PipelinePreviewResponse["columns"];
  tableRows: PipelinePreviewResponse["rows"];
  unstructuredPreview: PipelineLocalFilePreview | null;
  visibleRows: string[][];
  visibleRowCount: number;
};

export function columnTypeIcon(type: string): string {
  const normalized = type.toLowerCase();
  if (["double", "float", "decimal", "integer", "long", "number"].includes(normalized)) return "numerical";
  if (["date", "timestamp", "time"].includes(normalized)) return "time";
  if (["boolean", "bool"].includes(normalized)) return "confirm";
  return "citation";
}

function previewProviderLabelKey(provider: PipelinePreviewResponse["provenance"]["provider"]): MessageKey {
  if (provider === "data_connection_preview") return "pipeline.preview.provider.dataConnectionPreview";
  if (provider === "derived_join_preview") return "pipeline.preview.provider.derivedJoinPreview";
  if (provider === "model_studio_inference_preview") return "pipeline.preview.provider.modelStudioInferencePreview";
  return "pipeline.preview.provider.registryProjection";
}

function previewDiagnosticSyncReadMode(diagnostics: string[]): string | null {
  return diagnostics
    .map((diagnostic) => diagnostic.match(/^Sync read mode: (snapshot|incremental)\.$/)?.[1] ?? null)
    .find((mode): mode is string => Boolean(mode)) ?? null;
}

function previewActionabilityLabel(
  i18n: Pick<I18nApi, "t">,
  actionability: PipelinePreviewResponse["provenance"]["actionability"],
  diagnostics: string[]
): string {
  const syncReadMode = previewDiagnosticSyncReadMode(diagnostics);
  if (actionability === "actionable_snapshot" && syncReadMode === "incremental") {
    return previewDiagnosticLabel(`Sync read mode: ${syncReadMode}.`, i18n);
  }
  if (actionability === "actionable_snapshot") return i18n.t("pipeline.preview.actionability.actionableSnapshot");
  return i18n.t("pipeline.preview.actionability.registryProjection");
}

function previewSyncReadModeLabelKey(mode: string): MessageKey | null {
  if (mode === "snapshot") return "pipeline.context.readMode.snapshot";
  if (mode === "incremental") return "pipeline.context.readMode.incremental";
  return null;
}

function previewSamplingStrategyLabelKey(strategy: string): MessageKey | null {
  if (strategy === "none") return "pipeline.preview.noInputSampling";
  if (strategy === "firstRows") return pipelineSamplingStrategyLabelKey("firstRows");
  if (strategy === "profiledRows") return pipelineSamplingStrategyLabelKey("profiledRows");
  if (samplingPercentage(strategy as Parameters<typeof samplingPercentage>[0]) !== null) {
    return "pipeline.context.sampling.percentage";
  }
  return null;
}

export function previewDiagnosticLabel(
  diagnostic: string,
  i18n: Pick<I18nApi, "t">
): string {
  const syncReadMode = diagnostic.match(/^Sync read mode: (snapshot|incremental)\.$/)?.[1];
  const syncReadModeLabelKey = syncReadMode ? previewSyncReadModeLabelKey(syncReadMode) : null;
  if (syncReadModeLabelKey) {
    return i18n.t("pipeline.preview.diagnostic.syncReadMode", {
      mode: i18n.t(syncReadModeLabelKey)
    });
  }

  const samplingStrategy = diagnostic.match(/^Sampling strategy: (none|firstRows|profiledRows|percentage:\d{1,3})\.$/)?.[1];
  const samplingStrategyLabelKey = samplingStrategy ? previewSamplingStrategyLabelKey(samplingStrategy) : null;
  if (samplingStrategyLabelKey) {
    const percentage = samplingStrategy ? samplingPercentage(samplingStrategy as Parameters<typeof samplingPercentage>[0]) : null;
    return i18n.t("pipeline.preview.diagnostic.samplingStrategy", {
      strategy: percentage === null
        ? i18n.t(samplingStrategyLabelKey)
        : i18n.t(samplingStrategyLabelKey, { percentage })
    });
  }

  return diagnostic;
}

export function buildPipelinePreviewDockModel({
  activeNode,
  calculateRowCount = false,
  filters,
  graphNodes,
  i18n,
  preview,
  previewTab,
  profileColumnKey,
  sort,
  sources
}: {
  activeNode: PipelineNode | null;
  calculateRowCount?: boolean;
  filters: PreviewFilter[];
  graphNodes: PipelineNode[];
  i18n: Pick<I18nApi, "number" | "t">;
  preview: PipelinePreviewResponse | null;
  previewTab: PreviewTab;
  profileColumnKey: string | null;
  sort: PreviewSort | null;
  sources: Source[];
}): PipelinePreviewDockModel {
  const rowCount = preview?.rowCount ?? activeNodeRowCount(activeNode);
  const location = activeNodeLocation(activeNode, sources, pipelineLocationLabels(i18n));
  const displayName = preview?.title ?? activeNode?.label ?? i18n.t("pipeline.preview.noSelection");
  const datasetName = preview?.datasetName
    ? compactLabel(preview.datasetName, 36)
    : compactLabel(
        displayName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")
        || i18n.t("pipeline.preview.datasetFallback"),
        36
      );
  const tableColumns = preview?.columns ?? [];
  const tableRows = preview?.rows ?? [];
  const filteredRows = profileRows(tableRows, filters, tableColumns);
  const visibleRows = sortRows(filters.length ? filteredRows : tableRows, sort, tableColumns);
  const visibleRowCount = filters.length ? filteredRows.length : visibleRows.length;
  const previewRowCount = activeNode?.kind === "join" && previewTab === "join" && !filters.length
    ? tableRows.length
    : visibleRowCount;
  const previewCanShowTotalCount = !activeNode?.localPreviewIsSample
    || Boolean(preview && preview.provenance.provider !== "registry_projection");
  const previewRowLabel = calculateRowCount && previewCanShowTotalCount && !filters.length
    ? i18n.t("pipeline.preview.calculatedRowCount", { count: i18n.number(rowCount) })
    : (
    (activeNode?.kind === "join" && previewTab === "join")
    || activeNode?.kind === "output" || !previewCanShowTotalCount
  ) && !filters.length
    ? i18n.t("pipeline.preview.previewingRows", { count: i18n.number(previewRowCount) })
    : i18n.t("pipeline.preview.showingRows", { count: i18n.number(visibleRowCount) });
  const profiledRows = filters.length ? filteredRows : tableRows;
  const previewProfile = buildPipelinePreviewProfileModel({
    columns: tableColumns,
    rows: profiledRows,
    columnKey: profileColumnKey
  });
  const previewDiagnostics = (preview?.provenance.diagnostics ?? []).filter(Boolean);
  const previewProvenance = preview ? {
    actionable: preview.provenance.actionable,
    actionabilityLabel: previewActionabilityLabel(i18n, preview.provenance.actionability, previewDiagnostics),
    diagnostics: previewDiagnostics.slice(0, 2)
      .map((diagnostic) => previewDiagnosticLabel(diagnostic, i18n)),
    providerLabel: i18n.t(previewProviderLabelKey(preview.provenance.provider))
  } : null;
  const graphSummary = graphNodes.reduce<PipelinePreviewDockGraphSummary>((summary, node) => {
    if (node.kind === "source") summary.sources += 1;
    if (node.kind === "sync") summary.syncs += 1;
    if (node.kind === "trainedModel") summary.agents += 1;
    return summary;
  }, {
    sources: 0,
    syncs: 0,
    agents: 0
  });
  const unstructuredPreview = activeNode?.localPreview?.kind === "unstructured" ? activeNode.localPreview : null;
  const batchInferenceStep = modelBatchInferenceStep(activeNode?.localTransform?.steps);
  const batchSchemaErrors = batchInferenceStep?.missingParameterIds ?? [];
  const isBatchInferencePreview = Boolean(batchInferenceStep && !batchSchemaErrors.length && activeNode?.localPreview?.kind === "tabular");
  const isTrainedModelDownstreamPreview = Boolean(activeNode?.kind === "output" && activeNode.trainedModelOutput && activeNode.localPreview?.kind === "tabular");
  const isTrainedModelPreview = isBatchInferencePreview || isTrainedModelDownstreamPreview;
  const showColumnSidebar = activeNode?.kind === "join" && previewTab === "join" && !unstructuredPreview;
  const previewTabs: PipelinePreviewDockTab[] = [
    { id: "selection", label: i18n.t("pipeline.preview.tab.selection"), icon: "panel-table" },
    { id: "preview", label: i18n.t("pipeline.preview.tab.preview"), icon: "eye-open" },
    ...(activeNode?.kind === "join" ? [{ id: "join" as PreviewTab, label: i18n.t("pipeline.preview.tab.join"), icon: "git-merge" }] : []),
    ...(activeNode?.localTransform && !batchInferenceStep ? [{ id: "transformations" as PreviewTab, label: i18n.t("pipeline.preview.tab.transformations"), icon: "flow-linear" }] : []),
    { id: "suggestions", label: i18n.t("pipeline.preview.tab.suggestions"), icon: "manual" }
  ];

  return {
    batchInferenceStep,
    batchSchemaErrors,
    datasetName,
    displayName,
    filteredRows,
    graphSummary,
    isBatchInferencePreview,
    isTrainedModelDownstreamPreview,
    isTrainedModelPreview,
    location,
    previewProfile,
    previewProvenance,
    previewCanShowTotalCount,
    previewRowLabel,
    previewTotalRowCount: rowCount,
    previewTabs,
    profiledRows,
    showColumnSidebar,
    tableColumns,
    tableRows,
    unstructuredPreview,
    visibleRows,
    visibleRowCount
  };
}
