import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {gzip, gunzip} from "node:zlib";
import {promisify} from "node:util";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import type {DrawingDocumentBounds, DrawingDocumentIndexRecord, DrawingDocumentRecordKind} from "./index_types.js";
import {PDF_INDEX_LIMITS, pdfBoundsSchema} from "./index_contract.js";
import {DrawingDocumentClipPathPoolEncoder, DrawingDocumentClipPathPoolDecoder,
  DRAWING_DOCUMENT_CLIP_PATH_POOL_PROJECTION, type DrawingDocumentClipPathPoolProjection,
  serializeDrawingDocumentClipPathPoolPacket, serializeDrawingDocumentClipPathPoolRecord,
  type DrawingDocumentClipPathPoolPacket, createDrawingDocumentIndexRecordPreparation,
  prepareDrawingDocumentIndexRecord, readDrawingDocumentPreparedIndexRecord, readDrawingDocumentPreparedClipPathPoolPacket,
  type DrawingDocumentIndexRecordPreparation, type DrawingDocumentPreparedIndexRecord} from "./clip_path_pool.js";

/** Optional storage format only: the native worker stream/profile and v1 paths
 * are unchanged. A host must independently authorize the store and binding. */
export const DRAWING_DOCUMENT_CLIP_POOL_STORAGE_SCHEMA = "drawing-document-clip-pool-storage.v2" as const;
export const DRAWING_DOCUMENT_CLIP_POOL_STORAGE_LIMITS = Object.freeze({pageRows: 256, rawPageBytes: 256 * 1024,
  compressedPageBytes: PDF_INDEX_LIMITS.chunkBytes + 1024, chunks: 4096, bodyPages: 4096, payloadPages: 4096, manifestBytes: 2 * 1024 * 1024,
  records: 1_000_000, expandedBytes: 512 * 1024 * 1024, dictionaryBytes: 32 * 1024 * 1024,
  identityBytes: 256 * 1024 * 1024, referencedPages: 256, readEncodedBytes: 2 * 1024 * 1024, readPoolBytes: 2 * 1024 * 1024});
const L = DRAWING_DOCUMENT_CLIP_POOL_STORAGE_LIMITS;
export interface DrawingDocumentClipPoolStorageBinding {
  sourceSha256: string; pageNumber: number; parserProfile: string; pageFingerprint: string;
}
export interface DrawingDocumentClipPoolPayload {
  kind: "tool_result_artifact"; blobRef: string; sha256: string; sizeBytes: number; mediaType: "application/gzip" | "application/json";
}
export interface DrawingDocumentClipPoolBodyPage {
  id: string; members: number; encoding: "clip-template-gzip.v1";
  decodedBytes: number; decodedSha256: string; payload: DrawingDocumentClipPoolPayload;
}
export interface DrawingDocumentClipPoolStorageChunk {
  ordinal: number; firstOrdinal: number; recordCount: number; expandedBytes: number; recordsSha256: string;
  bounds: DrawingDocumentBounds; kinds: DrawingDocumentRecordKind[];
  encoding: "clip-pool-gzip.v1"; decodedBytes: number; decodedSha256: string;
  bodyRefs: string[]; payload: DrawingDocumentClipPoolPayload;
}
export interface DrawingDocumentClipPoolStorageManifest {
  schemaVersion: typeof DRAWING_DOCUMENT_CLIP_POOL_STORAGE_SCHEMA; binding: DrawingDocumentClipPoolStorageBinding;
  firstOrdinal: number; recordCount: number; expandedBytes: number; logicalRecordsSha256: string;
  bodyPages: DrawingDocumentClipPoolBodyPage[]; chunks: DrawingDocumentClipPoolStorageChunk[];
  coverageScope: "provided-native-record-stream"; quantityEligible: false;
}
export class DrawingDocumentClipPoolStorageError extends Error {
  constructor(readonly code: "invalid" | "capacity" | "closed" | "busy", message: string) {
    super(message); this.name = "DrawingDocumentClipPoolStorageError";
  }
}
const invalid = (message: string): never => {throw new DrawingDocumentClipPoolStorageError("invalid", message);};
const capacity = (message: string): never => {throw new DrawingDocumentClipPoolStorageError("capacity", message);};
const digest = (raw: string | Buffer) => createHash("sha256").update(raw).digest("hex");
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const compress = promisify(gzip), decompress = promisify(gunzip);
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("A clip-pool storage object is required.");
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).length !== keys.length || Object.keys(value).some(key => !keys.includes(key))) invalid("Unknown or missing clip-pool storage field.");
}
function integer(value: unknown, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || Number(value) < minimum || Number(value) > maximum) return invalid("Invalid bounded clip-pool storage count.");
  return Number(value);
}
function reduced(value: number | undefined, ceiling: number, allowZero = false) {
  return integer(value ?? ceiling, allowZero ? 0 : 1, ceiling);
}
function binding(value: unknown): DrawingDocumentClipPoolStorageBinding {
  const b = object(value); exact(b, ["sourceSha256", "pageNumber", "parserProfile", "pageFingerprint"]);
  if (!sha(b.sourceSha256) || !sha(b.pageFingerprint) || typeof b.parserProfile !== "string" || !b.parserProfile.length || b.parserProfile.length > 256)
    return invalid("Invalid source/profile/frame binding.");
  return {sourceSha256: b.sourceSha256, pageNumber: integer(b.pageNumber, 1, 500), parserProfile: b.parserProfile, pageFingerprint: b.pageFingerprint};
}
function namespace(ref: string): string {
  const match = /^(?:local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_./-]+)\/[A-Za-z0-9_-]+\/[a-f0-9]{64}$/u.exec(ref);
  if (!match || match[1]!.split("/").some(part => !part || part === "." || part === "..")) return invalid("Invalid owned clip-pool blob namespace.");
  return ref.slice(0, ref.lastIndexOf("/", ref.lastIndexOf("/") - 1));
}
function payload(value: unknown, mediaType: "application/gzip" | "application/json", expectedNamespace?: string): DrawingDocumentClipPoolPayload {
  const p = object(value); exact(p, ["kind", "blobRef", "sha256", "sizeBytes", "mediaType"]);
  if (p.kind !== "tool_result_artifact" || p.mediaType !== mediaType || !sha(p.sha256) || typeof p.blobRef !== "string"
    || p.blobRef.length > 2000 || !p.blobRef.endsWith("/" + p.sha256)) return invalid("Invalid clip-pool payload seal.");
  const ns = namespace(p.blobRef); if (expectedNamespace !== undefined && ns !== expectedNamespace) invalid("A clip-pool payload belongs to another owner namespace.");
  return {kind: "tool_result_artifact", blobRef: p.blobRef, sha256: p.sha256,
    sizeBytes: integer(p.sizeBytes, 1, mediaType === "application/json" ? L.manifestBytes : L.compressedPageBytes), mediaType};
}
/** Outer storage containers reuse the exact same payload and owner-namespace
 * validation rather than introducing another reference parser. */
export {payload as parseDrawingDocumentClipPoolStoragePayload, namespace as drawingDocumentClipPoolStorageNamespace};
function jsonBytes(raw: Buffer): unknown {
  try {return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(raw));} catch {return invalid("Invalid clip-pool JSON/UTF-8.");}
}
async function sealedBytes(store: DrawingDocumentBlobStore, p: DrawingDocumentClipPoolPayload, signal?: AbortSignal): Promise<Buffer> {
  signal?.throwIfAborted(); const pieces: Buffer[] = []; let bytes = 0; const hash = createHash("sha256");
  for await (const piece of store.stream(p.blobRef)) {
    signal?.throwIfAborted(); bytes += piece.byteLength;
    if (bytes > p.sizeBytes) invalid("A clip-pool blob exceeds its declared compressed size.");
    hash.update(piece); pieces.push(piece);
  }
  signal?.throwIfAborted(); if (bytes !== p.sizeBytes || hash.digest("hex") !== p.sha256) invalid("A clip-pool blob seal changed.");
  return Buffer.concat(pieces, bytes);
}
async function decodedPage(store: DrawingDocumentBlobStore, value: {payload: DrawingDocumentClipPoolPayload; decodedBytes: number; decodedSha256: string}, signal?: AbortSignal) {
  const raw = await decompress(await sealedBytes(store, value.payload, signal), {maxOutputLength: L.rawPageBytes}); signal?.throwIfAborted();
  if (raw.length !== value.decodedBytes || digest(raw) !== value.decodedSha256 || raw[raw.length - 1] !== 10)
    invalid("A clip-pool page failed its decoded seal.");
  return raw;
}
function boundsOf(rows: readonly DrawingDocumentIndexRecord[]): DrawingDocumentBounds {
  const first = rows[0]; if (!first) return invalid("An empty chunk has no bounds."); const out: DrawingDocumentBounds = [...first.bounds];
  for (const row of rows.slice(1)) {out[0] = Math.min(out[0], row.bounds[0]); out[1] = Math.min(out[1], row.bounds[1]);
    out[2] = Math.max(out[2], row.bounds[2]); out[3] = Math.max(out[3], row.bounds[3]);}
  return out;
}
function packetBytes(packet: DrawingDocumentClipPathPoolPacket) {return Buffer.from(serializeDrawingDocumentClipPathPoolPacket(packet) + "\n");}

/** One bounded logical chunk is encoded by the single shared codec. Definitions
 * become independently sealed pages; occurrences/end remain codec packets. No
 * decoder or geometry reconstruction algorithm is implemented in this layer. */
export function createDrawingDocumentClipPoolStorageWriter(options: {
  blobStore: DrawingDocumentBlobStore; binding: DrawingDocumentClipPoolStorageBinding; signal?: AbortSignal;
  dictionaryBytes?: number; dictionaryEntries?: number; firstOrdinal?: number;
  recordPreparation?: DrawingDocumentIndexRecordPreparation; maximumConcurrentWrites?: 1 | 2;
}) {
  const sourceStore = options.blobStore, bound = binding(options.binding), signal = options.signal;
  const store = Object.freeze({write: sourceStore.write.bind(sourceStore)});
  const suppliedPreparation = options.recordPreparation, requestedConcurrency = options.maximumConcurrentWrites;
  const preparation = suppliedPreparation === undefined ? createDrawingDocumentIndexRecordPreparation() : suppliedPreparation;
  const maximumConcurrentWrites = requestedConcurrency === undefined ? 1 : requestedConcurrency;
  if (maximumConcurrentWrites !== 1 && maximumConcurrentWrites !== 2) invalid("Only one or explicitly two bounded writes are supported.");
  const maximumDictionaryBytes = reduced(options.dictionaryBytes, L.dictionaryBytes, true), maximumEntries = reduced(options.dictionaryEntries, L.bodyPages, true);
  const firstOrdinal = integer(options.firstOrdinal ?? 0, 0, L.records - 1);
  const dictionary = new Map<string, {raw: Buffer}>(), identities = new Set<string>();
  // Indices are reserved in logical order, never in asynchronous completion order.
  const bodyPages: Array<DrawingDocumentClipPoolBodyPage | undefined> = [], chunks: Array<DrawingDocumentClipPoolStorageChunk | undefined> = [];
  const references: Array<{value?: DrawingDocumentClipPoolBodyPage | DrawingDocumentClipPoolStorageChunk}> = [];
  let chargedReferences = 0;
  const logicalHash = createHash("sha256"); let pending: DrawingDocumentPreparedIndexRecord[] = [], expandedPending = 0, rawPacketPending = 0;
  let count = 0, expandedBytes = 0, dictionaryBytes = 0, identityBytes = 0, manifestReferenceBytes = 2048, ownedNamespace: string | undefined;
  let closed = false, busy = false, drained: Promise<void> = Promise.resolve();
  const failureController = new AbortController(), writes = new Set<Promise<void>>();
  let failed = false, firstFailure: unknown;
  const check = () => {if (failed) throw firstFailure; signal?.throwIfAborted(); if (closed) throw new DrawingDocumentClipPoolStorageError("closed", "The clip-pool writer is closed.");};
  const release = () => {pending = []; dictionary.clear(); identities.clear(); dictionaryBytes = identityBytes = 0;};
  const failWrite = (error: unknown) => {
    if (!failed) {failed = true; firstFailure = error; failureController.abort(error);}
  };
  async function drainWrites() {while (writes.size) await Promise.allSettled([...writes]);}
  function chargeReferences() {
    while (chargedReferences < references.length && references[chargedReferences]!.value) {
      const bytes = Buffer.byteLength(JSON.stringify(references[chargedReferences]!.value)) + 1;
      if (manifestReferenceBytes + bytes > L.manifestBytes) capacity("The clip-pool manifest reference budget is exhausted.");
      manifestReferenceBytes += bytes; chargedReferences++;
    }
  }
  async function write(raw: Buffer, collection: string, mediaType: "application/gzip" | "application/json") {
    check(); const expected = digest(raw), value = await store.write({collection, content: raw, fileName: "sealed-clip-pool", mediaType,
      metadata: {kind: "drawing_document_clip_pool_storage", sourceSha256: bound.sourceSha256, pageNumber: bound.pageNumber}});
    check(); if (value.sha256 !== expected || value.sizeBytes !== raw.length) invalid("The clip-pool store changed its actual write bytes.");
    const p = payload({kind: "tool_result_artifact", ...value, mediaType}, mediaType, ownedNamespace); ownedNamespace ??= namespace(p.blobRef); return p;
  }
  async function enqueue(raw: Buffer, collection: string, accept: (payload: DrawingDocumentClipPoolPayload) => void) {
    // No detached unbounded queue: at most two actual write promises retain
    // compressed pages. The single ingestion operation backpressures here.
    while (writes.size >= maximumConcurrentWrites) {await Promise.race(writes); check();}
    check();
    let operation!: Promise<void>;
    operation = Promise.resolve().then(async () => {const p = await write(raw, collection, "application/gzip"); check(); accept(p); chargeReferences();})
      .catch(error => {failWrite(error); throw error;}).finally(() => {writes.delete(operation);});
    writes.add(operation); void operation.catch(() => {});
    if (maximumConcurrentWrites === 1) await operation;
  }
  async function flush() {
    if (!pending.length) return; check(); if (chunks.length >= L.chunks || chunks.length + bodyPages.length + 1 > L.payloadPages)
      capacity("The clip-pool combined body/chunk file count exceeds its fixed limit.");
    const prepared = pending, views = prepared.map(p => readDrawingDocumentPreparedIndexRecord(preparation, p));
    const rows = views.map(v => v.row), expanded = expandedPending; pending = []; expandedPending = rawPacketPending = 0;
    const rowPackets = new Map(rows.map((row, index) => [row, views[index]!.packetText + "\n"]));
    const templateTexts = new Map<DrawingDocumentClipPathPoolPacket, string>();
    const encodePacket = (packet: DrawingDocumentClipPathPoolPacket) => packet.type === "record"
      ? Buffer.from(rowPackets.get(packet.record) ?? invalid("A raw packet lost its prepared native record."))
      : templateTexts.has(packet) ? Buffer.from(templateTexts.get(packet)! + "\n") : packetBytes(packet);
    const encoder = new DrawingDocumentClipPathPoolEncoder({startOrdinal: rows[0]!.ordinal, signal, pathRecords: L.pageRows, pathBytes: L.rawPageBytes}, preparation);
    let packets: DrawingDocumentClipPathPoolPacket[] = [];
    const append = (handles: ReturnType<typeof encoder.pushPreparedPackets>) => {
      for (const handle of handles) {
        const view = readDrawingDocumentPreparedClipPathPoolPacket(preparation, handle);
        packets.push(view.packet); if (view.templateText !== undefined) templateTexts.set(view.packet, view.templateText);
      }
    };
    try {for (const row of prepared) append(encoder.pushPreparedPackets(row)); append(encoder.finishPreparedPackets());} finally {encoder.cancel();}
    const end = packets.at(-1); if (end?.type !== "end" || end.recordCount !== rows.length) return invalid("The codec did not close the complete chunk.");
    const definitions = packets.filter((p): p is Extract<DrawingDocumentClipPathPoolPacket, {type: "clip_template"}> => p.type === "clip_template");
    const fresh = definitions.filter(p => !dictionary.has(p.sha256)).map(p => ({packet: p, raw: encodePacket(p)}));
    const charge = fresh.reduce((n, p) => n + p.raw.length + 384, 0);
    if (fresh.some(p => p.raw.length > L.rawPageBytes) || dictionary.size + fresh.length > maximumEntries || dictionaryBytes + charge > maximumDictionaryBytes
      || bodyPages.length + chunks.length + fresh.length + 1 > L.payloadPages) {
      // Cache exhaustion changes storage only. Original records and codec end
      // seal are retained exactly; no evidence is skipped or truncated.
      packets = [...rows.map(record => ({type: "record" as const, record})), end];
    } else {
      for (const p of definitions) {const old = dictionary.get(p.sha256); if (old && !old.raw.equals(encodePacket(p))) invalid("A clip body digest collision cannot be shared.");}
      for (const p of fresh) {
        const index = bodyPages.length, reference: typeof references[number] = {};
        bodyPages.push(undefined); references.push(reference);
        dictionary.set(p.packet.sha256, {raw: p.raw}); dictionaryBytes += p.raw.length + 384;
        const zipped = await compress(p.raw); check();
        if (zipped.length > L.compressedPageBytes) capacity("A compressed clip body exceeds its fixed byte limit.");
        await enqueue(zipped, "clip-pool-body", payload => {const page: DrawingDocumentClipPoolBodyPage = {
          id: p.packet.sha256, members: p.packet.members.length, encoding: "clip-template-gzip.v1", decodedBytes: p.raw.length, decodedSha256: digest(p.raw), payload};
          bodyPages[index] = page; reference.value = page;});
      }
    }
    const bodyRefs = [...new Set(packets.flatMap(p => p.type === "clip_occurrence" ? [p.sha256] : []))];
    if (bodyRefs.some(id => !dictionary.has(id))) invalid("The encoded chunk references an unknown owned body page.");
    const raw = Buffer.concat(packets.filter(p => p.type !== "clip_template").map(encodePacket));
    if (raw.length > L.rawPageBytes) capacity("The encoded clip occurrence chunk exceeds its fixed raw byte limit.");
    const zipped = await compress(raw); check(); if (zipped.length > L.compressedPageBytes) capacity("The compressed clip chunk exceeds its fixed byte limit.");
    const ordinal = chunks.length, reference: typeof references[number] = {};
    chunks.push(undefined); references.push(reference);
    const chunkData = {ordinal, firstOrdinal: rows[0]!.ordinal, recordCount: rows.length,
      expandedBytes: expanded, recordsSha256: end.recordsSha256, bounds: boundsOf(rows), kinds: [...new Set(rows.map(r => r.kind))],
      encoding: "clip-pool-gzip.v1" as const, decodedBytes: raw.length, decodedSha256: digest(raw), bodyRefs};
    await enqueue(zipped, "clip-pool-chunk", payload => {const chunk = {...chunkData, payload}; chunks[ordinal] = chunk; reference.value = chunk;});
  }
  async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    check(); if (busy) throw new DrawingDocumentClipPoolStorageError("busy", "The clip-pool writer already has an active operation."); busy = true;
    let resolveDrain!: () => void; drained = new Promise<void>(resolve => {resolveDrain = resolve;});
    try {return await fn();} catch (error) {failWrite(error); closed = true; await drainWrites(); release(); throw firstFailure;}
    finally {busy = false; resolveDrain();}
  }
  async function acceptPrepared(prepared: DrawingDocumentPreparedIndexRecord) {
      const {row, text, lineBytes: bytes, packetText} = readDrawingDocumentPreparedIndexRecord(preparation, prepared);
      if (bytes > PDF_INDEX_LIMITS.lineBytes) capacity("A logical clip-pool record exceeds the original line limit.");
      if (row.ordinal !== firstOrdinal + count || row.ordinal >= L.records || identities.has(row.id)) invalid("Duplicate identity or non-contiguous original record ordinal.");
      const identityCharge = 2 * row.id.length + 128;
      if (count >= L.records || expandedBytes + bytes > L.expandedBytes || identityBytes + identityCharge > L.identityBytes) capacity("The clip-pool logical stream exceeds its fixed budget.");
      const rawPacketBytes = Buffer.byteLength(packetText) + 1;
      const last = pending.at(-1), previous = last && readDrawingDocumentPreparedIndexRecord(preparation, last).row;
      // Align prototype slices to each clip occurrence, not an unrelated global
      // 256-row boundary. Repeated paths of e.g.513/5833members then reference
      // the same ordered pages even when their source ordinals differ.
      const clipBoundary = previous && (previous.kind === "clip" || row.kind === "clip")
        && !(previous.kind === "clip" && row.kind === "clip" && previous.pathId === row.pathId
          && isDeepStrictEqual(previous.contextIds, row.contextIds));
      // Reserve the end envelope before retaining a row, even if sharing later
      // falls back to the largest permitted raw-record representation.
      if (pending.length && (clipBoundary || pending.length >= L.pageRows || rawPacketPending + rawPacketBytes + 512 > L.rawPageBytes)) await flush();
      check(); if (rawPacketBytes + 512 > L.rawPageBytes) capacity("A record cannot fit a bounded clip-pool page.");
      pending.push(prepared); expandedPending += bytes; rawPacketPending += rawPacketBytes; identities.add(row.id); identityBytes += identityCharge;
      logicalHash.update(text + "\n"); expandedBytes += bytes; count++;
    }
  return {
    failureSignal: failureController.signal,
    push(value: unknown) {return exclusive(() => acceptPrepared(prepareDrawingDocumentIndexRecord(preparation, value)));},
    pushPrepared(prepared: DrawingDocumentPreparedIndexRecord) {return exclusive(() => acceptPrepared(prepared));},
    finish() {return exclusive(async () => {
      await flush(); await drainWrites(); check(); chargeReferences();
      if (chargedReferences !== references.length || bodyPages.some(p => !p) || chunks.some(c => !c)) invalid("A pooled directory contains an unsettled physical write.");
      const manifest: DrawingDocumentClipPoolStorageManifest = {schemaVersion: DRAWING_DOCUMENT_CLIP_POOL_STORAGE_SCHEMA,
        binding: bound, firstOrdinal, recordCount: count, expandedBytes, logicalRecordsSha256: logicalHash.digest("hex"),
        bodyPages: bodyPages as DrawingDocumentClipPoolBodyPage[], chunks: chunks as DrawingDocumentClipPoolStorageChunk[],
        coverageScope: "provided-native-record-stream", quantityEligible: false};
      const raw = Buffer.from(JSON.stringify(manifest)); if (raw.length > L.manifestBytes) capacity("The sealed clip-pool manifest exceeds its byte limit.");
      const p = await write(raw, "tool-result-artifacts", "application/json"); closed = true; release();
      return {manifest: structuredClone(manifest), payload: p};
    });},
    async cancel(): Promise<void> {closed = true; await drained; await drainWrites(); release();}
  };
}

function parseManifest(value: unknown, expected: DrawingDocumentClipPoolStorageBinding, ns: string): DrawingDocumentClipPoolStorageManifest {
  const m = object(value); exact(m, ["schemaVersion", "binding", "firstOrdinal", "recordCount", "expandedBytes", "logicalRecordsSha256", "bodyPages", "chunks", "coverageScope", "quantityEligible"]);
  if (m.schemaVersion !== DRAWING_DOCUMENT_CLIP_POOL_STORAGE_SCHEMA || m.coverageScope !== "provided-native-record-stream" || m.quantityEligible !== false
    || !isDeepStrictEqual(binding(m.binding), expected) || !sha(m.logicalRecordsSha256)) return invalid("The clip-pool manifest belongs to another source/profile/frame or schema.");
  const firstOrdinal = integer(m.firstOrdinal, 0, L.records - 1), recordCount = integer(m.recordCount, 0, L.records);
  const expandedBytes = integer(m.expandedBytes, 0, L.expandedBytes);
  if (firstOrdinal + recordCount > L.records || !Array.isArray(m.bodyPages) || m.bodyPages.length > L.bodyPages || !Array.isArray(m.chunks)
    || m.chunks.length > L.chunks || m.bodyPages.length + m.chunks.length > L.payloadPages)
    return invalid("Invalid clip-pool manifest coverage.");
  const bodyIds = new Set<string>();
  const bodyPages = m.bodyPages.map(value => {
    const b = object(value); exact(b, ["id", "members", "encoding", "decodedBytes", "decodedSha256", "payload"]);
    if (!sha(b.id) || bodyIds.has(b.id) || b.encoding !== "clip-template-gzip.v1" || !sha(b.decodedSha256)) return invalid("Invalid or duplicate clip body page.");
    bodyIds.add(b.id); return {id: b.id, members: integer(b.members, 1, L.pageRows), encoding: "clip-template-gzip.v1" as const,
      decodedBytes: integer(b.decodedBytes, 1, L.rawPageBytes), decodedSha256: b.decodedSha256, payload: payload(b.payload, "application/gzip", ns)};
  });
  let next = firstOrdinal, logicalBytes = 0; const usedBodies = new Set<string>();
  const chunks = m.chunks.map((value, ordinal) => {
    const c = object(value); exact(c, ["ordinal", "firstOrdinal", "recordCount", "expandedBytes", "recordsSha256", "bounds", "kinds", "encoding", "decodedBytes", "decodedSha256", "bodyRefs", "payload"]);
    if (c.ordinal !== ordinal || c.firstOrdinal !== next || c.encoding !== "clip-pool-gzip.v1" || !sha(c.recordsSha256) || !sha(c.decodedSha256)
      || !Array.isArray(c.bodyRefs) || c.bodyRefs.length > L.referencedPages || c.bodyRefs.some(id => typeof id !== "string" || !bodyIds.has(id))
      || new Set(c.bodyRefs).size !== c.bodyRefs.length || !Array.isArray(c.kinds) || !c.kinds.length || c.kinds.length > 5
      || c.kinds.some(k => !["clip", "context", "image", "text", "vector"].includes(k)) || new Set(c.kinds).size !== c.kinds.length)
      return invalid("Invalid clip-pool chunk directory or body reference.");
    const rows = integer(c.recordCount, 1, L.pageRows), expanded = integer(c.expandedBytes, 1, L.rawPageBytes);
    next += rows; logicalBytes += expanded; for (const id of c.bodyRefs) usedBodies.add(String(id));
    return {ordinal, firstOrdinal: Number(c.firstOrdinal), recordCount: rows, expandedBytes: expanded, recordsSha256: c.recordsSha256,
      bounds: pdfBoundsSchema.parse(c.bounds), kinds: c.kinds as DrawingDocumentRecordKind[], encoding: "clip-pool-gzip.v1" as const,
      decodedBytes: integer(c.decodedBytes, 1, L.rawPageBytes), decodedSha256: c.decodedSha256, bodyRefs: c.bodyRefs as string[], payload: payload(c.payload, "application/gzip", ns)};
  });
  if (next !== firstOrdinal + recordCount || logicalBytes !== expandedBytes || usedBodies.size !== bodyIds.size) return invalid("The clip-pool manifest counts or used dictionary coverage disagree.");
  return {schemaVersion: DRAWING_DOCUMENT_CLIP_POOL_STORAGE_SCHEMA, binding: expected, firstOrdinal, recordCount, expandedBytes,
    logicalRecordsSha256: m.logicalRecordsSha256, bodyPages, chunks, coverageScope: "provided-native-record-stream", quantityEligible: false};
}
export async function readDrawingDocumentClipPoolStorageManifest(store: DrawingDocumentBlobStore, value: unknown,
  expectedBinding: DrawingDocumentClipPoolStorageBinding, signal?: AbortSignal): Promise<DrawingDocumentClipPoolStorageManifest> {
  const p = payload(value, "application/json"), expected = binding(expectedBinding);
  return parseManifest(jsonBytes(await sealedBytes(store, p, signal)), expected, namespace(p.blobRef));
}

export interface DrawingDocumentClipPoolStorageReadOptions {
  signal?: AbortSignal; maximumExpandedBytes?: number; maximumRecords?: number; maximumEncodedBytes?: number; maximumPoolBytes?: number;
}
export interface DrawingDocumentClipPoolStorageProjectionReadOptions extends DrawingDocumentClipPoolStorageReadOptions {
  projection: DrawingDocumentClipPathPoolProjection;
}
export interface DrawingDocumentClipPoolStorageChunkUsage {
  expandedRecords: number; expandedBytes: number; encodedBytes: number; compressedBytes: number; poolBytes: number; occurrenceBytes: number;
  bodyPages: number; occurrenceChunks: number; chunkComplete: true; documentComplete: false;
}
export interface DrawingDocumentClipPoolStorageChunkProjection {
  /** Positional logical slots, never a shortened full-record result. */
  slots: (DrawingDocumentIndexRecord | null)[];
  usage: DrawingDocumentClipPoolStorageChunkUsage & {materializedRecords: number; unmaterializedRecords: number;
    retainedOutputRecords: number; omittedSlots: number; templateOccurrenceParses: number};
}
type FullChunk = {records: DrawingDocumentIndexRecord[]; usage: DrawingDocumentClipPoolStorageChunkUsage};
function readLimits(options: DrawingDocumentClipPoolStorageReadOptions) {
  return Object.freeze({expanded: reduced(options.maximumExpandedBytes, L.rawPageBytes), records: reduced(options.maximumRecords, L.pageRows),
    encoded: reduced(options.maximumEncodedBytes, L.readEncodedBytes), pool: reduced(options.maximumPoolBytes, L.readPoolBytes)});
}
function readManifestChunk(store: DrawingDocumentBlobStore, manifest: DrawingDocumentClipPoolStorageManifest,
  chunkOrdinal: number, limits: ReturnType<typeof readLimits>, signal?: AbortSignal): Promise<FullChunk>;
function readManifestChunk(store: DrawingDocumentBlobStore, manifest: DrawingDocumentClipPoolStorageManifest,
  chunkOrdinal: number, limits: ReturnType<typeof readLimits>, signal: AbortSignal | undefined, projection: DrawingDocumentClipPathPoolProjection): Promise<DrawingDocumentClipPoolStorageChunkProjection>;
async function readManifestChunk(store: DrawingDocumentBlobStore, manifest: DrawingDocumentClipPoolStorageManifest,
  chunkOrdinal: number, limits: ReturnType<typeof readLimits>, signal?: AbortSignal, projection?: DrawingDocumentClipPathPoolProjection): Promise<FullChunk | DrawingDocumentClipPoolStorageChunkProjection> {
  signal?.throwIfAborted();
  const ordinal = integer(chunkOrdinal, 0, Math.max(0, manifest.chunks.length - 1)), chunk = manifest.chunks[ordinal];
  if (!chunk) return invalid("The requested clip-pool chunk does not exist.");
  const pages = chunk.bodyRefs.map(id => manifest.bodyPages.find(p => p.id === id)!);
  const compressedBytes = chunk.payload.sizeBytes + pages.reduce((n, p) => n + p.payload.sizeBytes, 0), poolBytes = pages.reduce((n, p) => n + p.decodedBytes, 0);
  const encodedBytes = chunk.decodedBytes + poolBytes;
  if (chunk.expandedBytes > limits.expanded || chunk.recordCount > limits.records || encodedBytes > limits.encoded || poolBytes > limits.pool
    || compressedBytes > L.readEncodedBytes)
    capacity("The cold clip-pool read exceeds its precharged logical, encoded or dictionary budget.");
  const raw = await decodedPage(store, chunk, signal), lines = new TextDecoder("utf-8", {fatal: true}).decode(raw).slice(0, -1).split("\n");
  if (!lines.length || lines.length > chunk.recordCount + 1) invalid("The clip-pool packet count is invalid.");
  const packets = lines.map(line => jsonBytes(Buffer.from(line))), actualRefs = [...new Set(packets.flatMap(p => {
    const packet = object(p); if (packet.type === "clip_template") return invalid("Template bytes must come from the exact sealed body pages.");
    return packet.type === "clip_occurrence" ? [packet.sha256] : [];
  }))];
  if (!isDeepStrictEqual(actualRefs, chunk.bodyRefs)) invalid("The occurrence chunk references a different dictionary.");
  const decoder = new DrawingDocumentClipPathPoolDecoder({startOrdinal: chunk.firstOrdinal, records: chunk.recordCount,
    pathRecords: L.pageRows, pathBytes: chunk.expandedBytes, signal});
  const rows: DrawingDocumentIndexRecord[] = []; let expanded = 0;
  try {
    for (const page of pages) {
      signal?.throwIfAborted(); const bytes = await decodedPage(store, page, signal), packet = object(jsonBytes(bytes));
      if (packet.type !== "clip_template" || packet.sha256 !== page.id || !Array.isArray(packet.members) || packet.members.length !== page.members)
        invalid("A sealed dictionary page is not the declared template.");
      if ((projection ? decoder.pushProjection(packet).slots : decoder.push(packet)).length) invalid("A body page cannot inject native records.");
    }
    if (projection) {
      const slots: (DrawingDocumentIndexRecord | null)[] = [], kinds: DrawingDocumentRecordKind[] = [];
      let expandedBytes = 0, actualBounds: DrawingDocumentBounds | null = null, materializedRecords = 0, retainedOutputRecords = 0, templateOccurrenceParses = 0;
      for (const packet of packets) {
        signal?.throwIfAborted(); const batch = decoder.pushProjection(packet), usage = batch.usage;
        if (usage.firstOrdinal !== chunk.firstOrdinal + slots.length || usage.expandedRecords !== batch.slots.length)
          invalid("The projected logical slots changed their original ordinals.");
        if (slots.length + usage.expandedRecords > chunk.recordCount || expandedBytes + usage.expandedBytes > chunk.expandedBytes)
          capacity("A clip-pool occurrence exceeds its declared logical expansion.");
        slots.push(...batch.slots); expandedBytes += usage.expandedBytes; materializedRecords += usage.materializedRecords;
        retainedOutputRecords += usage.retainedOutputRecords;
        templateOccurrenceParses += usage.templateOccurrenceParses;
        if (usage.bounds) {
          const box = usage.bounds;
          if (!actualBounds) actualBounds = [...box];
          else {actualBounds[0] = Math.min(actualBounds[0], box[0]); actualBounds[1] = Math.min(actualBounds[1], box[1]);
            actualBounds[2] = Math.max(actualBounds[2], box[2]); actualBounds[3] = Math.max(actualBounds[3], box[3]);}
        }
        for (const kind of usage.kinds) if (!kinds.includes(kind)) kinds.push(kind);
      }
      decoder.finish(chunk.recordCount); const end = object(packets.at(-1));
      if (end.type !== "end" || end.recordsSha256 !== chunk.recordsSha256 || slots.length !== chunk.recordCount || expandedBytes !== chunk.expandedBytes
        || !actualBounds || !actualBounds.every((n, i) => n === chunk.bounds[i]) || !isDeepStrictEqual(kinds, chunk.kinds))
        invalid("The projected full logical chunk seal, bounds or kinds changed.");
      signal?.throwIfAborted();
      return {slots, usage: {expandedRecords: slots.length, expandedBytes, encodedBytes, compressedBytes, poolBytes, occurrenceBytes: chunk.decodedBytes,
        bodyPages: pages.length, occurrenceChunks: 1, chunkComplete: true, documentComplete: false,
        materializedRecords, unmaterializedRecords: slots.length - materializedRecords,
        retainedOutputRecords, omittedSlots: slots.length - retainedOutputRecords, templateOccurrenceParses}};
    }
    for (const packet of packets) {
      signal?.throwIfAborted();
      for (const row of decoder.push(packet)) {
        const bytes = Buffer.byteLength(serializeDrawingDocumentClipPathPoolRecord(row)) + 1;
        if (rows.length + 1 > chunk.recordCount || expanded + bytes > chunk.expandedBytes) capacity("A clip-pool occurrence exceeds its declared logical expansion.");
        expanded += bytes; rows.push(row);
      }
    }
    decoder.finish(chunk.recordCount);
    const end = object(packets.at(-1));
    if (end.type !== "end" || end.recordsSha256 !== chunk.recordsSha256 || rows.length !== chunk.recordCount || expanded !== chunk.expandedBytes)
      invalid("The clip-pool logical chunk seal changed.");
    const actualBounds = boundsOf(rows), actualKinds = [...new Set(rows.map(row => row.kind))];
    if (!actualBounds.every((n, i) => n === chunk.bounds[i]) || !isDeepStrictEqual(actualKinds, chunk.kinds)) invalid("The clip-pool chunk pruning bounds or kinds changed.");
    signal?.throwIfAborted();
    return {records: rows, usage: {expandedRecords: rows.length, expandedBytes: expanded, encodedBytes, compressedBytes, poolBytes, occurrenceBytes: chunk.decodedBytes,
      bodyPages: pages.length, occurrenceChunks: 1, chunkComplete: true as const, documentComplete: false as const}};
  } finally {decoder.cancel();}
}

/** Cold random read retains its original API and usage. Both entry points use
 * the same sealed page reader/codec; this path still verifies its directory for
 * every call, as existing callers expect. */
export async function readDrawingDocumentClipPoolStorageChunk(store: DrawingDocumentBlobStore, value: unknown,
  expectedBinding: DrawingDocumentClipPoolStorageBinding, chunkOrdinal: number, options: DrawingDocumentClipPoolStorageReadOptions = {}) {
  const signal = options.signal; signal?.throwIfAborted(); const limits = readLimits(options);
  const manifest = await readDrawingDocumentClipPoolStorageManifest(store, value, expectedBinding, signal);
  return readManifestChunk(store, manifest, chunkOrdinal, limits, signal);
}

function immutable<T>(value: T): T {
  if (value && typeof value === "object") {for (const child of Object.values(value)) immutable(child); Object.freeze(value);}
  return value;
}

/** An independently authorized, request-local directory snapshot. Hosts keep
 * this reader inside one owner lease and discard/cancel it when that request
 * ends. It retains no open file handle and no decoded body or record cache. */
export async function openDrawingDocumentClipPoolStorageReader(store: DrawingDocumentBlobStore, value: unknown,
  expectedBinding: DrawingDocumentClipPoolStorageBinding, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!store || typeof store.stream !== "function") invalid("An authorized clip-pool read port is required.");
  // Capture authority and every scalar before the first await. Later changes to
  // a host/caller object cannot replace the source, namespace or active port.
  const stream = store.stream.bind(store), p = payload(value, "application/json"), expected = binding(expectedBinding), defaults = readLimits({});
  const port: DrawingDocumentBlobStore = Object.freeze({stream, write: async () => invalid("A request reader cannot write index blobs.")});
  const snapshot = immutable(structuredClone(await readDrawingDocumentClipPoolStorageManifest(port, p, expected, signal)));
  signal?.throwIfAborted();
  const canceled = new AbortController(); let closed = false, active = false, drained: Promise<void> = Promise.resolve();
  return Object.freeze({
    manifest: snapshot, manifestBytes: p.sizeBytes,
    async readChunk(ordinal: number, options: DrawingDocumentClipPoolStorageReadOptions = {}) {
      if (closed) throw new DrawingDocumentClipPoolStorageError("closed", "The request-local clip-pool reader is closed.");
      const chosen = readLimits(options), limits = Object.freeze({expanded: Math.min(defaults.expanded, chosen.expanded),
        records: Math.min(defaults.records, chosen.records), encoded: Math.min(defaults.encoded, chosen.encoded), pool: Math.min(defaults.pool, chosen.pool)});
      const localSignal = options.signal;
      const combined = AbortSignal.any([canceled.signal, ...(signal ? [signal] : []), ...(localSignal ? [localSignal] : [])]); combined.throwIfAborted();
      if (active) throw new DrawingDocumentClipPoolStorageError("busy", "The request-local reader already has an active chunk read.");
      active = true; let resolveDrain!: () => void; drained = new Promise<void>(resolve => {resolveDrain = resolve;});
      try {const result = await readManifestChunk(port, snapshot, ordinal, limits, combined); return {...result, usage: {...result.usage, manifestBytes: 0}};}
      finally {active = false; resolveDrain();}
    },
    async readChunkProjection(ordinal: number, options: DrawingDocumentClipPoolStorageProjectionReadOptions) {
      if (closed) throw new DrawingDocumentClipPoolStorageError("closed", "The request-local clip-pool reader is closed.");
      if (!options || options.projection !== DRAWING_DOCUMENT_CLIP_PATH_POOL_PROJECTION) invalid("Unknown explicit clip-pool projection.");
      const chosen = readLimits(options), limits = Object.freeze({expanded: Math.min(defaults.expanded, chosen.expanded),
        records: Math.min(defaults.records, chosen.records), encoded: Math.min(defaults.encoded, chosen.encoded), pool: Math.min(defaults.pool, chosen.pool)});
      const localSignal = options.signal;
      const combined = AbortSignal.any([canceled.signal, ...(signal ? [signal] : []), ...(localSignal ? [localSignal] : [])]); combined.throwIfAborted();
      if (active) throw new DrawingDocumentClipPoolStorageError("busy", "The request-local reader already has an active chunk read.");
      active = true; let resolveDrain!: () => void; drained = new Promise<void>(resolve => {resolveDrain = resolve;});
      try {const result = await readManifestChunk(port, snapshot, ordinal, limits, combined, DRAWING_DOCUMENT_CLIP_PATH_POOL_PROJECTION);
        return {...result, usage: {...result.usage, manifestBytes: 0}};}
      finally {active = false; resolveDrain();}
    },
    cancel(): Promise<void> {closed = true; canceled.abort(); return drained;}
  });
}
