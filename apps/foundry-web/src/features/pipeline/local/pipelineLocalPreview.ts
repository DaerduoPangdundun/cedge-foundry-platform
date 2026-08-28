import type { PipelineLocalFilePreview } from "../core/pipelineTypes";
import { normalizePipelineDatasetReference } from "../workspace/pipelineDatasetReference";

type NormalizePipelineLocalFilePreviewOptions = {
  inferEmptyUnstructured?: boolean;
};

export function normalizePipelineLocalFilePreview(
  value: unknown,
  options: NormalizePipelineLocalFilePreviewOptions = {}
): PipelineLocalFilePreview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const fileName = typeof candidate.fileName === "string" ? candidate.fileName : null;
  const datasetName = typeof candidate.datasetName === "string" ? candidate.datasetName : null;
  const sizeBytes = typeof candidate.sizeBytes === "number" && Number.isFinite(candidate.sizeBytes)
    ? candidate.sizeBytes
    : null;
  if (!fileName || !datasetName || sizeBytes === null) return null;

  const columns = Array.isArray(candidate.columns)
    ? candidate.columns
      .filter((column): column is Record<string, unknown> => Boolean(column && typeof column === "object" && !Array.isArray(column)))
      .map((column, index) => ({
        key: typeof column.key === "string" ? column.key : `column_${index + 1}`,
        label: typeof column.label === "string" ? column.label : `Column ${index + 1}`,
        type: typeof column.type === "string" ? column.type : "string",
        ...(typeof column.origin === "string" ? { origin: column.origin } : {}),
        ...(typeof column.sourceId === "string" ? { sourceId: column.sourceId } : {}),
        ...(typeof column.sourceField === "string" ? { sourceField: column.sourceField } : {}),
        ...(typeof column.ontologyDataSourceId === "string" ? { ontologyDataSourceId: column.ontologyDataSourceId } : {})
      }))
    : [];
  const rows = Array.isArray(candidate.rows)
    ? candidate.rows
      .filter((row): row is unknown[] => Array.isArray(row))
      .map((row) => row.map((cell) => typeof cell === "string" ? cell : String(cell ?? "")))
    : [];
  const candidateKind = candidate.kind === "unstructured" || candidate.kind === "tabular"
    ? candidate.kind
    : null;
  const kind = options.inferEmptyUnstructured && !columns.length && !rows.length
    ? "unstructured"
    : candidateKind
      ? candidateKind
      : "tabular";
  const datasetReference = normalizePipelineDatasetReference(candidate.datasetReference);

  return {
    kind,
    fileName,
    ...(typeof candidate.mimeType === "string" ? { mimeType: candidate.mimeType } : {}),
    sizeBytes,
    columns,
    rows,
    rowCount: typeof candidate.rowCount === "number" && Number.isFinite(candidate.rowCount) ? candidate.rowCount : rows.length,
    datasetName,
    ...(datasetReference ? { datasetReference } : {}),
    ...(typeof candidate.contentText === "string" ? { contentText: candidate.contentText } : {})
  };
}
