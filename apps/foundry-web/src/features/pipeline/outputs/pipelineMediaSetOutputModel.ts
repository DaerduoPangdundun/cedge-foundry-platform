import type { PipelineLocalOutputRecord, PipelineMediaSetOutputDefinition } from "#shared/pipeline";

export function pipelineMediaSetOutputIssues(
  definition: PipelineMediaSetOutputDefinition,
  output: PipelineLocalOutputRecord
): string[] {
  const issues: string[] = [];
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(definition.mediaSetId.trim())) issues.push("mediaSetId");
  if (!definition.title.trim()) issues.push("title");
  if (definition.transactionMode !== "transactional") issues.push("transactionMode");
  if (output.preview.kind !== "unstructured") issues.push("source");
  const sourceFormat = output.preview.mimeType?.split(";", 1)[0]?.trim().toLowerCase();
  if (!definition.format.trim() || sourceFormat !== definition.format.trim().toLowerCase()) issues.push("format");
  const format = definition.format.toLowerCase();
  const compatible = definition.mediaType === "image" ? format.startsWith("image/")
    : definition.mediaType === "audio" ? format.startsWith("audio/")
      : definition.mediaType === "video" ? format.startsWith("video/")
        : definition.mediaType === "document" ? format === "application/pdf" || format.startsWith("text/")
          : definition.mediaType === "multimodal";
  if (!compatible) issues.push("mediaType");
  return [...new Set(issues)];
}

export function pipelineInvalidSelectedMediaSetOutputs(
  outputs: PipelineLocalOutputRecord[],
  selectedOutputIds: ReadonlySet<string>
): PipelineLocalOutputRecord[] {
  const selected = outputs.filter((output) => selectedOutputIds.has(output.id) && output.mediaSetOutput);
  const counts = new Map<string, number>();
  selected.forEach((output) => counts.set(output.mediaSetOutput!.mediaSetId.trim(), (counts.get(output.mediaSetOutput!.mediaSetId.trim()) ?? 0) + 1));
  return selected.filter((output) =>
    (counts.get(output.mediaSetOutput!.mediaSetId.trim()) ?? 0) > 1
    || pipelineMediaSetOutputIssues(output.mediaSetOutput!, output).length > 0
  );
}
