import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentContextRecord, DrawingDocumentIndexChunk, DrawingDocumentIndexManifest,
  DrawingDocumentIndexRecord, DrawingDocumentVectorRecord} from "#shared/applications";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {readDrawingDocumentIndexChunk} from "./platform_core_runtime_drawing_document_index_storage.js";
import {drawingDocumentPathValueSha256} from "./platform_core_runtime_drawing_document_path_proof_contract.js";
import {DRAWING_DOCUMENT_NATIVE_PATH_SCHEMA as SCHEMA, DRAWING_DOCUMENT_NATIVE_PATH_PROFILE as PROFILE,
  DRAWING_DOCUMENT_NATIVE_PATH_EXTRACTION_RECEIPT as RECEIPT, DRAWING_DOCUMENT_NATIVE_PATH_LIMITS as LIMITS,
  drawingDocumentNativePathRequestSchema, DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT, DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_DECODED_BYTES,
  encodeDrawingDocumentCompactPathRecords, DrawingDocumentNativePathError as Failure,
  type DrawingDocumentNativePathBinding, type DrawingDocumentNativePathBookend,
  type DrawingDocumentNativePathEvidence, type DrawingDocumentNativePathInterval,
  type DrawingDocumentNativePathRequest} from "./platform_core_runtime_drawing_document_index_path_contract.js";

type Options = {store: PlatformBlobStore; manifest: DrawingDocumentIndexManifest;
  binding: DrawingDocumentNativePathBinding; request: DrawingDocumentNativePathRequest;
  /** Internal response reservation. This can only make the fixed 64KiB policy smaller. */
  outputByteLimit?: number; signal?: AbortSignal};
const pathRecord = (row: DrawingDocumentIndexRecord): row is DrawingDocumentVectorRecord => row.kind === "vector" || row.kind === "clip";
const rowIdentity = (row: DrawingDocumentIndexRecord) => new RegExp(`^pdf-${row.kind}:[a-f0-9]{64}$`, "u").test(row.id);
const pathIdentity = (row: DrawingDocumentVectorRecord) => (row.kind === "vector" ? /^pdf-path:[a-f0-9]{64}$/u : /^pdf-clip-path:[a-f0-9]{64}$/u).test(row.pathId);
const contextIdentity = (value: string) => /^pdf-context:[a-f0-9]{64}$/u.test(value);

/**
 * Pure sealed-index read. Caller must obtain binding and manifest from current governed source/index authority.
 * No source PDF, renderer, native worker, artifact export or storage write is used here.
 * Logical retained/read bytes are bounded estimates, not a claim about V8/native RSS.
 */
export async function readDrawingDocumentNativePath(options: Options): Promise<DrawingDocumentNativePathEvidence> {
  const {manifest, binding, signal} = options;
  // Malformed untrusted locators never get echoed into an allegedly bounded sidecar.
  if (Buffer.byteLength(JSON.stringify(options.request)) > LIMITS.requestBytes)
    throw new Failure("request_invalid", "The native path request exceeds its fixed bound.");
  const parsed = drawingDocumentNativePathRequestSchema.safeParse(options.request);
  if (!parsed.success) throw new Failure("request_invalid", "The native path request is invalid.");
  const compact=parsed.data.transportProfile===DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT;
  const base = {schemaVersion: SCHEMA, scope: "sealed-native-path-membership-and-contexts" as const,
    binding, seed: parsed.data.seed, quantityEligible: false as const,
    sourceClosureProved: false as const, loadedPageComplete: false as const,
    ...(compact?{transportProfile:DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT}:{})};
  const deadline = Date.now() + LIMITS.timeoutMs;
  const cache = new Map<number, DrawingDocumentIndexRecord[]>(), touched = new Set<number>();
  const returned = new Map<number, DrawingDocumentIndexRecord>(), ids = new Map<string, number>();
  const readChunks = new Map<number, DrawingDocumentIndexChunk>();
  let decoded = 0, retainedRowBytes = 0;
  const check = () => {
    signal?.throwIfAborted();
    if (Date.now() > deadline) throw new Failure("requires_capacity", "The bounded native-path read deadline expired.");
  };
  const valueDigest = (value: unknown) => {
    try {return drawingDocumentPathValueSha256(value);}
    catch {throw new Failure("requires_capacity", "The native evidence exceeds its bounded typed-value digest profile.");}
  };
  const visit = (row: DrawingDocumentIndexRecord) => {
    check();
    if (!touched.has(row.ordinal)) {
      if (touched.size >= LIMITS.scannedRecords) throw new Failure("requires_capacity", "Native-path ordinal visits exceed their fixed budget.");
      touched.add(row.ordinal);
    }
    if (!rowIdentity(row)) throw new Failure("index_integrity", "An original native record identifier is invalid.");
    const previous = ids.get(row.id);
    if (previous !== undefined && previous !== row.ordinal) throw new Failure("index_integrity", "A native identifier was rebound to another sealed ordinal.");
    ids.set(row.id, row.ordinal);
    return row;
  };
  const retain = (row: DrawingDocumentIndexRecord) => {
    if (returned.has(row.ordinal)) return;
    // Serialization is bounded by the immutable 32KiB row policy before any output retention.
    const size = Buffer.byteLength(JSON.stringify(row));
    if (returned.size >= LIMITS.returnedRecords || retainedRowBytes + size > (compact?DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_DECODED_BYTES:LIMITS.resultBytes))
      throw new Failure("requires_capacity", "Native-path members, dependencies and bookends exceed their fixed result budget.");
    retainedRowBytes += size; returned.set(row.ordinal, row);
  };
  const load = async (index: number) => {
    check();
    const previous = cache.get(index); if (previous) return previous;
    const chunk = manifest.chunks[index];
    if (!chunk || cache.size >= LIMITS.readChunks || decoded + chunk.decodedBytes > LIMITS.decodedReadBytes)
      throw new Failure("requires_capacity", "Native-path chunks exceed their fixed sealed-read budget.");
    // Charge before decompressing/retaining a new chunk. Failed reads do not allow budget reuse.
    decoded += chunk.decodedBytes; readChunks.set(index, chunk);
    let rows: DrawingDocumentIndexRecord[];
    try {rows = await readDrawingDocumentIndexChunk(options.store, chunk, signal);}
    catch (error) {if (signal?.aborted) throw error; throw new Failure("index_integrity", "A native-path chunk failed its compressed/decoded seal or strict row schema.");}
    check(); cache.set(index, rows); return rows;
  };
  const ordinal = async (value: number) => {
    check(); let low = 0, high = manifest.chunks.length - 1, found = -1;
    while (low <= high) {const mid = (low + high) >>> 1, chunk = manifest.chunks[mid]!;
      if (value < chunk.firstRecord) high = mid - 1;
      else if (value >= chunk.firstRecord + chunk.recordCount) low = mid + 1;
      else {found = mid; break;}}
    if (found < 0) throw new Failure("index_integrity", "A requested native ordinal is outside its sealed manifest.");
    const chunk = manifest.chunks[found]!, rows = await load(found), row = rows[value - chunk.firstRecord];
    if (!row || row.ordinal !== value) throw new Failure("index_integrity", "A native-path row differs from its original ordinal.");
    return visit(row);
  };
  const neighbor = async (value: number, pathId: string): Promise<DrawingDocumentNativePathBookend> => {
    if (value === -1) return {kind: "index_start"};
    if (value === manifest.summary.recordCount) return {kind: "index_end"};
    const row = await ordinal(value);
    if (pathRecord(row) && row.pathId === pathId) throw new Failure("path_incomplete", "An omitted native path member remains beside the claimed interval.");
    retain(row); return {kind: "record", id: row.id, ordinal: row.ordinal, valueSha256: valueDigest(row)};
  };
  const samePath = (a: DrawingDocumentVectorRecord, b: DrawingDocumentVectorRecord) => a.kind === b.kind && a.pathId === b.pathId
    && a.nativeSequence === b.nativeSequence && a.layer === b.layer && a.clipLevel === b.clipLevel
    && isDeepStrictEqual(a.contextIds, b.contextIds) && isDeepStrictEqual(a.scissor, b.scissor) && isDeepStrictEqual(a.style, b.style);
  const completePath = async (seed: DrawingDocumentVectorRecord) => {
    if (!pathIdentity(seed) || !Number.isSafeInteger(seed.segmentIndex)) throw new Failure("path_incomplete", "The native path locator is invalid.");
    const firstOrdinal = seed.ordinal - seed.segmentIndex;
    if (firstOrdinal < 0) throw new Failure("path_incomplete", "The native path segment has no possible original start.");
    const rows: DrawingDocumentVectorRecord[] = [];
    let value = firstOrdinal;
    for (; value < manifest.summary.recordCount; value++) {
      const row = await ordinal(value);
      if (!pathRecord(row) || row.pathId !== seed.pathId) {
        if (value <= seed.ordinal) throw new Failure("path_incomplete", "A native path has a missing or interleaved original member.");
        break;
      }
      if (!samePath(seed, row) || row.segmentIndex !== rows.length || !pathIdentity(row))
        throw new Failure("path_incomplete", "Native path segment indices, paint or dependency bindings are inconsistent.");
      if (rows.length >= LIMITS.returnedRecords) throw new Failure("requires_capacity", "The native path exceeds its bounded member policy.");
      retain(row); rows.push(row);
    }
    if (!rows.length || seed.ordinal > rows[rows.length - 1]!.ordinal) throw new Failure("path_incomplete", "The seed is outside the complete native path interval.");
    const interval: DrawingDocumentNativePathInterval = {kind: seed.kind, pathId: seed.pathId,
      firstOrdinal, lastOrdinal: value - 1, recordCount: rows.length,
      recordsSha256: valueDigest(rows),
      before: await neighbor(firstOrdinal - 1, seed.pathId), after: await neighbor(value, seed.pathId)};
    return {interval, rows};
  };
  try {
    check();
    const frame = manifest.coordinateFrame;
    if (!/^[a-f0-9-]{36}$/u.test(binding.indexResultId) || !/^[a-f0-9]{64}$/u.test(binding.indexResultSha256)
      || !/^[a-f0-9]{64}$/u.test(binding.indexManifestSha256) || !binding.fileId || binding.fileId.length > 200
      || binding.sourceSha256 !== manifest.header.sourceSha256
      || binding.pageNumber !== manifest.header.pageNumber || binding.pageFingerprint !== frame.pageFingerprint
      || !isDeepStrictEqual(binding.coordinateFrame, frame) || binding.parserProfile !== manifest.header.parserProfile)
      throw new Failure("index_integrity", "The native path binding differs from its current sealed source/frame/manifest.");
    if (manifest.header.parserProfile !== PROFILE || manifest.header.parserVersion !== "1.27.2.3" || binding.extractionReceiptSha256 !== RECEIPT)
      throw new Failure("source_profile_unqualified", "This native parser profile has no qualified bounded path-membership contract.");
    if (!manifest.summary.complete || !manifest.summary.geometryComplete || !manifest.summary.clippingComplete || manifest.summary.unsupportedItemCount)
      throw new Failure("native_index_incomplete", "The sealed native index cannot prove available path/context completeness.");
    const seed = await ordinal(parsed.data.seed.ordinal);
    if (seed.id !== parsed.data.seed.id || seed.kind !== "vector") throw new Failure("seed_mismatch", "The native path seed differs from its sealed vector row.");
    const main = await completePath(seed), contextIds = [...seed.contextIds];
    if (contextIds.length > LIMITS.contextDepth)
      throw new Failure("requires_capacity", "The native path context chain exceeds its fixed depth budget.");
    if (new Set(contextIds).size !== contextIds.length || contextIds.some(id => !contextIdentity(id)))
      throw new Failure("context_incoherent", "The native path context chain is invalid.");
    if (seed.clipLevel < 0 || (!contextIds.length && seed.clipLevel !== 0))
      throw new Failure("context_incoherent", "The native vector level lacks a complete original context chain.");
    const contexts = new Map<string, DrawingDocumentContextRecord>(), wanted = new Set(contextIds);
    // The manifest's kind directory safely skips chunks that cannot contain contexts.
    // This is a bounded directory-guided read, never a hidden complete-page scan.
    for (let index = manifest.chunks.length - 1; wanted.size && index >= 0; index--) {
      check(); const chunk = manifest.chunks[index]!;
      if (chunk.firstRecord >= main.interval.firstOrdinal || !chunk.kinds.includes("context")) continue;
      for (const raw of await load(index)) {
        if (raw.ordinal >= main.interval.firstOrdinal) break;
        const row = visit(raw);
        if (row.kind !== "context" || !wanted.has(row.id)) continue;
        contexts.set(row.id, row); wanted.delete(row.id); retain(row);
        if (!wanted.size) break;
      }
    }
    if (wanted.size) throw new Failure("context_unavailable", "Required native contexts are unavailable within the bounded sealed directory read.");
    const paths = [main.interval];
    let previousLevel = -1;
    for (let index = 0; index < contextIds.length; index++) {
      const id = contextIds[index]!, context = contexts.get(id)!;
      if (context.clipLevel <= previousLevel || context.clipLevel >= seed.clipLevel
        || !isDeepStrictEqual(context.contextIds, contextIds.slice(0, index)))
        throw new Failure("context_incoherent", "The original context ancestry/levels differ from the native path chain.");
      previousLevel = context.clipLevel;
      if (context.contextType === "clip") {
        const first = await ordinal(context.ordinal + 1);
        if (first.kind !== "clip" || first.segmentIndex !== 0 || first.ordinal >= main.interval.firstOrdinal
          || first.clipLevel !== context.clipLevel || !isDeepStrictEqual(first.contextIds, contextIds.slice(0, index + 1)))
          throw new Failure("context_incoherent", "A clip context lacks its original contiguous clip path and full ancestry.");
        const clip = await completePath(first);
        if (clip.interval.lastOrdinal >= main.interval.firstOrdinal)
          throw new Failure("context_incoherent", "A clip dependency overlaps or follows its dependent vector path.");
        paths.push(clip.interval);
      }
    }
    check();
    const evidence = {...base, status: "complete" as const, membershipComplete: true as const,
      dependenciesComplete: true as const, records: [...returned.values()].sort((a, b) => a.ordinal - b.ordinal), paths, contextIds,
      read: {chunks: [...readChunks].sort(([a], [b]) => a - b).map(([, chunk]) => ({ordinal: chunk.ordinal,
        firstRecord: chunk.firstRecord, recordCount: chunk.recordCount, decodedSha256: chunk.decodedSha256})),
      decodedBytes: decoded, scannedRecords: touched.size}};
    let wire:DrawingDocumentNativePathEvidence;
    if(compact){
      // Logical reconstructed evidence is separately bounded; only the compact wire consumes the original64KiB.
      if(Buffer.byteLength(JSON.stringify(evidence))>DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_DECODED_BYTES)
        throw new Failure('requires_capacity','The compact path exceeds its fixed reconstructed-evidence byte budget.');
      const {records,...rest}=evidence;
      try{wire={...rest,transportProfile:DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT,compactRecords:encodeDrawingDocumentCompactPathRecords(records)};}
      catch{throw new Failure('requires_capacity','The compact path records exceed their fixed decoded transport budget.');}
    }else{wire=evidence as DrawingDocumentNativePathEvidence;}
    const maximum = Math.min(LIMITS.resultBytes, options.outputByteLimit ?? LIMITS.resultBytes);
    if (!Number.isSafeInteger(maximum) || maximum < 0 || Buffer.byteLength(JSON.stringify(wire)) > maximum)
      throw new Failure("requires_capacity", "The complete native path evidence exceeds its reserved query-sidecar byte budget.");
    check(); return wire;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (!(error instanceof Failure)) throw error;
    return {...base, status: "unavailable", code: error.code};
  }
}
