/** Optional binary delivery of a completed MCP scene job. */
export const CAD_SCENE_BINARY_DELIVERY = 'cad.scene-gzip.v1';
export const CAD_SCENE_BINARY_MAX_BYTES = 8 * 1024 * 1024;
export const CAD_SCENE_WAIT_OPERATION = 'platform.cad.jobs.wait_preview.v1';
export const CAD_SCENE_IMAGE_OPERATION = 'platform.cad.jobs.image.v1';

/** Transport metadata only. CAD parsing and scene generation remain native C++. */
export const CAD_SCENE_PAYLOAD_METADATA_FIELDS = [
  "payloadId", "drawingId", "sourceSha256", "transportVersion", "sceneVersion", "encoding",
  "encodedSha256", "rawSha256", "encodedBytes", "rawBytes", "modelEntityCount", "reachableEntityCount",
  "layerCount", "blockCount", "sceneComplete", "sceneError", "chunkCount", "sceneCompletenessScope"
] as const;
export type CadSceneCompletenessScope = "all_source_entities" | "model_and_all_block_definitions" | "model_and_reachable_blocks";
export function cadSceneCompletenessScope(value: unknown): CadSceneCompletenessScope | null {
  // Legacy scenes omit scope. Infer only the minimum supported display range;
  // an all-source claim requires explicit metadata from the producer.
  if (value === undefined) return "model_and_reachable_blocks";
  return value === "all_source_entities" || value === "model_and_all_block_definitions" || value === "model_and_reachable_blocks"
    ? value : null;
}
export interface CadScenePayloadMetadata {
  payloadId: string; drawingId: string; sourceSha256: string;
  transportVersion: "cad-scene-payload.v1"; sceneVersion: "cad-scene.v1" | "cad-scene.v2"; encoding: "gzip+base64";
  encodedSha256: string; rawSha256: string; encodedBytes: number; rawBytes: number;
  modelEntityCount: number; reachableEntityCount: number; layerCount: number; blockCount: number;
  sceneComplete: true; sceneError: string; chunkCount: number; sceneCompletenessScope: CadSceneCompletenessScope;
}
export type CadPartialScenePayloadMetadata = Omit<CadScenePayloadMetadata, "sceneComplete"> & { sceneComplete: false };

/** Only native source-coverage gaps qualify for a display-only scene. */
export const CAD_PARTIAL_SCENE_REASON_MAX_LENGTH = 131072;
export function cadPartialSceneSourceError(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= CAD_PARTIAL_SCENE_REASON_MAX_LENGTH
    && /^(?:\d+ DWG surface preview graphic\(s\) were unavailable or incomplete|(?:\d+ DWG surface preview graphic\(s\) were unavailable or incomplete; )?scene source inventory is partial: .+)$/u.test(value);
}
export interface CadSceneChunkReference {
  projectId: string; sourceId: string; objectRef: string; metadata: CadScenePayloadMetadata;
}
export function cadSceneChunkReference(value: unknown): CadSceneChunkReference | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>, metadata = cadScenePayloadMetadata(row.metadata);
  if (!metadata || !["projectId", "sourceId"].every((field) => typeof row[field] === "string" && row[field].trim() && row[field].length <= 512)
    || typeof row.objectRef !== "string" || row.objectRef.length > 8192
    || !/^drawing:[A-Za-z0-9_-]+:table:scene_payload_chunks$/u.test(row.objectRef)) return null;
  return { projectId: row.projectId as string, sourceId: row.sourceId as string, objectRef: row.objectRef, metadata };
}
export function cadScenePayloadMetadata(value: unknown): CadScenePayloadMetadata | null {
  return readScenePayloadMetadata(value, false) as CadScenePayloadMetadata | null;
}

/** Explicit opt-in; the complete-scene validator remains strict. */
export function cadPartialScenePayloadMetadata(value: unknown): CadPartialScenePayloadMetadata | null {
  const metadata = readScenePayloadMetadata(value, true);
  return metadata?.sceneComplete === false ? metadata : null;
}

function readScenePayloadMetadata(value: unknown, allowPartialDisplay: boolean): CadScenePayloadMetadata | CadPartialScenePayloadMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const completenessScope = cadSceneCompletenessScope(row.sceneCompletenessScope);
  const complete = row.sceneComplete === true || row.sceneComplete === "true";
  const partial = (row.sceneComplete === false || row.sceneComplete === "false")
    && cadPartialSceneSourceError(row.sceneError);
  if (row.transportVersion !== "cad-scene-payload.v1" || !["cad-scene.v1", "cad-scene.v2"].includes(String(row.sceneVersion)) || row.encoding !== "gzip+base64"
    || !["sourceSha256", "encodedSha256", "rawSha256"].every((field) => typeof row[field] === "string" && /^[a-f0-9]{64}$/u.test(row[field]))
    || row.drawingId !== `cad-drawing:${String(row.sourceSha256).slice(0, 32)}`
    || row.payloadId !== `cad-scene-payload:${row.encodedSha256}`
    || !(complete && row.sceneError === "" || allowPartialDisplay && partial)
    || partial && row.sceneCompletenessScope === undefined || !completenessScope) return null;
  const numbers = ["encodedBytes", "rawBytes", "modelEntityCount", "reachableEntityCount", "layerCount", "blockCount", "chunkCount"];
  for (const field of numbers) {
    if ((typeof row[field] !== "number" && typeof row[field] !== "string") || row[field] === ""
      || !Number.isSafeInteger(Number(row[field])) || Number(row[field]) < 0) return null;
  }
  if (Number(row.encodedBytes) < 4 || Number(row.encodedBytes) > 256 * 1024 * 1024
    || Number(row.rawBytes) < 1 || Number(row.rawBytes) > 512 * 1024 * 1024
    || Number(row.chunkCount) < 1 || Number(row.chunkCount) > 512) return null;
  if (partial && (Number(row.modelEntityCount) < 1 || Number(row.layerCount) < 1
    || Number(row.reachableEntityCount) < Number(row.modelEntityCount))) return null;
  return Object.fromEntries(CAD_SCENE_PAYLOAD_METADATA_FIELDS.map((field) => [field,
    field === "sceneComplete" ? complete : field === "sceneCompletenessScope" ? completenessScope
      : numbers.includes(field) ? Number(row[field]) : row[field]])) as unknown as CadScenePayloadMetadata | CadPartialScenePayloadMetadata;
}
