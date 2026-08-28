import type { PipelineLocalOutputRecord, PipelineVirtualTableOutputDefinition } from "#shared/pipeline";

export function pipelineVirtualTableOutputIssues(
  definition: PipelineVirtualTableOutputDefinition,
  output: PipelineLocalOutputRecord
): string[] {
  const issues: string[] = [];
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(definition.virtualTableId.trim())) issues.push("virtualTableId");
  if (!definition.title.trim()) issues.push("title");
  if (!definition.sourceId.trim()) issues.push("sourceId");
  if (output.preview.kind !== "tabular") issues.push("source");
  if (definition.locator.kind !== "object_storage") issues.push("locator");
  if (definition.locator.kind === "object_storage") {
    const path = definition.locator.path.trim().replace(/\\/g, "/");
    if (!path || path.startsWith("/") || path.split("/").some((part) => !part || part === "." || part === "..")) issues.push("path");
    if (definition.locator.format !== "parquet") issues.push("format");
  }
  return [...new Set(issues)];
}

export function pipelineInvalidSelectedVirtualTableOutputs(
  outputs: PipelineLocalOutputRecord[],
  selectedOutputIds: ReadonlySet<string>
): PipelineLocalOutputRecord[] {
  const selected = outputs.filter((output) => selectedOutputIds.has(output.id) && output.virtualTableOutput);
  const counts = new Map<string, number>();
  selected.forEach((output) => {
    const id = output.virtualTableOutput!.virtualTableId.trim();
    counts.set(id, (counts.get(id) ?? 0) + 1);
  });
  return selected.filter((output) => {
    const definition = output.virtualTableOutput!;
    return (counts.get(definition.virtualTableId.trim()) ?? 0) > 1
      || pipelineVirtualTableOutputIssues(definition, output).length > 0;
  });
}
