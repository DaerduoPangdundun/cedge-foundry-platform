import {createHash} from "node:crypto";
import {gzip, gunzip} from "node:zlib";
import {promisify} from "node:util";
import type {CadReviewCoordinateFrame, DrawingDocumentBounds, DrawingDocumentIndexChunk,
  DrawingDocumentIndexHeader, DrawingDocumentIndexManifest, DrawingDocumentIndexRecord, DrawingDocumentRecordKind} from "./index_types.js";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import {PDF_INDEX_LIMITS, PDF_INDEX_SCHEMA, pdfBoundsSchema, parsePdfIndexHeader, parsePdfIndexRecord,
  parsePdfIndexSummary} from "./index_contract.js";
import {streamDrawingDocumentIndex} from "./index_worker.js";
import type {DrawingDocumentWorkerRuntime} from "./native_runtime.js";

import {DrawingDocumentNativeTextDirectoryProducer,DrawingDocumentTextDirectoryError,parseDrawingDocumentNativeTextDirectoryDescriptor,type DrawingDocumentTextDirectoryProducerQualification} from "./text_directory.js";
const compress = promisify(gzip), decompress = promisify(gunzip);
export const pdfIndexSha = (content: Buffer | string) => createHash("sha256").update(content).digest("hex");
export function pdfIndexFrame(sourceSha256: string, frame: DrawingDocumentIndexHeader["coordinateFrame"]): CadReviewCoordinateFrame {
  return {...frame, pageFingerprint: pdfIndexSha(JSON.stringify({schemaVersion: "drawing-document-page-frame.v1", sourceSha256, ...frame}))};
}
export const pdfIndexObject = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const safePayload = (value: unknown, mediaType: string, maximum: number) => {
  const payload = pdfIndexObject(value);
  if (payload.kind !== "tool_result_artifact" || !sha(payload.sha256) || payload.mediaType !== mediaType
    || typeof payload.blobRef !== "string" || payload.blobRef.length > 2000
    || !/^(local|s3|oss):\/\/platform-blobs\/[A-Za-z0-9_./-]+$/u.test(payload.blobRef)
    || !payload.blobRef.endsWith(payload.sha256) || !Number.isSafeInteger(payload.sizeBytes)
    || Number(payload.sizeBytes) < 1 || Number(payload.sizeBytes) > maximum) throw new Error("Invalid sealed PDF index payload.");
  return payload as {kind: "tool_result_artifact"; blobRef: string; sha256: string; sizeBytes: number; mediaType: string};
};

/** Stream-sized chunks are compressed independently; neither Python nor Node retains the complete page. */
export async function buildDrawingDocumentIndex(options: {
  sourceSha256: string; pageNumber: number; expectedBytes: number; loadContent: () => Promise<Buffer>;
  blobStore: DrawingDocumentBlobStore; revalidateSource: () => Promise<void>; signal?: AbortSignal;
  runtime: DrawingDocumentWorkerRuntime;
  authorize?:()=>Promise<void>;
  onWorkerClosed?:()=>Promise<void>;
  textDirectoryProducerQualifications?:readonly DrawingDocumentTextDirectoryProducerQualification[];
}) {
  let header: DrawingDocumentIndexHeader | undefined, firstRecord = 0, rowBytes = 0;
  let textProducer:DrawingDocumentNativeTextDirectoryProducer|undefined;
  let rows: Buffer[] = [], bounds: DrawingDocumentBounds | undefined;
  const chunks: DrawingDocumentIndexChunk[] = [], kinds = new Set<DrawingDocumentRecordKind>();
  let writerSignal: AbortSignal | undefined = options.signal;
  const checkWrite = () => {options.signal?.throwIfAborted(); writerSignal?.throwIfAborted();};
  const flush = async () => {
    if (!rows.length) return;
    checkWrite();
    if (chunks.length >= PDF_INDEX_LIMITS.chunks) throw new Error("The PDF index exceeds its chunk budget.");
    const raw = Buffer.concat(rows, rowBytes), zipped = await compress(raw);
    // Keep each page/profile below the existing local blob directory fan-out bound.
    const collection = `pdf-index-${options.sourceSha256.slice(0, 16)}-${options.pageNumber}-${pdfIndexSha(header!.parserProfile).slice(0, 12)}`;
    const blob = await options.blobStore.write({collection, content: zipped,
      fileName: `pdf-index-${options.sourceSha256}-${options.pageNumber}-${chunks.length}.ndjson.gz`, mediaType: "application/gzip",
      metadata: {kind: "drawing_document_index_chunk", sourceSha256: options.sourceSha256, pageNumber: options.pageNumber}});
    checkWrite();
    chunks.push({ordinal: chunks.length, firstRecord, recordCount: rows.length, bounds: bounds!, kinds: [...kinds],
      encoding: "gzip", decodedBytes: raw.byteLength, decodedSha256: pdfIndexSha(raw),
      payload: {kind: "tool_result_artifact", blobRef: blob.blobRef, sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: "application/gzip"}});
    firstRecord += rows.length; rows = []; rowBytes = 0; bounds = undefined; kinds.clear();
  };
  const summary = await streamDrawingDocumentIndex({...options, onMessage: async (message, signal) => {
    writerSignal = signal; signal.throwIfAborted();
    if (message.type === "header") {
      header = message;
      const q=options.textDirectoryProducerQualifications?.find(q=>q.parserProfiles.includes(message.parserProfile));
      if(q)textProducer=new DrawingDocumentNativeTextDirectoryProducer(message,q);
    }
    if (message.type !== "record") return;
    if(textProducer)try {textProducer.add(message.record);}catch(error){
      if(error instanceof DrawingDocumentTextDirectoryError&&error.code==="text_directory_capacity")textProducer=undefined;else throw error;
    }
    const row = Buffer.from(JSON.stringify(message.record) + "\n");
    if (rows.length && rowBytes + row.byteLength > PDF_INDEX_LIMITS.chunkBytes) await flush();
    rows.push(row); rowBytes += row.byteLength; kinds.add(message.record.kind);
    const b = message.record.bounds;
    bounds = bounds ? [Math.min(bounds[0], b[0]), Math.min(bounds[1], b[1]), Math.max(bounds[2], b[2]), Math.max(bounds[3], b[3])] : [...b];
  }});
  await flush();
  if (!header || firstRecord !== summary.recordCount) throw new Error("The streamed PDF index is missing records.");
  options.signal?.throwIfAborted();
  await options.revalidateSource();
  const coordinateFrame = pdfIndexFrame(options.sourceSha256, header.coordinateFrame);
  const manifest: DrawingDocumentIndexManifest = {schemaVersion: PDF_INDEX_SCHEMA, header, coordinateFrame, summary, chunks, quantityEligible: false};
  const baseManifestBytes=Buffer.from(JSON.stringify(manifest));
  if(baseManifestBytes.byteLength>PDF_INDEX_LIMITS.manifestBytes)throw new Error("The PDF index manifest exceeds its reference budget.");
  if(textProducer&&summary.complete&&summary.textComplete){
    let produced:ReturnType<DrawingDocumentNativeTextDirectoryProducer["finish"]>|undefined;
    try {produced=textProducer.finish(manifest);}catch(error){if(!(error instanceof DrawingDocumentTextDirectoryError&&error.code==="text_directory_capacity"))throw error;}
    if(produced){
      checkWrite();
      const q=textProducer.qualification,collection=`pdf-text-directory-${options.sourceSha256.slice(0,16)}-${options.pageNumber}-${pdfIndexSha(q.producerProfile).slice(0,12)}`;
      const blob=await options.blobStore.write({collection,content:produced.bytes,fileName:`pdf-native-text-directory-${options.sourceSha256}-${options.pageNumber}.json`,mediaType:"application/json",
        metadata:{kind:"drawing_document_native_text_directory",sourceSha256:options.sourceSha256,pageNumber:options.pageNumber,producerProfile:q.producerProfile}});
      checkWrite();await options.revalidateSource();
      manifest.nativeTextDirectory={schemaVersion:produced.directory.schemaVersion,producerProfile:q.producerProfile,qualificationReceiptSha256:q.qualificationReceiptSha256,
        payload:{kind:"tool_result_artifact",blobRef:blob.blobRef,sha256:blob.sha256,sizeBytes:blob.sizeBytes,mediaType:"application/json"},recordCount:summary.recordCount,textRecordCount:summary.textCount,textCharacters:summary.textCharacters,lineCount:produced.directory.lines.length};
    }
  }
  let bytes = Buffer.from(JSON.stringify(manifest));
  if(bytes.byteLength>PDF_INDEX_LIMITS.manifestBytes&&manifest.nativeTextDirectory){
    // Optional directory eligibility cannot invalidate an otherwise legal old
    // index. A discarded directory blob is not referenced or given authority.
    delete manifest.nativeTextDirectory;bytes=baseManifestBytes;
  }
  if (bytes.byteLength > PDF_INDEX_LIMITS.manifestBytes) throw new Error("The PDF index manifest exceeds its reference budget.");
  const blob = await options.blobStore.write({collection: "tool-result-artifacts", content: bytes,
    fileName: `pdf-index-${options.sourceSha256}-${options.pageNumber}.json`, mediaType: "application/json",
    metadata: {kind: "drawing_document_index", sourceSha256: options.sourceSha256, pageNumber: options.pageNumber}});
  options.signal?.throwIfAborted();
  await options.revalidateSource();
  return {manifest, payload: {kind: "tool_result_artifact" as const, blobRef: blob.blobRef,
    sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: "application/json" as const}};
}

/** Each compressed and decoded seal is checked before records are returned to callers. */
async function sealedBytes(store: DrawingDocumentBlobStore, value: unknown, mediaType: string, maximum: number, signal?: AbortSignal) {
  const payload = safePayload(value, mediaType, maximum), hash = createHash("sha256");
  const blocks: Buffer[] = []; let size = 0;
  for await (const block of store.stream(payload.blobRef)) {
    signal?.throwIfAborted(); size += block.byteLength;
    if (size > payload.sizeBytes || size > maximum) throw new Error("The sealed PDF index payload exceeds its declared size.");
    hash.update(block); blocks.push(block);
  }
  if (size !== payload.sizeBytes || hash.digest("hex") !== payload.sha256) throw new Error("The sealed PDF index payload failed integrity verification.");
  return Buffer.concat(blocks, size);
}

// New storage containers use the same bounded payload integrity reader. The
// legacy v1 manifest/chunk functions and their wire representation are unchanged.
export {sealedBytes as readDrawingDocumentSealedBytes};

export async function readDrawingDocumentIndexManifest(store: DrawingDocumentBlobStore, payload: unknown, sourceSha256: string, pageNumber: number, signal?: AbortSignal): Promise<DrawingDocumentIndexManifest> {
  return parseDrawingDocumentIndexManifestBytes(await sealedBytes(store, payload, "application/json", PDF_INDEX_LIMITS.manifestBytes, signal), sourceSha256, pageNumber);
}

/** Also used when a route reads the sealed artifact through the existing tool service. */
export function parseDrawingDocumentIndexManifestBytes(bytes: Buffer, sourceSha256: string, pageNumber: number): DrawingDocumentIndexManifest {
  if (!bytes.byteLength || bytes.byteLength > PDF_INDEX_LIMITS.manifestBytes) throw new Error("The PDF index manifest exceeds its reference budget.");
  const value = pdfIndexObject(JSON.parse(bytes.toString("utf8")));
  if (value.schemaVersion !== PDF_INDEX_SCHEMA || value.quantityEligible !== false || !Array.isArray(value.chunks)
    || value.chunks.length > PDF_INDEX_LIMITS.chunks) throw new Error("The PDF index manifest schema is invalid.");
  const header = parsePdfIndexHeader(value.header), summary = parsePdfIndexSummary(value.summary);
  if (header.sourceSha256 !== sourceSha256 || header.pageNumber !== pageNumber) throw new Error("The PDF index belongs to a different source or page.");
  const expected = pdfIndexFrame(sourceSha256, header.coordinateFrame);
  if (JSON.stringify(value.coordinateFrame) !== JSON.stringify(expected)) throw new Error("The PDF index coordinate seal is invalid.");
  let next = 0;
  const chunks = value.chunks.map((item, ordinal) => {
    const chunk = pdfIndexObject(item), payload = safePayload(chunk.payload, "application/gzip", PDF_INDEX_LIMITS.chunkBytes + 1024);
    if (chunk.ordinal !== ordinal || chunk.firstRecord !== next || !Number.isSafeInteger(chunk.recordCount)
      || Number(chunk.recordCount) < 1 || Number(chunk.recordCount) > PDF_INDEX_LIMITS.records
      || chunk.encoding !== "gzip" || !sha(chunk.decodedSha256) || !Number.isSafeInteger(chunk.decodedBytes)
      || Number(chunk.decodedBytes) < 1 || Number(chunk.decodedBytes) > PDF_INDEX_LIMITS.chunkBytes
      || !Array.isArray(chunk.bounds) || chunk.bounds.length !== 4 || chunk.bounds.some(n => typeof n !== "number" || !Number.isFinite(n))
      || !Array.isArray(chunk.kinds) || chunk.kinds.length < 1 || chunk.kinds.some(k => !["vector", "text", "image", "clip", "context"].includes(k)))
      throw new Error("The PDF index chunk directory is invalid.");
    pdfBoundsSchema.parse(chunk.bounds);
    next += Number(chunk.recordCount);
    return {...chunk, payload} as unknown as DrawingDocumentIndexChunk;
  });
  if (next !== summary.recordCount || next > PDF_INDEX_LIMITS.records) throw new Error("The PDF index manifest coverage does not match its chunks.");
  const nativeTextDirectory=value.nativeTextDirectory===undefined?undefined:parseDrawingDocumentNativeTextDirectoryDescriptor(value.nativeTextDirectory);
  return {schemaVersion: PDF_INDEX_SCHEMA, header, coordinateFrame: expected, summary, chunks,...(nativeTextDirectory?{nativeTextDirectory}:{}), quantityEligible: false};
}

export async function readDrawingDocumentIndexChunk(store: DrawingDocumentBlobStore, chunk: DrawingDocumentIndexChunk, signal?: AbortSignal): Promise<DrawingDocumentIndexRecord[]> {
  const zipped = await sealedBytes(store, chunk.payload, "application/gzip", PDF_INDEX_LIMITS.chunkBytes + 1024, signal);
  const raw = await decompress(zipped, {maxOutputLength: PDF_INDEX_LIMITS.chunkBytes});
  if (raw.byteLength !== chunk.decodedBytes || pdfIndexSha(raw) !== chunk.decodedSha256 || raw[raw.length - 1] !== 10)
    throw new Error("The native PDF index chunk failed its decoded seal.");
  const rows = raw.toString("utf8").slice(0, -1).split("\n");
  if (rows.length !== chunk.recordCount) throw new Error("The PDF index chunk record count changed.");
  return rows.map((row, index) => {
    if (Buffer.byteLength(row) > PDF_INDEX_LIMITS.lineBytes) throw new Error("An indexed PDF record exceeds its bounds.");
    const record = parsePdfIndexRecord(JSON.parse(row));
    if (record.ordinal !== chunk.firstRecord + index || !chunk.kinds.includes(record.kind)) throw new Error("Indexed PDF record ordering changed.");
    return record;
  });
}
