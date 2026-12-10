export type CadBinarySceneCompletenessScope =
  | "model_and_reachable_blocks"
  | "model_and_all_block_definitions"
  | "all_source_entities";

/** Older native scene rows guarantee model space and its referenced definitions. */
export function cadBinarySceneCompletenessScope(value: unknown): CadBinarySceneCompletenessScope {
  if (value === undefined) return "model_and_reachable_blocks";
  if (value === "model_and_reachable_blocks" || value === "model_and_all_block_definitions" || value === "all_source_entities") return value;
  throw new Error("CAD scene completeness scope is unavailable or inconsistent");
}

/** Decodes a derived scene artifact; original CAD uploads remain multipart binary. */
export function decodeCadSceneArtifact(encoded: string): Buffer {
  const content = Buffer.from(encoded, "base64");
  if (content.length < 4 || content[0] !== 0x1f || content[1] !== 0x8b) {
    throw new Error("CAD scene is not a gzip artifact");
  }
  return content;
}
