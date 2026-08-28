import type { PlatformProjectResourceRecord } from "../../../../shared/types";
import type { DatasetPreviewTable } from "../../domain/datasetPreviewModel";

export function datasetAgentStudioDocumentationBody(
  resource: Pick<PlatformProjectResourceRecord, "name" | "resourceId" | "resourceType">,
  table: DatasetPreviewTable
): string {
  const columns = table.columns.map((column) => `${column.label || column.id} (${column.type})`).join(", ");
  const samples = table.rows.slice(0, 3).map((row, index) => {
    const values = table.columns.slice(0, 6).map((column) => `${column.label || column.id}: ${row[column.id] ?? ""}`).join("; ");
    return `- Row ${index + 1}: ${values}`;
  });
  return [
    `# ${resource.name}`,
    "",
    `Project resource: ${resource.resourceId}`,
    `Resource type: ${resource.resourceType}`,
    `Rows: ${table.totalRows}`,
    columns ? `Columns: ${columns}` : "",
    samples.length ? "Sample rows:" : "",
    ...samples
  ].filter(Boolean).join("\n");
}
