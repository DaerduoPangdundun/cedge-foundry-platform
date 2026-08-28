import type { PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";

export type PipelineLocalPreviewDiagnostics = {
  csvUpload: string;
  joinPreview: string;
  transformPreview: string;
  unstructuredUpload: string;
};

export const defaultPipelineLocalPreviewDiagnostics: PipelineLocalPreviewDiagnostics = {
  csvUpload: "Local CSV upload preview generated from the selected file.",
  joinPreview: "Local join preview generated from selected pipeline inputs.",
  transformPreview: "Local transform preview generated from applied pipeline steps.",
  unstructuredUpload: "Local unstructured upload preview generated from the selected file."
};

export function pipelineLocalPreviewDiagnostics(i18n: Pick<I18nApi, "t">): PipelineLocalPreviewDiagnostics {
  return {
    csvUpload: i18n.t("pipeline.diagnostics.localCsvUpload"),
    joinPreview: i18n.t("pipeline.diagnostics.localJoinPreview"),
    transformPreview: i18n.t("pipeline.diagnostics.localTransformPreview"),
    unstructuredUpload: i18n.t("pipeline.diagnostics.localUnstructuredUpload")
  };
}

export function pipelinePreviewFromLocalNode(
  node: PipelineNode | null,
  diagnostics: PipelineLocalPreviewDiagnostics = defaultPipelineLocalPreviewDiagnostics
): PipelinePreviewResponse | null {
  const preview = node?.localPreview;
  if (!node || !preview) return null;
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: node.localUploadedAt ?? new Date().toISOString(),
    nodeKind: node.kind === "join" ? "join" : node.kind === "sync" ? "sync" : "source",
    title: node.label,
    datasetName: preview.datasetName,
    columns: preview.columns,
    rows: preview.rows,
    rowCount: preview.rowCount,
    masked: false,
    provenance: {
      provider: "registry_projection",
      actionable: true,
      actionability: "actionable_snapshot",
      sourceIds: [node.sourceId ?? node.id],
      syncIds: node.syncId ? [node.syncId] : [],
      security: { markings: [] },
      diagnostics: [preview.kind === "unstructured"
        ? diagnostics.unstructuredUpload
        : node.kind === "join"
          ? diagnostics.joinPreview
          : node.localTransform
            ? diagnostics.transformPreview
            : diagnostics.csvUpload]
    }
  };
}
