import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentIndexManifest, DrawingDocumentIndexRecord, DrawingDocumentMeasurementBinding,
  DrawingDocumentNativeRecordRef, DrawingDocumentVectorRecord} from "#shared/applications";
import {withDrawingHeavyWorker} from "./drawing_heavy_worker_admission.js";
import {snapshotDrawingDocumentResult, sameDrawingDocumentResultSnapshot} from "./drawing_document_result_snapshot.js";
import {agentRuntimeFiltersFromAgentInput, projectAccessFromAgentInput, recordValue} from "./platform_core_runtime_tool_helpers.js";
import type {DrawingDocumentIndexToolDependencies} from "./platform_core_runtime_drawing_document_index_tool.js";
import {readDrawingDocumentIndexChunk} from "./platform_core_runtime_drawing_document_index_storage.js";
import {openDrawingDocumentMeasurementSource} from "./platform_core_runtime_drawing_document_measurement_source.js";
import {measurementBindingSchema, measurementRecordRefSchema, PDF_MEASUREMENT_LIMITS as READ_LIMITS} from "./platform_core_runtime_drawing_document_measurement_contract.js";
import {DRAWING_DOCUMENT_PATH_PROOF_LIMITS as LIMITS, DrawingDocumentPathProofError as Failure, drawingDocumentPathValueSha256,
  validateDrawingDocumentSourcePathProof, type DrawingDocumentSealedPathProofExpectation} from "./platform_core_runtime_drawing_document_path_proof_contract.js";
import {runDrawingDocumentPathProofWorkerFromSource, type DrawingDocumentPathProofWorkerOptions} from "./platform_core_runtime_drawing_document_path_proof_worker.js";
import {verifiedDrawingDocumentRingClosure} from "./platform_core_runtime_drawing_document_measurement_geometry.js";

const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
/** Private server wiring only. Callers supply immutable locators, never proof bytes or geometry. */
export type DrawingDocumentSourcePathProofOptions = {signal?: AbortSignal; worker?: DrawingDocumentPathProofWorkerOptions;
  revalidateAuthority?: () => Promise<void>};

/** Acquires the common native-work lease before any index/blob/source read. */
export function certifyDrawingDocumentSourcePath(input: unknown, binding: DrawingDocumentMeasurementBinding,
  selectedRefs: DrawingDocumentNativeRecordRef[], dependencies: DrawingDocumentIndexToolDependencies,
  options: DrawingDocumentSourcePathProofOptions = {}) {
  return withDrawingHeavyWorker(() => certifyAdmittedDrawingDocumentSourcePath(input, binding, selectedRefs, dependencies, options), options.signal);
}

/** Already admitted variant for the measurement tool's existing lease; never nest the common gate. */
export async function certifyAdmittedDrawingDocumentSourcePath(input: unknown, bindingValue: DrawingDocumentMeasurementBinding,
  selectedRefs: DrawingDocumentNativeRecordRef[], dependencies: DrawingDocumentIndexToolDependencies,
  options: DrawingDocumentSourcePathProofOptions = {}) {
  const {signal} = options; signal?.throwIfAborted();
  const binding = measurementBindingSchema.parse(bindingValue), raw = recordValue(input);
  for (const [field, expected] of Object.entries({fileId: binding.fileId, expectedSourceSha256: binding.expectedSourceSha256,
    pageNumber: binding.pageNumber, indexResultId: binding.indexResultId, indexResultSha256: binding.indexResultSha256}))
    if (raw[field] !== expected) throw new Failure("source_binding_mismatch", "The outer source binding differs from the sealed path proof locators.");
  if (!Array.isArray(selectedRefs) || !selectedRefs.length || selectedRefs.length > LIMITS.records)
    throw new Failure("selection_limit", "Source path proof needs one complete native path within the fixed record policy.");
  const refs = selectedRefs.map(ref => measurementRecordRefSchema.parse(ref));
  const access = projectAccessFromAgentInput(input);
  await options.revalidateAuthority?.(); signal?.throwIfAborted();
  const source = await openDrawingDocumentMeasurementSource(input, binding, dependencies, signal);
  if (raw.sourceResourceId !== undefined && raw.sourceResourceId !== source.source.resourceId)
    throw new Failure("source_binding_mismatch", "The source resource differs from the authorized original PDF.");
  if (!dependencies.getResult) throw new Failure("source_authority", "The sealed index result service is unavailable.");
  const filters = {...agentRuntimeFiltersFromAgentInput(input), organizationId: access.organizationId, spaceId: access.spaceId};
  const getOrigin = async () => {
    signal?.throwIfAborted();
    const origin = await dependencies.getResult!(binding.indexResultId, filters);
    // Scoped getResult supplies the immutable stored record seal. JSONB may reorder
    // object keys; reserializing it is not the original sealed result byte stream.
    if (!origin || origin.resultId !== binding.indexResultId || origin.sha256 !== binding.indexResultSha256)
      throw new Failure("source_authority", "The current index origin or immutable result seal is unavailable.");
    if (Buffer.byteLength(JSON.stringify(origin)) > 256 * 1024)
      throw new Failure("origin_limit", "The source index origin exceeds the fixed proof metadata policy.");
    return origin;
  };
  const originalOrigin = snapshotDrawingDocumentResult(await getOrigin());
  const selected = await readCompleteSealedPath(source.manifest, refs, dependencies, signal);
  const expectation: DrawingDocumentSealedPathProofExpectation = {sourceSha256: binding.expectedSourceSha256,
    pageNumber: binding.pageNumber, parserProfile: source.manifest.header.parserProfile,
    coordinateFrame: source.manifest.header.coordinateFrame, records: selected.records, neighbors: selected.neighbors,
    summary: source.manifest.summary};
  const revalidate = async () => {
    signal?.throwIfAborted(); await options.revalidateAuthority?.(); signal?.throwIfAborted();
    await source.revalidate();
    if (!sameDrawingDocumentResultSnapshot(await getOrigin(), originalOrigin))
      throw new Failure("index_origin_changed", "The authorized index origin changed during source path certification.");
  };
  await revalidate();
  const projects = dependencies.projects?.();
  if (!projects) throw new Failure("source_authority", "The authorized original PDF service is unavailable.");
  const response = await runDrawingDocumentPathProofWorkerFromSource(async () => {
    signal?.throwIfAborted();
    const stored = await projects.readResourceFile(source.source.projectId, source.source.resourceId, source.source.fileId, access);
    signal?.throwIfAborted();
    if (stored.file.projectId !== source.source.projectId || stored.file.resourceId !== source.source.resourceId
      || stored.file.fileId !== binding.fileId || stored.file.sha256 !== binding.expectedSourceSha256
      || stored.file.sizeBytes !== source.source.sizeBytes || stored.content.byteLength !== source.source.sizeBytes
      || digest(stored.content) !== binding.expectedSourceSha256)
      throw new Failure("source_changed", "The original PDF metadata or bytes changed during the governed source read.");
    await revalidate();
    return stored.content;
  }, source.source.sizeBytes, {sourceSha256: binding.expectedSourceSha256, pageNumber: binding.pageNumber,
    pathId: selected.records[0]!.pathId}, signal, options.worker);
  const proof = validateDrawingDocumentSourcePathProof(response.proof, expectation);
  const {resourceUsage: _resourceUsage, ...stableProof} = proof;
  const certificateFingerprint = drawingDocumentPathValueSha256(stableProof);
  const index = {indexResultId: binding.indexResultId, indexResultSha256: binding.indexResultSha256,
    indexManifestSha256: source.manifestSha256, pageFingerprint: binding.expectedPageFingerprint, parserProfile: proof.parserProfile};
  const authorityFingerprint = drawingDocumentPathValueSha256({source: source.source, index, certificateFingerprint});
  const envelope = {kind: "drawing_document_path_proof", schemaVersion: proof.schemaVersion, source: source.source, index,
    proof, certificateFingerprint, authorityFingerprint, supervisor: response.supervisor, quantityEligible: false, requiresHumanReview: true};
  const bytes = Buffer.from(JSON.stringify(envelope));
  if (bytes.byteLength > LIMITS.outputBytes) throw new Failure("output_limit", "The source-bound proof artifact exceeds its fixed output byte policy.");
  await revalidate();
  const blob = await dependencies.blobStore.write({collection: "tool-result-artifacts", content: bytes,
    fileName: `pdf-source-path-proof-${authorityFingerprint}.json`, mediaType: "application/json",
    metadata: {kind: "drawing_document_path_proof", sourceSha256: binding.expectedSourceSha256, pageNumber: binding.pageNumber}});
  signal?.throwIfAborted(); await revalidate();
  // A late revoked/canceled write may leave an unreferenced retention blob; it never returns a usable certificate/ref.
  if (blob.sha256 !== digest(bytes) || blob.sizeBytes !== bytes.byteLength)
    throw new Failure("artifact_integrity", "The bounded proof artifact failed its immutable storage seal.");
  const artifact = {kind: "drawing_document_path_proof" as const, sourceSha256: binding.expectedSourceSha256,
    pageNumber: binding.pageNumber, pageFingerprint: binding.expectedPageFingerprint, pathId: proof.path.pathId,
    certificateFingerprint, authorityFingerprint, payload: {kind: "tool_result_artifact" as const, blobRef: blob.blobRef,
      sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: "application/json" as const}};
  return {proof, artifact, source: source.source, index, certificateFingerprint, authorityFingerprint,
    records: selected.records, revalidate,
    closureForRing: (ringId: string) => verifiedDrawingDocumentRingClosure(ringId, proof, expectation)};
}

/** Complete path plus independently sealed adjacent ordinals, under one shared read/cache/byte budget. */
async function readCompleteSealedPath(manifest: DrawingDocumentIndexManifest, refs: DrawingDocumentNativeRecordRef[],
  dependencies: DrawingDocumentIndexToolDependencies, signal?: AbortSignal) {
  if (!manifest.summary.complete || !manifest.summary.geometryComplete || !manifest.summary.clippingComplete || manifest.summary.unsupportedItemCount)
    throw new Failure("incomplete_native_index", "Source path certification requires a complete available native index with a known clip scope.");
  const cache = new Map<number, DrawingDocumentIndexRecord[]>();
  const deadline = Date.now() + READ_LIMITS.timeoutMs;
  let decoded = 0, selectedBytes = 0;
  const ordinalRow = async (ordinal: number) => {
    signal?.throwIfAborted();
    let lo = 0, hi = manifest.chunks.length - 1, found = -1;
    while (lo <= hi) {const mid = (lo + hi) >>> 1, chunk = manifest.chunks[mid]!;
      if (ordinal < chunk.firstRecord) hi = mid - 1; else if (ordinal >= chunk.firstRecord + chunk.recordCount) lo = mid + 1;
      else {found = mid; break;}}
    if (found < 0) throw new Failure("missing_record", "A source path ordinal is outside the complete sealed index.");
    const chunk = manifest.chunks[found]!;
    let rows = cache.get(found);
    if (!rows) {
      decoded += chunk.decodedBytes;
      if (cache.size >= READ_LIMITS.readChunks || decoded > READ_LIMITS.decodedReadBytes || Date.now() > deadline)
        throw new Failure("requires_capacity", "The source path and bookends exceed their bounded sealed chunk-read policy.");
      try {rows = await readDrawingDocumentIndexChunk(dependencies.blobStore, chunk, signal);}
      catch (error) {if (signal?.aborted) throw error; throw new Failure("index_integrity", "A native source path chunk failed its immutable integrity seal.");}
      cache.set(found, rows);
    }
    signal?.throwIfAborted();
    if (Date.now() > deadline) throw new Failure("requires_capacity", "The source proof sealed-read deadline expired.");
    const row = rows[ordinal - chunk.firstRecord];
    if (!row || row.ordinal !== ordinal) throw new Failure("record_mismatch", "The native row differs from its sealed ordinal.");
    return row;
  };
  const records: DrawingDocumentVectorRecord[] = [];
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i]!, row = await ordinalRow(ref.ordinal), first = records[0];
    if (row.id !== ref.id || row.kind !== "vector" || row.segmentIndex !== i || first &&
      (row.pathId !== first.pathId || row.ordinal !== first.ordinal + i || row.nativeSequence !== first.nativeSequence
        || !isDeepStrictEqual(row.style, first.style) || row.layer !== first.layer))
      throw new Failure("incomplete_source_path", "Certification requires every segment of one ordered native source path.");
    if (row.contextIds.length || row.clipLevel !== 0 || row.scissor && row.points.some(p =>
      p[0] < row.scissor![0] || p[0] > row.scissor![2] || p[1] < row.scissor![1] || p[1] > row.scissor![3]))
      throw new Failure("unsupported_native_context", "Clipped/grouped native source paths are outside this qualified proof profile.");
    selectedBytes += Buffer.byteLength(JSON.stringify(row));
    if (selectedBytes > READ_LIMITS.selectedBytes) throw new Failure("selection_limit", "The selected native source path exceeds its fixed byte bound.");
    records.push(row);
  }
  const neighbors = new Map<number, DrawingDocumentIndexRecord>();
  for (const ordinal of [records[0]!.ordinal - 1, records[records.length - 1]!.ordinal + 1]) {
    if (ordinal < 0 || ordinal >= manifest.summary.recordCount) continue;
    const row = await ordinalRow(ordinal);
    if (row.kind !== "vector") throw new Failure("unsupported_native_context", "The path bookend is outside the graphics-only source proof profile.");
    if (row.pathId === records[0]!.pathId) throw new Failure("incomplete_source_path", "An unselected native segment remains within the requested path.");
    neighbors.set(ordinal, row);
  }
  return {records, neighbors};
}
