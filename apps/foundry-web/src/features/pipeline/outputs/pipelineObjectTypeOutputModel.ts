import type { PipelineOntologyOutputDefinition, PipelinePreviewColumn } from "#shared/pipeline";

export type PipelineObjectTypeOutputIssue = "id" | "name" | "primaryKey";

export function pipelineObjectTypeOutputIssues(
  definition: PipelineOntologyOutputDefinition,
  columns: readonly PipelinePreviewColumn[]
): PipelineObjectTypeOutputIssue[] {
  const issues: PipelineObjectTypeOutputIssue[] = [];
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(definition.objectTypeId?.trim() ?? "")) issues.push("id");
  if (!definition.objectTypeName.trim()) issues.push("name");
  if (!columns.some((column) => column.key === definition.primaryKeyColumnKey)) issues.push("primaryKey");
  return issues;
}
