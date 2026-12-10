export type PlatformAgentCadPreviewDisposition = "primary" | "suppressed";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function cadToolInputForConversation(requestedInput: Record<string, unknown>): Record<string, unknown> {
  const {previewMode: _displayMode, ...evidenceInput} = requestedInput;
  return {
    ...evidenceInput,
    previewFirst: false
  };
}

export function applyCadResultPreviewPolicy(result: unknown, input: unknown): unknown {
  const source = record(result);
  const presentation = record(source.presentation);
  // Direct CAD preview consumers opt in. Conversation runtime always writes
  // false so presentation cannot add work to evidence calls.
  const primary = record(input).previewFirst !== false;
  const artifacts = Array.isArray(source.artifacts) ? source.artifacts : [];
  const retainedArtifacts = primary
    ? artifacts
    : artifacts.filter((value) => !["cad_scene", "cad_partial_scene"].includes(String(record(value).kind)));
  return {
    ...source,
    artifacts: retainedArtifacts,
    presentation: {
      ...presentation,
      cadPreview: primary ? "primary" : "suppressed"
    }
  };
}
