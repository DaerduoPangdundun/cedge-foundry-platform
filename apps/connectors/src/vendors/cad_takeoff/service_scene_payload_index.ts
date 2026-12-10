import { createHash } from "node:crypto";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import type { Stats } from "node:fs";
import type { CadBridgeArtifact, CadBridgeRequest, CadBridgeResponse, CadBridgeSchemaField } from "./bridge_contract.js";
import { cadExecutionRemainingMs } from "./bridge_execution.js";
import { CAD_PARTIAL_SCENE_REASON_MAX_LENGTH } from "../../../../../packages/shared/src/domains/agents/agents_cad_scene.js";

export const SCENE_CHUNK_BYTES = 512 * 1024;
// JSON may escape one UTF-16 code unit as six ASCII bytes.
const MAX_LINE_BYTES = SCENE_CHUNK_BYTES + CAD_PARTIAL_SCENE_REASON_MAX_LENGTH * 6 + 16384;
export type PayloadRow = Record<string, string | number | boolean>;
export interface SourceOpacityIndexReference { path: string; sha256: string; byteSize: number }
export type PayloadIndex = { path: string; signature: string; schema: CadBridgeSchemaField[];
  sourceOpacityIndex?: SourceOpacityIndexReference;
  entries: Array<{ offset: number; bytes: number; hash: string; metadata: PayloadRow }> };
export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`CAD scene payload: ${message}`);
}
export const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const signature = (value: Stats) => `${value.dev}:${value.ino}:${value.size}:${value.mtimeMs}:${value.ctimeMs}`;
export async function governedFile(root: string, file: string): Promise<string> {
  const canonicalRoot = await realpath(root), canonical = await realpath(file);
  const child = relative(canonicalRoot, canonical);
  ensure(child && child !== ".." && !child.startsWith("..\\") && !child.startsWith("../") && !isAbsolute(child), "file escaped governed root");
  const entry = await lstat(resolve(file));
  ensure(entry.isFile() && !entry.isSymbolicLink(), "ordinary file required");
  return canonical;
}
const commonFields = ["payloadId", "drawingId", "sourceSha256", "transportVersion", "sceneVersion", "encoding",
  "encodedSha256", "rawSha256", "encodedBytes", "rawBytes", "modelEntityCount", "reachableEntityCount",
  "layerCount", "blockCount", "sceneComplete", "sceneError", "chunkCount", "sceneCompletenessScope"];
export async function indexScenePayload(artifactRoot: string, artifact: CadBridgeArtifact, sourceHash: string,
  execution?: CadBridgeRequest): Promise<PayloadIndex> {
  if (execution) cadExecutionRemainingMs(execution);
  ensure(artifact.table === "scene_payload_chunks" && artifact.schema?.length === 23, "unexpected artifact contract");
  ensure(artifact.byteSize > 0 && artifact.byteSize <= 272 * 1024 * 1024, "artifact size outside bounds");
  const path = await governedFile(artifactRoot, artifact.path), handle = await open(path, "r");
  try {
    const before = await handle.stat();
    ensure(before.size === artifact.byteSize, "artifact byte count changed");
    const index: PayloadIndex = { path, signature: signature(before), schema: artifact.schema, entries: [] };
    const names = index.schema.map((field) => field.name);
    ensure(new Set(names).size === 23 && names.includes("data") && names.includes("sceneCompletenessScope"), "invalid schema inventory");
    const fileHash = createHash("sha256"), encodedHash = createHash("sha256");
    let pending = Buffer.alloc(0), offset = 0, encodedOffset = 0;
    for await (const bytes of handle.createReadStream({ autoClose: false, signal: execution?.signal })) {
      if (execution) cadExecutionRemainingMs(execution);
      const chunk = Buffer.from(bytes);
      fileHash.update(chunk);
      pending = Buffer.concat([pending, chunk]);
      for (let newline = pending.indexOf(10); newline >= 0; newline = pending.indexOf(10)) {
        if (execution) cadExecutionRemainingMs(execution);
        ensure(newline > 0 && newline <= MAX_LINE_BYTES, "invalid JSONL record size");
        const line = pending.subarray(0, newline), row = JSON.parse(line.toString("utf8")) as PayloadRow;
        ensure(row && Object.keys(row).length === 23 && names.every((name) => name in row), "row/schema mismatch");
        ensure(row.sourceSha256 === sourceHash && row.drawingId === `cad-drawing:${sourceHash.slice(0, 32)}`, "source identity mismatch");
        ensure(row.transportVersion === "cad-scene-payload.v1" && (row.sceneVersion === "cad-scene.v1" || row.sceneVersion === "cad-scene.v2") && row.encoding === "gzip+base64", "unsupported protocol");
        ensure(typeof row.sceneComplete === "boolean" && typeof row.sceneError === "string", "invalid completeness metadata");
        ensure(row.sceneError.length <= CAD_PARTIAL_SCENE_REASON_MAX_LENGTH, "JSONL record scene reason exceeds bounds");
        ensure(["model_and_reachable_blocks", "model_and_all_block_definitions", "all_source_entities"]
          .includes(String(row.sceneCompletenessScope)), "invalid completeness scope");
        ensure(typeof row.data === "string" && row.data.length > 0 && row.data.length <= SCENE_CHUNK_BYTES &&
          row.data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/u.test(row.data), "invalid chunk encoding");
        ensure(row.chunkIndex === index.entries.length && row.chunkOffset === encodedOffset && row.chunkBytes === row.data.length,
          "non-contiguous chunk inventory");
        ensure(row.chunkSha256 === digest(row.data), "chunk digest mismatch");
        ensure(Number.isInteger(row.chunkCount) && Number(row.chunkCount) > 0 && Number(row.chunkCount) <= 512, "invalid chunk count");
        ensure(row.payloadId === `cad-scene-payload:${row.encodedSha256}` && /^[a-f0-9]{64}$/u.test(String(row.rawSha256)), "invalid payload identity");
        for (const field of ["encodedBytes", "rawBytes", "modelEntityCount", "reachableEntityCount", "layerCount", "blockCount"])
          ensure(Number.isSafeInteger(row[field]) && Number(row[field]) >= 0, "invalid numeric metadata");
        if (index.entries.length) for (const field of commonFields)
          ensure(row[field] === index.entries[0]!.metadata[field], "cross-chunk metadata drift");
        const { data, ...metadata } = row;
        encodedHash.update(data); encodedOffset += data.length;
        index.entries.push({ offset, bytes: newline, hash: digest(line), metadata });
        offset += newline + 1; pending = pending.subarray(newline + 1);
      }
      ensure(pending.length <= MAX_LINE_BYTES, "JSONL record exceeds bounds");
    }
    ensure(pending.length === 0 && offset === artifact.byteSize && index.entries.length === artifact.rowCount, "incomplete artifact");
    ensure(index.entries.length > 0 && index.entries.length === index.entries[0]!.metadata.chunkCount, "missing chunks");
    ensure(encodedOffset === index.entries[0]!.metadata.encodedBytes && encodedOffset <= 256 * 1024 * 1024, "payload size mismatch");
    ensure(encodedHash.digest("hex") === index.entries[0]!.metadata.encodedSha256 && fileHash.digest("hex") === artifact.sha256, "artifact digest mismatch");
    ensure(signature(await handle.stat()) === index.signature, "artifact changed while indexing");
    if (execution) cadExecutionRemainingMs(execution);
    return index;
  } finally { await handle.close(); }
}
export async function readIndexedChunk(handle: FileHandle, entry: PayloadIndex["entries"][number],
  execution?: CadBridgeRequest): Promise<PayloadRow> {
  const bytes = Buffer.alloc(entry.bytes);
  let offset = 0;
  while (offset < bytes.length) {
    if (execution) cadExecutionRemainingMs(execution);
    const read = await handle.read(bytes, offset, bytes.length - offset, entry.offset + offset);
    ensure(read.bytesRead > 0, "truncated indexed record"); offset += read.bytesRead;
  }
  if (execution) cadExecutionRemainingMs(execution);
  ensure(digest(bytes) === entry.hash, "indexed record was modified");
  return JSON.parse(bytes.toString("utf8")) as PayloadRow;
}

/** Bind negotiated payloads to the independently hashed native extraction manifest. */
export async function verifyScenePayloadCapabilities(root: string, response: CadBridgeResponse,
  sourceHash: string, execution: CadBridgeRequest): Promise<SourceOpacityIndexReference | undefined> {
  if (!execution.sourceDisplayCapabilities?.length) return;
  ensure(response.manifestPath && response.manifestSha256, "negotiated payload requires native manifest identity");
  cadExecutionRemainingMs(execution);
  const path = await governedFile(root, response.manifestPath), handle = await open(path, "r");
  try {
    const before = await handle.stat();
    ensure(before.size > 0 && before.size <= 128 * 1024, "negotiation manifest exceeds bounds");
    const bytes = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < bytes.length) {
      cadExecutionRemainingMs(execution);
      const read = await handle.read(bytes, offset, bytes.length - offset, offset);
      ensure(read.bytesRead > 0, "truncated negotiation manifest");
      offset += read.bytesRead;
    }
    ensure(signature(await handle.stat()) === signature(before), "negotiation manifest changed during read");
    ensure(digest(bytes) === response.manifestSha256, "negotiation manifest digest mismatch");
    const manifest = JSON.parse(bytes.toString("utf8")) as {
      source?: { sha256?: unknown }; sourceDisplayCapabilities?: unknown; artifacts?: CadBridgeArtifact[];
      sourceOpacityIndex?: { fileName?: unknown; mediaType?: unknown; schemaVersion?: unknown; byteSize?: unknown; sha256?: unknown };
    };
    ensure(manifest && typeof manifest === "object" && !Array.isArray(manifest), "invalid negotiation manifest");
    ensure(manifest.source?.sha256 === sourceHash, "negotiation manifest source mismatch");
    ensure(JSON.stringify(manifest.sourceDisplayCapabilities) === JSON.stringify(execution.sourceDisplayCapabilities),
      "native source display capability echo mismatch");
    ensure(Array.isArray(manifest.artifacts) && manifest.artifacts.length === 1, "negotiation manifest artifact inventory mismatch");
    const artifact = manifest.artifacts[0], expected = response.artifacts?.[0];
    ensure(artifact && expected, "negotiation manifest artifact missing");
    for (const field of ["path", "table", "sha256", "byteSize", "rowCount", "schema"] as const) {
      ensure(JSON.stringify(artifact[field]) === JSON.stringify(expected[field]), "negotiation manifest artifact mismatch");
    }
    cadExecutionRemainingMs(execution);
    const index = manifest.sourceOpacityIndex;
    if (index === undefined) return undefined;
    ensure(index && index.fileName === "source-opacity-index.json" && index.mediaType === "application/json" &&
      index.schemaVersion === "cad-source-opacity-index.v1", "invalid source opacity index reference");
    // The native vocabulary permits 200,000 bounded entity names per index.
    ensure(Number.isSafeInteger(index.byteSize) && Number(index.byteSize) > 0 && Number(index.byteSize) <= 512 * 1024 * 1024,
      "source opacity index size outside bounds");
    ensure(typeof index.sha256 === "string" && /^[a-f0-9]{64}$/u.test(index.sha256), "invalid source opacity index digest");
    return { path: await governedFile(root, resolve(dirname(path), index.fileName)), sha256: index.sha256, byteSize: Number(index.byteSize) };
  } finally { await handle.close(); }
}
