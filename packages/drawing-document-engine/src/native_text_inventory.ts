import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import type {DrawingDocumentIndexHeader, DrawingDocumentIndexRecord, DrawingDocumentTextRecord} from "./index_types.js";
import type {DrawingDocumentPooledIndexManifest} from "./pooled_index.js";
import {PDF_INDEX_LIMITS, parsePdfIndexHeader, parsePdfIndexRecord, parsePdfIndexSummary} from "./index_contract.js";
import {readDrawingDocumentSealedBytes} from "./index_storage.js";
import {serializeDrawingDocumentClipPathPoolRecord} from "./clip_path_pool.js";
import {parseDrawingDocumentClipPoolStoragePayload, drawingDocumentClipPoolStorageNamespace,
  type DrawingDocumentClipPoolPayload} from "./clip_pool_storage.js";

/** This is an independently qualified production inventory, not the old P2
 * line directory and not proof that every visible mark is native text. */
export const DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_SCHEMA = "drawing-document-native-text-inventory.v1" as const;
export const DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER = "native-text-inventory-producer.v1:all-kind-canonical-stream-exact-footer" as const;
export const DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_LIMITS = Object.freeze({textRecords: 512, bytes: 2 * 1024 * 1024,
  recordBytes: PDF_INDEX_LIMITS.lineBytes, streamRecords: PDF_INDEX_LIMITS.records, streamBytes: PDF_INDEX_LIMITS.outputBytes});
const L = DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_LIMITS;
export class DrawingDocumentNativeTextInventoryError extends Error {
  constructor(readonly code: "integrity" | "unsupported_producer" | "closed" | "capacity", message: string) {
    super(message); this.name = "DrawingDocumentNativeTextInventoryError";
  }
}
const fail = (message: string): never => {throw new DrawingDocumentNativeTextInventoryError("integrity", message);};
const sha = z.string().regex(/^[a-f0-9]{64}$/u), count = z.number().int().min(0).max(PDF_INDEX_LIMITS.records);
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const descriptorSchema = z.object({schemaVersion: z.literal(DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_SCHEMA),
  producerProfile: z.literal(DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER), payload: z.unknown(), recordCount: count,
  textRecordCount: count.max(L.textRecords), textCharacters: z.number().int().min(0).max(10_000_000), logicalRecordsSha256: sha}).strict();
export interface DrawingDocumentNativeTextInventoryDescriptor {
  schemaVersion: typeof DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_SCHEMA;
  producerProfile: typeof DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER;
  payload: DrawingDocumentClipPoolPayload; recordCount: number; textRecordCount: number; textCharacters: number; logicalRecordsSha256: string;
}
export interface DrawingDocumentNativeTextInventoryQualification {
  schemaVersion: "drawing-document-native-text-inventory-qualification.v1"; status: "producer_contract_qualified";
  producerProfile: typeof DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER; indexSchema: "drawing-document-index.v2";
  parserProfiles: readonly string[]; qualificationReceiptSha256: string;
  verification: "validated-original-production-stream"; scope: string;
}
const qualificationSchema = z.object({schemaVersion: z.literal("drawing-document-native-text-inventory-qualification.v1"),
  status: z.literal("producer_contract_qualified"), producerProfile: z.literal(DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER),
  indexSchema: z.literal("drawing-document-index.v2"), parserProfiles: z.array(z.string().min(1).max(256)).min(1).max(8),
  qualificationReceiptSha256: sha, verification: z.literal("validated-original-production-stream"), scope: z.string().trim().min(1).max(2048)}).strict();
function qualification(profile: string, values: readonly DrawingDocumentNativeTextInventoryQualification[]) {
  try {
    const parsed = z.array(qualificationSchema).max(8).parse(values), profiles = new Set<string>();
    for (const q of parsed) for (const p of q.parserProfiles) {if (profiles.has(p)) throw new Error("Duplicate producer profile grant."); profiles.add(p);}
    const q = parsed.find(value => value.parserProfiles.includes(profile)); if (!q) throw new Error("No exact profile grant."); return q;
  } catch {throw new DrawingDocumentNativeTextInventoryError("unsupported_producer", "The exact native text inventory producer and parser profile have no independent operator-owned qualification.");}
}
/** Used by a host before enabling production. It accepts only the new exact
 * operator-owned inventory grants; legacy directory receipts are unrelated. */
export {qualification as requireDrawingDocumentNativeTextInventoryQualification};
function captureStore(value: DrawingDocumentBlobStore): DrawingDocumentBlobStore {
  if (!value || typeof value.stream !== "function" || typeof value.write !== "function") return fail("An authorized inventory blob store is required.");
  return Object.freeze({stream: value.stream.bind(value), write: value.write.bind(value)});
}
function scalarCount(text: string) {
  let result = 0;
  for (const cp of text) {if (cp.length === 1 && cp.charCodeAt(0) >= 0xd800 && cp.charCodeAt(0) <= 0xdfff) fail("Native text contains an unpaired Unicode surrogate."); result++;}
  return result;
}
function textIdentity(header: DrawingDocumentIndexHeader, row: DrawingDocumentTextRecord) {
  const expected = "pdf-text:" + hash(JSON.stringify(["drawing-document-index.v1", header.sourceSha256, header.pageNumber,
    header.parserProfile, "text", row.blockNumber, row.lineNumber, row.spanNumber, row.partNumber]));
  if (row.id !== expected) fail("The native text ID does not match its immutable source/page/profile lineage.");
  const scalars = scalarCount(row.text);
  if (row.glyphs) {
    if (row.glyphs.some(glyph => scalarCount(glyph.unicode) !== 1) || row.glyphs.map(glyph => glyph.unicode).join("") !== row.text)
      fail("Native glyph Unicode differs from its original text record.");
  }
  return scalars;
}
const countsFor = () => ({vector: 0, clip: 0, context: 0, image: 0, text: 0});
function countsMatch(summary: DrawingDocumentPooledIndexManifest["summary"], counts: ReturnType<typeof countsFor>, records: number, scalars: number) {
  if (summary.recordCount !== records || summary.segmentCount !== counts.vector || summary.clipCount !== counts.clip
    || summary.contextCount !== counts.context || summary.imageCount !== counts.image || summary.textCount !== counts.text || summary.textCharacters !== scalars)
    fail("The independent all-kind native inventory counters disagree with the exact footer.");
}
function binding(manifest: DrawingDocumentPooledIndexManifest, payload: DrawingDocumentClipPoolPayload) {
  return {outerManifestSha256: payload.sha256, innerManifestSha256: manifest.storage.payload.sha256,
    sourceSha256: manifest.header.sourceSha256, pageNumber: manifest.header.pageNumber, parserProfile: manifest.header.parserProfile,
    coordinateFrame: structuredClone(manifest.coordinateFrame), logicalRecordsSha256: manifest.storage.logicalRecordsSha256,
    logicalRecordBytes: manifest.storage.expandedBytes};
}
async function checkedOuter(store: DrawingDocumentBlobStore, payload: DrawingDocumentClipPoolPayload,
  expected: DrawingDocumentPooledIndexManifest, signal?: AbortSignal) {
  // Loading the existing strict parser here avoids an eager runtime cycle when
  // the pooled builder later adopts this optional production module.
  const {parseDrawingDocumentPooledIndexManifestBytes: parse} = await import("./pooled_index.js"); signal?.throwIfAborted();
  const normalized = parse(Buffer.from(JSON.stringify(expected)), expected.header.sourceSha256, expected.header.pageNumber);
  const bytes = await readDrawingDocumentSealedBytes(store, payload, "application/json", PDF_INDEX_LIMITS.manifestBytes, signal);
  const actual = parse(bytes, normalized.header.sourceSha256, normalized.header.pageNumber);
  if (!isDeepStrictEqual(actual, normalized)) fail("The actual sealed outer index differs from its independently expected manifest.");
  parseDrawingDocumentClipPoolStoragePayload(actual.storage.payload, "application/json", drawingDocumentClipPoolStorageNamespace(payload.blobRef));
  return actual;
}

export interface DrawingDocumentNativeTextInventoryFinishOptions {
  outerManifest: DrawingDocumentPooledIndexManifest; outerPayload: DrawingDocumentClipPoolPayload;
  storageLogicalRecordsSha256: string; blobStore: DrawingDocumentBlobStore; revalidateSource: () => Promise<void>;
}
/** Feed each already validated original stream record exactly once. The host
 * calls finish only after the native stream/footer AND actual child close0,
 * pooled storage finalization and the independent outer write have succeeded.
 * This object does not create a qualification or accept an asserted close flag. */
export function createDrawingDocumentNativeTextInventoryProducer(options: {header: DrawingDocumentIndexHeader; signal?: AbortSignal}) {
  const header = parsePdfIndexHeader(structuredClone(options.header)), signal = options.signal;
  signal?.throwIfAborted();
  const canceled = new AbortController(), combined = AbortSignal.any([canceled.signal, ...(signal ? [signal] : [])]);
  const fullHash = createHash("sha256"), textHash = createHash("sha256"), counts = countsFor(), ids = new Set<string>();
  let recordCount = 0, logicalBytes = 0, scalars = 0, retainedBytes = 2, overflow = false;
  let texts: string[] = [], state: "collecting" | "finishing" | "finished" | "closed" = "collecting", drained: Promise<void> = Promise.resolve();
  const clear = () => {texts = []; ids.clear(); retainedBytes = 2;};
  const check = () => combined.throwIfAborted();
  return Object.freeze({
    add(value: DrawingDocumentIndexRecord) {
      check(); if (state !== "collecting") throw new DrawingDocumentNativeTextInventoryError("closed", "The native inventory producer is not collecting.");
      const row = parsePdfIndexRecord(value), line = serializeDrawingDocumentClipPathPoolRecord(row), bytes = Buffer.byteLength(line) + 1;
      if (row.ordinal !== recordCount) fail("Native inventory rows are missing, repeated or out of order.");
      if (recordCount + 1 > L.streamRecords || logicalBytes + bytes > L.streamBytes || bytes - 1 > L.recordBytes)
        throw new DrawingDocumentNativeTextInventoryError("capacity", "The original native stream exceeds its unchanged record/byte budget.");
      if (row.kind === "text") {
        scalars += textIdentity(header, row);
        if (!overflow) {
          if (ids.has(row.id)) fail("Duplicate native text identity in the original stream.");
          const nextBytes = retainedBytes + Buffer.byteLength(line) + (texts.length ? 1 : 0);
          if (texts.length >= L.textRecords || nextBytes > L.bytes) {overflow = true; clear();}
          else {ids.add(row.id); texts.push(line); retainedBytes = nextBytes; textHash.update(line + "\n");}
        }
      }
      fullHash.update(line + "\n"); logicalBytes += bytes; recordCount++; counts[row.kind]++;
    },
    finish(value: DrawingDocumentNativeTextInventoryFinishOptions): Promise<DrawingDocumentNativeTextInventoryDescriptor | null> {
      check(); if (state !== "collecting") throw new DrawingDocumentNativeTextInventoryError("closed", "The native inventory producer cannot finish again.");
      // Capture every caller value/port before the first asynchronous boundary.
      const expected = structuredClone(value.outerManifest), outer = parseDrawingDocumentClipPoolStoragePayload(value.outerPayload, "application/json"),
        port = captureStore(value.blobStore), revalidateSource = value.revalidateSource, storageHash = sha.parse(value.storageLogicalRecordsSha256);
      if (typeof revalidateSource !== "function") return fail("Current source revalidation is required.");
      const actualFullHash = fullHash.digest("hex"), actualTextHash = textHash.digest("hex"); state = "finishing";
      const run = (async () => {
        check(); const manifest = await checkedOuter(port, outer, expected, combined); check();
        if (!isDeepStrictEqual(JSON.parse(JSON.stringify(header)), manifest.header)) fail("The native inventory belongs to a different source header.");
        const summary = parsePdfIndexSummary(manifest.summary); countsMatch(summary, counts, recordCount, scalars);
        if (storageHash !== actualFullHash || manifest.storage.logicalRecordsSha256 !== actualFullHash
          || manifest.storage.recordCount !== recordCount || manifest.storage.expandedBytes !== logicalBytes)
          fail("The native inventory does not bind the exact complete canonical storage stream.");
        await revalidateSource(); check(); if (overflow) return null;
        const metadata = {schemaVersion: DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_SCHEMA,
          producerProfile: DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER, binding: binding(manifest, outer), summary,
          textRecordsSha256: actualTextHash, textRecordBytes: retainedBytes,
          verification: "validated-original-production-stream", coverageScope: "provided-native-text-fragments", quantityEligible: false};
        const prefix = JSON.stringify(metadata).slice(0, -1) + ',"records":[';
        const sizeBytes = Buffer.byteLength(prefix) + retainedBytes - 2 + 2; // final ]}
        if (sizeBytes > L.bytes) {overflow = true; clear(); return null;}
        const bytes = Buffer.from(prefix + texts.join(",") + "]}"), expectedSha = hash(bytes); check();
        const saved = await port.write({collection: "pdf-native-text-inventory", content: bytes,
          fileName: `pdf-native-text-inventory-${header.sourceSha256}-${header.pageNumber}.json`, mediaType: "application/json",
          metadata: {kind: "drawing_document_native_text_inventory", sourceSha256: header.sourceSha256, pageNumber: header.pageNumber,
            producerProfile: DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER}});
        // Never race an abort against a pending write: cancel waits for its real
        // settlement and no descriptor can escape after revocation/cancellation.
        check(); await revalidateSource(); check();
        if (bytes.length !== sizeBytes || hash(bytes) !== expectedSha || saved.sha256 !== expectedSha || saved.sizeBytes !== sizeBytes)
          fail("The native inventory storage changed its sealed bytes.");
        const payload = parseDrawingDocumentClipPoolStoragePayload({kind: "tool_result_artifact", ...saved, mediaType: "application/json"}, "application/json",
          drawingDocumentClipPoolStorageNamespace(outer.blobRef));
        const descriptor: DrawingDocumentNativeTextInventoryDescriptor = {schemaVersion: DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_SCHEMA,
          producerProfile: DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER, payload, recordCount,
          textRecordCount: counts.text, textCharacters: scalars, logicalRecordsSha256: actualFullHash};
        return descriptor;
      })();
      const result = run.finally(() => {clear(); if (state !== "closed") state = "finished";});
      drained = result.then(() => undefined, () => undefined); return result;
    },
    cancel(): Promise<void> {state = "closed"; canceled.abort(); clear(); return drained;}
  });
}

export async function readDrawingDocumentNativeTextInventory(options: {
  store: DrawingDocumentBlobStore; descriptor: DrawingDocumentNativeTextInventoryDescriptor;
  expectedOuterPayload: DrawingDocumentClipPoolPayload; expectedManifest: DrawingDocumentPooledIndexManifest; namespace: string;
  qualifications: readonly DrawingDocumentNativeTextInventoryQualification[]; signal?: AbortSignal;
}) {
  const port = captureStore(options.store), signal = options.signal, expected = structuredClone(options.expectedManifest), namespace = options.namespace;
  signal?.throwIfAborted();
  const parsed = descriptorSchema.parse(structuredClone(options.descriptor)), descriptor: DrawingDocumentNativeTextInventoryDescriptor = {
    ...parsed, payload: parseDrawingDocumentClipPoolStoragePayload(parsed.payload, "application/json", namespace)};
  const outer = parseDrawingDocumentClipPoolStoragePayload(options.expectedOuterPayload, "application/json", namespace);
  const q = qualification(expected.header.parserProfile, options.qualifications);
  const manifest = await checkedOuter(port, outer, expected, signal); signal?.throwIfAborted();
  const raw = await readDrawingDocumentSealedBytes(port, descriptor.payload, "application/json", L.bytes, signal);
  let body: Record<string, unknown>;
  try {body = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(raw));} catch {return fail("The native inventory has invalid JSON or UTF-8.");}
  const keys = ["schemaVersion", "producerProfile", "binding", "summary", "textRecordsSha256", "textRecordBytes", "verification", "coverageScope", "quantityEligible", "records"];
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== keys.length || Object.keys(body).some(key => !keys.includes(key))
    || body.schemaVersion !== DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_SCHEMA || body.producerProfile !== DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER
    || body.verification !== "validated-original-production-stream" || body.coverageScope !== "provided-native-text-fragments" || body.quantityEligible !== false
    || !Array.isArray(body.records) || body.records.length > L.textRecords
    || !isDeepStrictEqual(body.binding, binding(manifest, outer)) || !isDeepStrictEqual(body.summary, manifest.summary))
    return fail("The sealed native inventory does not bind its exact authorized index/source/frame/footer.");
  const summary = manifest.summary;
  if (descriptor.recordCount !== summary.recordCount || descriptor.textRecordCount !== summary.textCount
    || descriptor.textCharacters !== summary.textCharacters || descriptor.logicalRecordsSha256 !== manifest.storage.logicalRecordsSha256)
    return fail("The private inventory descriptor disagrees with the exact native index.");
  const records: DrawingDocumentTextRecord[] = [], ids = new Set<string>(), digest = createHash("sha256");
  let priorOrdinal = -1, scalars = 0, recordBytes = 2;
  for (const candidate of body.records) {
    signal?.throwIfAborted(); const row = parsePdfIndexRecord(candidate);
    if (row.kind !== "text") return fail("The native inventory contains a non-text record.");
    if (row.ordinal <= priorOrdinal || row.ordinal >= summary.recordCount || ids.has(row.id)) return fail("The native text inventory has repeated or unordered records.");
    const line = serializeDrawingDocumentClipPathPoolRecord(row), bytes = Buffer.byteLength(line);
    if (bytes > L.recordBytes || recordBytes + bytes + (records.length ? 1 : 0) > L.bytes) return fail("The native inventory exceeds its sealed record byte budget.");
    scalars += textIdentity(manifest.header, row); recordBytes += bytes + (records.length ? 1 : 0); ids.add(row.id); priorOrdinal = row.ordinal;
    digest.update(line + "\n"); records.push(row);
  }
  if (records.length !== summary.textCount || scalars !== summary.textCharacters || body.textRecordsSha256 !== digest.digest("hex") || body.textRecordBytes !== recordBytes)
    return fail("The native inventory omits or changes native text values, counts or Unicode scalars.");
  signal?.throwIfAborted();
  return {records, descriptor, summary: structuredClone(summary), coverage: {
    mode: "sealed_native_text_inventory_v1" as const, inventoryComplete: true as const,
    productionValidatedRecords: summary.recordCount, productionLogicalBytes: manifest.storage.expandedBytes,
    logicalRecordsSha256: manifest.storage.logicalRecordsSha256, validatedTextRecords: records.length, textRecordBytes: recordBytes,
    readPayloadBytes: outer.sizeBytes + descriptor.payload.sizeBytes, fullStreamRevalidatedAtRead: false as const,
    qualificationReceiptSha256: q.qualificationReceiptSha256, nativeTextComplete: summary.textComplete, geometryComplete: summary.geometryComplete,
    documentComplete: false as const, quantityEligible: false as const}};
}
