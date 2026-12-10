import { createHash } from "node:crypto";
import { CAD_SCENE_PAYLOAD_METADATA_FIELDS, cadSceneCompletenessScope, cadScenePayloadMetadata,
  cadPartialScenePayloadMetadata, cadPartialSceneSourceError } from "#shared/agents";
import { stringValue } from "./platform_core_runtime_tool_helpers.js";

export async function cadSceneArtifact(row: Record<string, unknown> | undefined, context: {
  readChunk: (sourceSha256: string, chunkIndex: number, fields: string[]) => Promise<Record<string, unknown> | undefined>;
  allowPartialDisplay?: boolean;
}): Promise<Record<string, unknown> | undefined> {
  if (!row) return undefined;
  const data = stringValue(row.sceneData);
  const completeInline = (row.sceneComplete === true || row.sceneComplete === "true") && data && row.sceneEncoding === "gzip+base64";
  const partialInline = context.allowPartialDisplay === true && (row.sceneComplete === false || row.sceneComplete === "false")
    && cadPartialSceneSourceError(row.sceneError) && data && row.sceneEncoding === "gzip+base64";
  if (completeInline || partialInline) {
    const completenessScope = cadSceneCompletenessScope(row.sceneCompletenessScope);
    if (!completenessScope) throw new Error("Native CAD scene completeness scope is unavailable or inconsistent");
    if (partialInline && (!/^[a-f0-9]{64}$/u.test(String(row.sha256)) || row.sceneCompletenessScope === undefined
      || row.drawingId !== `cad-drawing:${String(row.sha256).slice(0, 32)}`))
      throw new Error("Partial CAD scene source identity or scope is unavailable");
    if (partialInline && (!["sceneModelEntityCount", "sceneReachableEntityCount", "sceneLayerCount", "sceneBlockCount",
      "sceneCompressedBytes", "sceneUncompressedBytes"].every(field => (typeof row[field] === "string" || typeof row[field] === "number")
        && row[field] !== ""
        && Number.isSafeInteger(Number(row[field])) && Number(row[field]) >= 0)
      || Number(row.sceneModelEntityCount) < 1 || Number(row.sceneLayerCount) < 1
      || Number(row.sceneReachableEntityCount) < Number(row.sceneModelEntityCount)))
      throw new Error("Partial CAD scene has no available source geometry or valid coverage counts");
    if (partialInline && (!["cad-scene.v1", "cad-scene.v2"].includes(String(row.sceneVersion))
      || data.length > 256 * 1024 * 1024 || Number(row.sceneCompressedBytes) < 4
      || Number(row.sceneCompressedBytes) !== Buffer.from(data, "base64").length
      || Number(row.sceneUncompressedBytes) < 1 || Number(row.sceneUncompressedBytes) > 512 * 1024 * 1024))
      throw new Error("Partial CAD scene has invalid payload size or protocol");
    return { ...sceneDisplayQualification(Boolean(completeInline), String(row.sceneError ?? "")),
      version: stringValue(row.sceneVersion) ?? "cad-scene.v1", encoding: "gzip+base64", data,
      drawingId: stringValue(row.drawingId), drawingSourceSha256: stringValue(row.sha256) ?? stringValue(row.drawingSourceSha256),
      fileName: stringValue(row.fileName), relativePath: stringValue(row.relativePath),
      modelEntityCount: Number(row.sceneModelEntityCount) || 0, reachableEntityCount: Number(row.sceneReachableEntityCount) || 0,
      layerCount: Number(row.sceneLayerCount) || 0, blockCount: Number(row.sceneBlockCount) || 0,
      compressedBytes: Number(row.sceneCompressedBytes) || 0, uncompressedBytes: Number(row.sceneUncompressedBytes) || 0,
      completenessScope };
  }
  // Transport overflow is assembled and sealed server-side. The browser never
  // receives a connector/source reference and never replays connector previews.
  if (!String(row.sceneError ?? "").startsWith("complete scene exceeds transport limit:")) return undefined;
  const sourceSha256 = stringValue(row.sha256);
  if (!sourceSha256 || !/^[a-f0-9]{64}$/u.test(sourceSha256)) throw new Error("CAD scene source identity is missing");
  const fields = [...CAD_SCENE_PAYLOAD_METADATA_FIELDS, "chunkIndex", "chunkOffset", "chunkBytes", "chunkSha256", "data"];
  const first = await context.readChunk(sourceSha256, 0, fields);
  const readMetadata = (value: unknown) => cadScenePayloadMetadata(value)
    ?? (context.allowPartialDisplay === true ? cadPartialScenePayloadMetadata(value) : null);
  const metadata = readMetadata(first);
  if (!metadata || metadata.sourceSha256 !== sourceSha256
    || (row.sceneCompletenessScope !== undefined && cadSceneCompletenessScope(row.sceneCompletenessScope) !== metadata.sceneCompletenessScope)) {
    throw new Error("Native CAD scene payload metadata is unavailable or inconsistent");
  }
  const chunks: string[] = [];
  let encodedOffset = 0;
  for (let index = 0; index < metadata.chunkCount; index += 1) {
    const chunk = index === 0 ? first : await context.readChunk(sourceSha256, index, fields);
    const chunkMetadata = readMetadata(chunk);
    const chunkData = stringValue(chunk?.data) ?? "";
    if (!chunk || !chunkMetadata || CAD_SCENE_PAYLOAD_METADATA_FIELDS.some(field => chunkMetadata[field] !== metadata[field])
      || chunk.chunkIndex !== String(index) || chunk.chunkOffset !== String(encodedOffset)
      || chunk.chunkBytes !== String(chunkData.length) || !chunkData
      || createHash("sha256").update(chunkData).digest("hex") !== chunk.chunkSha256) {
      throw new Error("Native CAD scene payload chunk is unavailable or inconsistent");
    }
    chunks.push(chunkData);
    encodedOffset += chunkData.length;
  }
  const encoded = chunks.join("");
  if (encoded.length !== metadata.encodedBytes || createHash("sha256").update(encoded).digest("hex") !== metadata.encodedSha256) {
    throw new Error("Native CAD scene payload digest is inconsistent");
  }
  return { ...sceneDisplayQualification(metadata.sceneComplete, metadata.sceneError),
    version: metadata.sceneVersion, encoding: "gzip+base64", data: encoded,
    drawingId: metadata.drawingId, drawingSourceSha256: metadata.sourceSha256,
    fileName: stringValue(row.fileName), relativePath: stringValue(row.relativePath),
    modelEntityCount: metadata.modelEntityCount, reachableEntityCount: metadata.reachableEntityCount,
    layerCount: metadata.layerCount, blockCount: metadata.blockCount, compressedBytes: Buffer.from(encoded, "base64").length,
    uncompressedBytes: metadata.rawBytes, completenessScope: metadata.sceneCompletenessScope };
}

function sceneDisplayQualification(complete: boolean, nativeError: string): Record<string, unknown> {
  return complete ? { kind: "cad_scene", complete: true } : {
    kind: "cad_partial_scene", complete: false, displayOnly: true, quantityEligible: false,
    partialReasonCode: "incomplete_source_geometry",
    partialReasonSha256: createHash("sha256").update(nativeError).digest("hex")
  };
}
