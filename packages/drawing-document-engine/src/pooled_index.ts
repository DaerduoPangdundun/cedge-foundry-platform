import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import type {CadReviewCoordinateFrame, DrawingDocumentIndexHeader, DrawingDocumentIndexSummary} from "./index_types.js";
import {PDF_INDEX_LIMITS, parsePdfIndexHeader, parsePdfIndexSummary} from "./index_contract.js";
import {pdfIndexFrame, readDrawingDocumentSealedBytes} from "./index_storage.js";
import {streamDrawingDocumentIndex} from "./index_worker.js";
import {DRAWING_DOCUMENT_ENGINE_BUNDLE, type DrawingDocumentWorkerRuntime} from "./native_runtime.js";
import {createDrawingDocumentClipPoolStorageWriter, openDrawingDocumentClipPoolStorageReader, DrawingDocumentClipPoolStorageError,
  parseDrawingDocumentClipPoolStoragePayload, drawingDocumentClipPoolStorageNamespace,
  type DrawingDocumentClipPoolStorageBinding} from "./clip_pool_storage.js";
import {createDrawingDocumentIndexRecordPreparation,
  readDrawingDocumentPreparedIndexRecord, DrawingDocumentClipPathPoolError} from "./clip_path_pool.js";
import {DrawingDocumentCapacityError} from "./memory.js";
import {createDrawingDocumentNativeTextInventoryProducer, requireDrawingDocumentNativeTextInventoryQualification,
  type DrawingDocumentNativeTextInventoryQualification, type DrawingDocumentNativeTextInventoryDescriptor} from "./native_text_inventory.js";

/** Native extraction remains v1 and keeps its exact parser profile/record IDs.
 * Only the independently sealed storage container has a new schema. */
export const DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA = "drawing-document-index.v2" as const;
type StorageResult = Awaited<ReturnType<ReturnType<typeof createDrawingDocumentClipPoolStorageWriter>["finish"]>>;
export interface DrawingDocumentPooledIndexManifest {
  schemaVersion: typeof DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA;
  header: DrawingDocumentIndexHeader;
  coordinateFrame: CadReviewCoordinateFrame;
  summary: DrawingDocumentIndexSummary;
  storage: {schemaVersion: "drawing-document-clip-pool-storage.v2"; payload: StorageResult["payload"];
    recordCount: number; expandedBytes: number; logicalRecordsSha256: string; chunkCount: number};
  quantityEligible: false;
}

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("A pooled index container object is required.");
  return value as Record<string, unknown>;
};
const exact = (value: Record<string, unknown>, fields: readonly string[]) => {
  if (Object.keys(value).length !== fields.length || Object.keys(value).some(key => !fields.includes(key)))
    throw new Error("The pooled index container has unknown or missing fields.");
};
const integer = (value: unknown, maximum: number): number => {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > maximum)
    throw new Error("The pooled index container has an invalid bounded count.");
  return Number(value);
};
export function drawingDocumentPooledIndexBinding(manifest: DrawingDocumentPooledIndexManifest): DrawingDocumentClipPoolStorageBinding {
  return {sourceSha256: manifest.header.sourceSha256, pageNumber: manifest.header.pageNumber,
    parserProfile: manifest.header.parserProfile, pageFingerprint: manifest.coordinateFrame.pageFingerprint};
}

/** Parse the new container without accepting it as an old geometry manifest. */
export function parseDrawingDocumentPooledIndexManifestBytes(bytes: Buffer, sourceSha256: string, pageNumber: number): DrawingDocumentPooledIndexManifest {
  if (!bytes.length || bytes.length > PDF_INDEX_LIMITS.manifestBytes) throw new Error("The pooled index container exceeds its fixed size.");
  const value = object(JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes)));
  exact(value, ["schemaVersion", "header", "coordinateFrame", "summary", "storage", "quantityEligible"]);
  if (value.schemaVersion !== DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA || value.quantityEligible !== false)
    throw new Error("The pooled index container schema is invalid.");
  const header = parsePdfIndexHeader(value.header), summary = parsePdfIndexSummary(value.summary);
  if (header.sourceSha256 !== sourceSha256 || header.pageNumber !== pageNumber)
    throw new Error("The pooled index container belongs to another source or page.");
  const coordinateFrame = pdfIndexFrame(sourceSha256, header.coordinateFrame);
  if (JSON.stringify(value.coordinateFrame) !== JSON.stringify(coordinateFrame)) throw new Error("The pooled index coordinate seal changed.");
  const storage = object(value.storage);
  exact(storage, ["schemaVersion", "payload", "recordCount", "expandedBytes", "logicalRecordsSha256", "chunkCount"]);
  const recordCount = integer(storage.recordCount, PDF_INDEX_LIMITS.records), expandedBytes = integer(storage.expandedBytes, PDF_INDEX_LIMITS.outputBytes),
    chunkCount = integer(storage.chunkCount, PDF_INDEX_LIMITS.chunks);
  if (storage.schemaVersion !== "drawing-document-clip-pool-storage.v2" || recordCount !== summary.recordCount
    || typeof storage.logicalRecordsSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(storage.logicalRecordsSha256)
    || (recordCount === 0) !== (chunkCount === 0) || (recordCount === 0) !== (expandedBytes === 0))
    throw new Error("The pooled container's logical coverage is inconsistent.");
  const payload = parseDrawingDocumentClipPoolStoragePayload(storage.payload, "application/json");
  return {schemaVersion: DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA, header, coordinateFrame, summary,
    storage: {schemaVersion: "drawing-document-clip-pool-storage.v2", payload,
      recordCount, expandedBytes, logicalRecordsSha256: storage.logicalRecordsSha256, chunkCount}, quantityEligible: false};
}

export async function readDrawingDocumentPooledIndexManifest(blobStore: DrawingDocumentBlobStore, payload: unknown,
  sourceSha256: string, pageNumber: number, signal?: AbortSignal) {
  const outer = parseDrawingDocumentClipPoolStoragePayload(payload, "application/json");
  const bytes = await readDrawingDocumentSealedBytes(blobStore, outer, "application/json", PDF_INDEX_LIMITS.manifestBytes, signal);
  const manifest = parseDrawingDocumentPooledIndexManifestBytes(bytes, sourceSha256, pageNumber);
  parseDrawingDocumentClipPoolStoragePayload(manifest.storage.payload, "application/json", drawingDocumentClipPoolStorageNamespace(outer.blobRef));
  const reader = await openDrawingDocumentClipPoolStorageReader(blobStore, manifest.storage.payload, drawingDocumentPooledIndexBinding(manifest), signal);
  const storage = reader.manifest;
  try {
  if (storage.firstOrdinal !== 0 || storage.recordCount !== manifest.summary.recordCount
    || storage.expandedBytes !== manifest.storage.expandedBytes || storage.logicalRecordsSha256 !== manifest.storage.logicalRecordsSha256
    || storage.chunks.length !== manifest.storage.chunkCount)
    throw new Error("The independently sealed pooled storage disagrees with its native index container.");
  signal?.throwIfAborted(); return {manifest, storage, reader};
  } catch (error) {await reader.cancel(); throw error;}
}

/** Commit a pooled container only after the existing backpressured native stream
 * has validated its footer and the actual child has closed successfully. No old
 * text directory or old geometry manifest is inherited by the new storage seal. */
export async function buildDrawingDocumentPooledIndex(options: {
  sourceSha256: string; pageNumber: number; expectedBytes: number; loadContent: () => Promise<Buffer>;
  blobStore: DrawingDocumentBlobStore; revalidateSource: () => Promise<void>; signal?: AbortSignal;
  runtime: DrawingDocumentWorkerRuntime;
  authorize?:()=>Promise<void>;
  nativeTextInventoryQualifications?: readonly DrawingDocumentNativeTextInventoryQualification[];
  maximumConcurrentWrites?: 1 | 2;
}) {
  // Capture caller-owned identity, ports and callbacks before any native/storage
  // await. A later caller mutation must not mix a prior header with new seals.
  const sourceSha256 = options.sourceSha256, pageNumber = options.pageNumber,
    expectedBytes = options.expectedBytes, userSignal = options.signal;
  const requestedConcurrency = options.maximumConcurrentWrites;
  const maximumConcurrentWrites = requestedConcurrency === undefined ? 1 : requestedConcurrency;
  if (maximumConcurrentWrites !== 1 && maximumConcurrentWrites !== 2) throw new Error("Only one or explicitly two bounded writes are supported.");
  const persistenceFailure = new AbortController(), signal = userSignal ? AbortSignal.any([userSignal, persistenceFailure.signal]) : persistenceFailure.signal;
  const preparation = createDrawingDocumentIndexRecordPreparation();
  const sourcePort = options.blobStore;
  if (!sourcePort || typeof sourcePort.write !== "function" || typeof sourcePort.stream !== "function"
    || typeof options.loadContent !== "function" || typeof options.revalidateSource !== "function")
    throw new Error("Pooled index storage, source loading and source revalidation are required.");
  const blobStore: DrawingDocumentBlobStore = Object.freeze({write: sourcePort.write.bind(sourcePort), stream: sourcePort.stream.bind(sourcePort)});
  const loadContent = options.loadContent, revalidateSource = options.revalidateSource, authorize=options.authorize;
  const runtime = Object.freeze({...options.runtime});
  const inventoryQualifications = options.nativeTextInventoryQualifications === undefined ? undefined
    : structuredClone(options.nativeTextInventoryQualifications);
  if (inventoryQualifications) requireDrawingDocumentNativeTextInventoryQualification(DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile, inventoryQualifications);
  let header: DrawingDocumentIndexHeader | undefined;
  let writer: ReturnType<typeof createDrawingDocumentClipPoolStorageWriter> | undefined;
  let frame: CadReviewCoordinateFrame | undefined;
  let consumerSignal: AbortSignal | undefined;
  let inventory: ReturnType<typeof createDrawingDocumentNativeTextInventoryProducer> | undefined;
  const failPersistence = () => {if (writer?.failureSignal.aborted) persistenceFailure.abort(writer.failureSignal.reason);};
  const logicalHash = createHash("sha256"); let logicalBytes = 0, logicalCount = 0;
  const check = () => {signal?.throwIfAborted(); consumerSignal?.throwIfAborted();};
  try {
    const summary = await streamDrawingDocumentIndex({sourceSha256, pageNumber, expectedBytes, loadContent, runtime, signal,authorize,
      onMessage: async (message, nativeSignal) => {
      consumerSignal = nativeSignal; check();
      if (message.type === "header") {
        if (writer) throw new Error("The pooled index cannot replace its native source header.");
        header = parsePdfIndexHeader(message);
        if (header.sourceSha256 !== sourceSha256 || header.pageNumber !== pageNumber)
          throw new Error("The pooled index native header belongs to another captured source or page.");
        frame = pdfIndexFrame(sourceSha256, header.coordinateFrame);
        if (inventoryQualifications) {
          requireDrawingDocumentNativeTextInventoryQualification(header.parserProfile, inventoryQualifications);
          inventory = createDrawingDocumentNativeTextInventoryProducer({header,
            signal: signal ? AbortSignal.any([signal, nativeSignal]) : nativeSignal});
        }
        writer = createDrawingDocumentClipPoolStorageWriter({blobStore,
          binding: {sourceSha256, pageNumber,
            parserProfile: header.parserProfile, pageFingerprint: frame.pageFingerprint},
          recordPreparation: preparation, maximumConcurrentWrites,
          signal: AbortSignal.any([signal, nativeSignal])});
        writer.failureSignal.addEventListener("abort", failPersistence, {once: true});
      } else if (message.type === "record") {
        throw new Error("The pooled index requires its prepared native record transport.");
      }
    }}, {preparation, onRecord: async (prepared, nativeSignal) => {
        consumerSignal = nativeSignal; check();
        if (!writer) throw new Error("The pooled index omitted its native header.");
        const view = readDrawingDocumentPreparedIndexRecord(preparation, prepared);
        logicalBytes += view.lineBytes; logicalHash.update(view.text + "\n"); logicalCount++;
        if (logicalBytes > PDF_INDEX_LIMITS.outputBytes || logicalCount > PDF_INDEX_LIMITS.records)
          throw new Error("The pooled index exceeded the original logical native stream limits.");
        inventory?.add(view.row);
        await writer.pushPrepared(prepared); check();
    }});
    check();
    if (!header || !frame || !writer) throw new Error("The pooled index has no validated native stream.");
    await revalidateSource(); check();
    const stored = await writer.finish(); check();
    const expectedBinding = {sourceSha256, pageNumber, parserProfile: header.parserProfile, pageFingerprint: frame.pageFingerprint};
    if (logicalCount !== summary.recordCount || stored.manifest.recordCount !== summary.recordCount || stored.manifest.firstOrdinal !== 0
      || stored.manifest.expandedBytes !== logicalBytes || stored.manifest.logicalRecordsSha256 !== logicalHash.digest("hex")
      || !isDeepStrictEqual(stored.manifest.binding, expectedBinding))
      throw new Error("The pooled storage does not cover the complete validated native stream.");
    const manifest: DrawingDocumentPooledIndexManifest = {schemaVersion: DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA,
      header, coordinateFrame: frame, summary: parsePdfIndexSummary(summary), storage: {
        schemaVersion: "drawing-document-clip-pool-storage.v2", payload: stored.payload,
        recordCount: stored.manifest.recordCount, expandedBytes: stored.manifest.expandedBytes,
        logicalRecordsSha256: stored.manifest.logicalRecordsSha256, chunkCount: stored.manifest.chunks.length}, quantityEligible: false};
    const bytes = Buffer.from(JSON.stringify(manifest));
    if (bytes.length > PDF_INDEX_LIMITS.manifestBytes) throw new Error("The pooled index container exceeds its fixed manifest budget.");
    const expectedManifestSha = createHash("sha256").update(bytes).digest("hex"), expectedManifestBytes = bytes.length;
    check(); await revalidateSource(); check();
    const blob = await blobStore.write({collection: "tool-result-artifacts", content: bytes,
      fileName: `pdf-pooled-index-${sourceSha256}-${pageNumber}.json`, mediaType: "application/json",
      metadata: {kind: "drawing_document_pooled_index", sourceSha256, pageNumber}});
    check(); await revalidateSource(); check();
    if (blob.sha256 !== expectedManifestSha || blob.sizeBytes !== expectedManifestBytes
      || bytes.length !== expectedManifestBytes || createHash("sha256").update(bytes).digest("hex") !== expectedManifestSha)
      throw new Error("The pooled index storage returned an inconsistent container seal.");
    const payload = {kind: "tool_result_artifact" as const, blobRef: blob.blobRef,
      sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: "application/json" as const};
    let nativeTextInventory: DrawingDocumentNativeTextInventoryDescriptor | null = null;
    // The optional sidecar shares the unchanged owner file ceiling. Geometry
    // gets its two manifests first; a full 4096-page index gains no hidden slot.
    if (inventory && stored.manifest.bodyPages.length + stored.manifest.chunks.length <= PDF_INDEX_LIMITS.chunks - 1) {
      nativeTextInventory = await inventory.finish({outerManifest: manifest, outerPayload: payload,
        storageLogicalRecordsSha256: stored.manifest.logicalRecordsSha256, blobStore, revalidateSource});
      check();
    } else await inventory?.cancel();
    return {manifest, payload, ...(nativeTextInventory ? {nativeTextInventory} : {})};
  } catch (error) {
    await Promise.all([writer?.cancel(), inventory?.cancel()]);
    const original = writer?.failureSignal.aborted ? writer.failureSignal.reason : error;
    if ((original instanceof DrawingDocumentClipPoolStorageError || original instanceof DrawingDocumentClipPathPoolError) && original.code === "capacity")
      throw new DrawingDocumentCapacityError("The pooled PDF index exceeded its fixed storage capacity.");
    throw original;
  } finally {writer?.failureSignal.removeEventListener("abort", failPersistence);}
}
