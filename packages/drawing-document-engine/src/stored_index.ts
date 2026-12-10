import type {DrawingDocumentBlobStore} from "./blob_store.js";
import {isDeepStrictEqual} from "node:util";
import type {CadReviewCoordinateFrame, DrawingDocumentBounds, DrawingDocumentIndexHeader, DrawingDocumentIndexManifest,
  DrawingDocumentIndexSummary, DrawingDocumentRecordKind} from "./index_types.js";
import {PDF_INDEX_LIMITS} from "./index_contract.js";
import {parseDrawingDocumentIndexManifestBytes, readDrawingDocumentIndexChunk, readDrawingDocumentSealedBytes} from "./index_storage.js";
import {DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA, readDrawingDocumentPooledIndexManifest,
  type DrawingDocumentPooledIndexManifest} from "./pooled_index.js";
import {parseDrawingDocumentClipPoolStoragePayload, openDrawingDocumentClipPoolStorageReader,
  type DrawingDocumentClipPoolPayload, type DrawingDocumentClipPoolStorageManifest} from "./clip_pool_storage.js";

export type DrawingDocumentStoredIndexManifest = DrawingDocumentIndexManifest | DrawingDocumentPooledIndexManifest;
export type DrawingDocumentStoredIndexPayload = DrawingDocumentClipPoolPayload;
/** Internal opt-in for queries whose captured filters cannot match clip/context.
 * It changes materialization only, never logical validation or cursor positions. */
export type DrawingDocumentStoredIndexProjection = "exclude-clip-context.v1";
export interface DrawingDocumentStoredIndexChunk {
  ordinal: number; firstRecord: number; recordCount: number;
  /** Original logical JSONL expansion; never the smaller pooled packet size. */
  decodedBytes: number; bounds: DrawingDocumentBounds; kinds: DrawingDocumentRecordKind[];
}
/** A request-local, independently authorized snapshot. Never a client payload or
 * a cross-owner decoder cache. Individual cold reads still verify their seals. */
export interface DrawingDocumentStoredIndexSnapshot {
  storageKind: "legacy-v1" | "clip-pool-v2";
  manifest: DrawingDocumentStoredIndexManifest;
  header: DrawingDocumentIndexHeader; coordinateFrame: CadReviewCoordinateFrame; summary: DrawingDocumentIndexSummary;
  chunks: DrawingDocumentStoredIndexChunk[]; ownedPayloads: DrawingDocumentStoredIndexPayload[];
  payload: DrawingDocumentStoredIndexPayload;
  /** Initial root and directory bytes, charged once by the hosting request. */
  manifestReadBytes: number;
  pooledStorage?: DrawingDocumentClipPoolStorageManifest;
}
type PooledReader = Awaited<ReturnType<typeof openDrawingDocumentClipPoolStorageReader>>;
const readers = new WeakMap<DrawingDocumentStoredIndexSnapshot, {reader: PooledReader; store: DrawingDocumentBlobStore}>();
export async function closeDrawingDocumentStoredIndex(snapshot: DrawingDocumentStoredIndexSnapshot): Promise<void> {
  const entry = readers.get(snapshot); readers.delete(snapshot); await entry?.reader.cancel();
}
function captureStore(store: DrawingDocumentBlobStore): DrawingDocumentBlobStore {
  if (!store || typeof store.stream !== "function" || typeof store.write !== "function") throw new Error("An authorized index blob store is required.");
  return Object.freeze({write: store.write.bind(store), stream: store.stream.bind(store)});
}
export async function readDrawingDocumentStoredIndexManifest(store: DrawingDocumentBlobStore, value: unknown,
  sourceSha256: string, pageNumber: number, signal?: AbortSignal): Promise<DrawingDocumentStoredIndexSnapshot> {
  const port = captureStore(store), payload = parseDrawingDocumentClipPoolStoragePayload(value, "application/json");
  const bytes = await readDrawingDocumentSealedBytes(port, payload, "application/json", PDF_INDEX_LIMITS.manifestBytes, signal);
  const schema = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes))?.schemaVersion;
  if (schema === "drawing-document-index.v1") {
    const manifest = parseDrawingDocumentIndexManifestBytes(bytes, sourceSha256, pageNumber);
    return {storageKind: "legacy-v1", manifest, header: manifest.header, coordinateFrame: manifest.coordinateFrame, summary: manifest.summary,
      chunks: manifest.chunks.map(c => ({ordinal: c.ordinal, firstRecord: c.firstRecord, recordCount: c.recordCount,
        decodedBytes: c.decodedBytes, bounds: [...c.bounds], kinds: [...c.kinds]})),
      ownedPayloads: [payload, ...manifest.chunks.map(c => c.payload), ...(manifest.nativeTextDirectory ? [manifest.nativeTextDirectory.payload] : [])], payload,
      manifestReadBytes: payload.sizeBytes};
  }
  if (schema !== DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA) throw new Error("Unsupported sealed PDF storage schema.");
  // The new reader re-verifies the root seal and separately binds the inner
  // storage seal. A byte/schema probe above is not itself v2 authorization.
  const {manifest, storage, reader} = await readDrawingDocumentPooledIndexManifest(port, payload, sourceSha256, pageNumber, signal);
  const snapshot: DrawingDocumentStoredIndexSnapshot = {storageKind: "clip-pool-v2", manifest, header: manifest.header, coordinateFrame: manifest.coordinateFrame, summary: manifest.summary,
    chunks: storage.chunks.map(c => ({ordinal: c.ordinal, firstRecord: c.firstOrdinal, recordCount: c.recordCount,
      decodedBytes: c.expandedBytes, bounds: [...c.bounds], kinds: [...c.kinds]})),
    ownedPayloads: [payload, manifest.storage.payload, ...storage.chunks.map(c => c.payload), ...storage.bodyPages.map(p => p.payload)],
    payload, pooledStorage: storage, manifestReadBytes: payload.sizeBytes * 2 + reader.manifestBytes};
  readers.set(snapshot, {reader, store}); return snapshot;
}

export async function readDrawingDocumentStoredIndexChunk(store: DrawingDocumentBlobStore, snapshot: DrawingDocumentStoredIndexSnapshot,
  chunkOrdinal: number, signal?: AbortSignal) {
  const port = captureStore(store);
  if (!Number.isSafeInteger(chunkOrdinal) || chunkOrdinal < 0 || chunkOrdinal >= snapshot.chunks.length)
    throw new Error("Invalid sealed PDF chunk ordinal.");
  const chunk = {...snapshot.chunks[chunkOrdinal]!};
  if (snapshot.storageKind === "legacy-v1" && snapshot.manifest.schemaVersion === "drawing-document-index.v1") {
    const original = structuredClone(snapshot.manifest.chunks[chunkOrdinal]!);
    const records = await readDrawingDocumentIndexChunk(port, original, signal);
    return {records, usage: {expandedRecords: records.length, expandedBytes: chunk.decodedBytes, encodedBytes: original.decodedBytes,
      compressedBytes: original.payload.sizeBytes, poolBytes: 0, occurrenceBytes: original.decodedBytes, manifestBytes: 0}};
  }
  if (snapshot.storageKind !== "clip-pool-v2" || snapshot.manifest.schemaVersion !== DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA)
    throw new Error("The PDF chunk storage kind changed.");
  const entry = readers.get(snapshot);
  if (!entry || entry.store !== store) throw new Error("The pooled PDF index snapshot is not open in this authorized owner request.");
  const result = await entry.reader.readChunk(chunkOrdinal, {signal});
  if (result.records.length !== chunk.recordCount || result.records[0]?.ordinal !== chunk.firstRecord
    || result.usage.expandedBytes !== chunk.decodedBytes) throw new Error("The cold pooled chunk differs from its authorized index snapshot.");
  return result;
}

/** Explicit v2-only projection. Nulls retain every excluded logical slot; all
 * original identities, canonical bytes, seals and whole-chunk usage are still
 * verified by the same request-local storage reader and codec. */
export async function readDrawingDocumentStoredIndexChunkProjection(store: DrawingDocumentBlobStore, snapshot: DrawingDocumentStoredIndexSnapshot,
  chunkOrdinal: number, projection: DrawingDocumentStoredIndexProjection, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (projection !== "exclude-clip-context.v1") throw new Error("Unsupported sealed PDF record projection.");
  captureStore(store);
  if (snapshot.storageKind !== "clip-pool-v2" || snapshot.manifest.schemaVersion !== DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA)
    throw new Error("Logical record projection requires a pooled v2 index.");
  if (!Number.isSafeInteger(chunkOrdinal) || chunkOrdinal < 0 || chunkOrdinal >= snapshot.chunks.length)
    throw new Error("Invalid sealed PDF chunk ordinal.");
  const chunk = structuredClone(snapshot.chunks[chunkOrdinal]!), entry = readers.get(snapshot);
  if (!entry || entry.store !== store) throw new Error("The pooled PDF index snapshot is not open in this authorized owner request.");
  const sealed = entry.reader.manifest.chunks[chunkOrdinal];
  if (!sealed || chunk.ordinal !== sealed.ordinal || chunk.firstRecord !== sealed.firstOrdinal
    || chunk.recordCount !== sealed.recordCount || chunk.decodedBytes !== sealed.expandedBytes
    || !isDeepStrictEqual(chunk.bounds, sealed.bounds) || !isDeepStrictEqual(chunk.kinds, sealed.kinds))
    throw new Error("The projected PDF chunk directory differs from its immutable authorized snapshot.");
  const result = await entry.reader.readChunkProjection(chunkOrdinal, {projection, signal});
  if (result.slots.length !== chunk.recordCount || result.usage.expandedRecords !== chunk.recordCount
    || result.usage.expandedBytes !== chunk.decodedBytes)
    throw new Error("The projected pooled chunk differs from its authorized logical index snapshot.");
  let materialized = 0;
  for (let i = 0; i < result.slots.length; i++) {
    const row = result.slots[i]; if (row === null) continue;
    if (!row || row.kind === "clip" || row.kind === "context" || row.ordinal !== chunk.firstRecord + i)
      throw new Error("A projected PDF record changed its kind or logical slot.");
    materialized++;
  }
  if (result.usage.retainedOutputRecords !== materialized || result.usage.omittedSlots !== chunk.recordCount - materialized
    || !Number.isSafeInteger(result.usage.materializedRecords) || result.usage.materializedRecords < materialized
    || !Number.isSafeInteger(result.usage.unmaterializedRecords) || result.usage.unmaterializedRecords < 0
    || result.usage.materializedRecords + result.usage.unmaterializedRecords !== chunk.recordCount)
    throw new Error("The projected PDF record counts changed.");
  return result;
}
