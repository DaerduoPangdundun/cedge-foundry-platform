import {z} from "zod";
import type {DrawingDocumentBounds, DrawingDocumentHybridAnalysis, DrawingDocumentHybridCell,
  DrawingDocumentIndexManifest, DrawingDocumentIndexRecord} from "#shared/applications";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {pdfBoundsSchema} from "./platform_core_runtime_drawing_document_index_contract.js";
import {drawingDocumentViewAffine, drawingDocumentViewRecord} from "./platform_core_runtime_drawing_document_index_query.js";
import {pdfIndexFrame, readDrawingDocumentIndexChunk} from "./platform_core_runtime_drawing_document_index_storage.js";
import {assertFoundryDrawingDocumentStoredIndex,readFoundryDrawingDocumentStoredIndexChunk,
  type FoundryDrawingDocumentStoredIndex} from "./drawing_document_stored_index_adapter.js";
import {drawingImageRegionEvidence, drawingTextRegionEvidence,
  drawingVectorRegionEvidence} from "./drawing_document_region_evidence.js";

export const drawingDocumentHybridRequestSchema = z.object({
  expectedPageFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  bounds: pdfBoundsSchema.optional(), gridColumns: z.number().int().min(1).max(8).default(6),
  gridRows: z.number().int().min(1).max(8).default(6)
});
export class DrawingDocumentHybridCapacityError extends Error {readonly code = "requires_capacity";}

/** Constant retained state per cell, independently of the number of native objects. */
export function createDrawingDocumentHybridAccumulator(bounds: DrawingDocumentBounds, columns: number, rows: number) {
  if (!bounds.every(Number.isFinite) || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]
    || !Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1 || columns > 8 || rows > 8)
    throw new Error("Invalid bounded hybrid analysis grid.");
  const width = (bounds[2] - bounds[0]) / columns, height = (bounds[3] - bounds[1]) / rows;
  const cells: DrawingDocumentHybridCell[] = Array.from({length: rows * columns}, (_, i) => {
    const x = i % columns, y = Math.floor(i / columns);
    return {id: `region-${x + 1}-${y + 1}`, bounds: [bounds[0] + x * width, bounds[1] + y * height,
      x === columns - 1 ? bounds[2] : bounds[0] + (x + 1) * width,
      y === rows - 1 ? bounds[3] : bounds[1] + (y + 1) * height], status: "no_text_evidence",
      nativeTextRecords: 0, readableGlyphs: 0, unmappedGlyphs: 0, uncertainTextRecords: 0,
      imageRecords: 0, uncertainImageRecords: 0, vectorRecords: 0, examples: [], nextAction: "no_text_evidence"};
  });
  function example(cell: DrawingDocumentHybridCell, record: DrawingDocumentIndexRecord) {
    if (record.kind !== "text" && record.kind !== "image" && record.kind !== "vector") return;
    if (cell.examples.filter(item => item.kind === record.kind).length < 2)
      cell.examples.push({kind: record.kind, id: record.id, ordinal: record.ordinal});
  }
  return {add(record: DrawingDocumentIndexRecord) {
    if (record.kind === "context" || record.kind === "clip") return;
    const b = record.bounds;
    // Inclusive for degenerate line bboxes; positive image/text area is checked below.
    if (b[0] > bounds[2] || b[2] < bounds[0] || b[1] > bounds[3] || b[3] < bounds[1]) return;
    const x0 = Math.max(0, Math.min(columns - 1, Math.floor((b[0] - bounds[0]) / width)));
    const x1 = Math.max(0, Math.min(columns - 1, Math.floor((b[2] - bounds[0]) / width)));
    const y0 = Math.max(0, Math.min(rows - 1, Math.floor((b[1] - bounds[1]) / height)));
    const y1 = Math.max(0, Math.min(rows - 1, Math.floor((b[3] - bounds[1]) / height)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const cell = cells[y * columns + x]!;
      if (record.kind === "text") {
        const proof = drawingTextRegionEvidence(record, cell.bounds);
        if (!proof.present) continue;
        cell.nativeTextRecords++; cell.readableGlyphs += proof.readableGlyphs;
        cell.unmappedGlyphs += proof.unmappedGlyphs; cell.uncertainTextRecords += Number(proof.uncertain);
      } else if (record.kind === "image") {
        const proof = drawingImageRegionEvidence(record, cell.bounds);
        if (proof === "absent") continue;
        if (proof === "uncertain") cell.uncertainImageRecords++;
        else cell.imageRecords++;
      } else if (drawingVectorRegionEvidence(record, cell.bounds)) cell.vectorRecords++;
      else continue;
      example(cell, record);
    }
  }, finish() {
    for (const cell of cells) {
      if (cell.unmappedGlyphs) {cell.status = "unmapped_text_review"; cell.nextAction = "review_native_mapping";}
      else if (cell.uncertainTextRecords || cell.uncertainImageRecords) {cell.status = "text_geometry_review"; cell.nextAction = "review_text_geometry";}
      else if (cell.readableGlyphs && cell.imageRecords) {cell.status = "mixed_native_raster"; cell.nextAction = "select_smaller_roi";}
      else if (cell.readableGlyphs) {cell.status = "native_text"; cell.nextAction = "use_native_text";}
      else if (cell.imageRecords) {cell.status = "raster_review"; cell.nextAction = "review_raster_region";}
      else if (cell.vectorRecords) {cell.status = "vector_review"; cell.nextAction = "attest_visible_outlined_text";}
    }
    return cells;
  }};
}

type DrawingDocumentHybridOptions = {manifestSha256:string;indexResultId:string;
  request:z.infer<typeof drawingDocumentHybridRequestSchema>;signal?:AbortSignal} & (
  {storedIndex:FoundryDrawingDocumentStoredIndex;store?:never;manifest?:never;readChunk?:never}
  | {storedIndex?:undefined;store:PlatformBlobStore;manifest:DrawingDocumentIndexManifest;readChunk?:typeof readDrawingDocumentIndexChunk});

/** Reads existing sealed chunks only. Projection omits clip/context materialization,
 * never their validation, logical slots or expanded-byte work. No OCR permission is issued. */
export async function analyzeDrawingDocumentHybrid(options: DrawingDocumentHybridOptions): Promise<DrawingDocumentHybridAnalysis> {
  const {signal} = options, storedIndex=options.storedIndex;
  signal?.throwIfAborted();
  if(storedIndex!==undefined){
    assertFoundryDrawingDocumentStoredIndex(storedIndex);
    if(options.store!==undefined||options.manifest!==undefined||options.readChunk!==undefined
      ||options.manifestSha256!==storedIndex.manifestSha256)throw new Error("Hybrid analysis requires one exact request-owned sealed index.");
  }
  const manifest=storedIndex===undefined?options.manifest!:storedIndex.manifest;
  const chunks=storedIndex===undefined?options.manifest!.chunks:storedIndex.chunks;
  const request=storedIndex===undefined?options.request:drawingDocumentHybridRequestSchema.parse(options.request);
  const indexResultId=options.indexResultId,manifestSha256=options.manifestSha256;
  if (request.expectedPageFingerprint !== manifest.coordinateFrame.pageFingerprint)
    throw new Error("Hybrid analysis requires the current sealed canonical page fingerprint.");
  const base = manifest.header.coordinateFrame, affine = drawingDocumentViewAffine(manifest.coordinateFrame, request.rotation);
  const swaps = request.rotation === 90 || request.rotation === 270;
  const coordinateFrame = pdfIndexFrame(manifest.header.sourceSha256, {...base,
    width: swaps ? base.height : base.width, height: swaps ? base.width : base.height,
    rotation: ((base.rotation + request.rotation) % 360) as 0 | 90 | 180 | 270});
  const roi: DrawingDocumentBounds = request.bounds ?? [0, 0, coordinateFrame.width, coordinateFrame.height];
  if (roi[0] < 0 || roi[1] < 0 || roi[2] > coordinateFrame.width || roi[3] > coordinateFrame.height || roi[0] >= roi[2] || roi[1] >= roi[3])
    throw new Error("Hybrid analysis bounds must lie inside the displayed sealed page.");
  const accumulator = createDrawingDocumentHybridAccumulator(roi, request.gridColumns, request.gridRows);
  let scannedRecords = 0, decodedBytes = 0, skippedChunks = 0;
  const deadline = Date.now() + 15_000;
  for (const chunk of chunks) {
    signal?.throwIfAborted();
    // Transform only the chunk bbox for conservative pruning, never to prove a raster footprint.
    const corners = [[chunk.bounds[0], chunk.bounds[1]], [chunk.bounds[0], chunk.bounds[3]],
      [chunk.bounds[2], chunk.bounds[1]], [chunk.bounds[2], chunk.bounds[3]]].map(([x, y]) =>
      [affine[0] * x! + affine[2] * y! + affine[4], affine[1] * x! + affine[3] * y! + affine[5]]);
    const b: DrawingDocumentBounds = [Math.min(...corners.map(p => p[0]!)), Math.min(...corners.map(p => p[1]!)),
      Math.max(...corners.map(p => p[0]!)), Math.max(...corners.map(p => p[1]!))];
    if (!chunk.kinds.some(kind => kind === "text" || kind === "vector" || kind === "image")
      || b[0] > roi[2] || b[2] < roi[0] || b[1] > roi[3] || b[3] < roi[1]) {skippedChunks++; continue;}
    const reservedBytes=decodedBytes+chunk.decodedBytes;
    if (reservedBytes > 256 * 1024 * 1024 || Date.now() > deadline)
      throw new DrawingDocumentHybridCapacityError("The native regional analysis exceeded its fixed scan budget; select a smaller region.");
    let slots:(DrawingDocumentIndexRecord|null)[];
    if(storedIndex!==undefined){
      const batch=await readFoundryDrawingDocumentStoredIndexChunk(storedIndex,chunk.ordinal,
        storedIndex.storageKind==="clip-pool-v2"?"exclude-clip-context.v1":undefined,signal);
      // The adapter independently checks this against the immutable directory.
      if(batch.usage.expandedBytes!==chunk.decodedBytes)throw new Error("The hybrid index logical work differs from its sealed directory.");
      decodedBytes+=batch.usage.expandedBytes;slots=batch.slots;
    }else{
      slots=await(options.readChunk??readDrawingDocumentIndexChunk)(options.store!,options.manifest!.chunks[chunk.ordinal]!,signal);
      decodedBytes=reservedBytes;
    }
    for (const record of slots) {
      signal?.throwIfAborted();
      if (Date.now() > deadline) throw new DrawingDocumentHybridCapacityError("The native regional analysis exceeded its fixed time budget.");
      if(record!==null)accumulator.add(drawingDocumentViewRecord(record, affine));scannedRecords++;
    }
  }
  signal?.throwIfAborted();
  return {schemaVersion: "drawing-document-hybrid-analysis.v1", indexResultId,
    indexManifestSha256: manifestSha256, parserProfile: manifest.header.parserProfile,
    canonicalPageFingerprint: manifest.coordinateFrame.pageFingerprint, canonicalCoordinateFrame: manifest.coordinateFrame, coordinateFrame, bounds: roi,
    grid: {columns: request.gridColumns, rows: request.gridRows}, cells: accumulator.finish(),
    coverage: {scanComplete: true, indexComplete: manifest.summary.complete, scannedRecords, skippedChunks, decodedBytes,
      totalRecordCount: manifest.summary.recordCount, semanticCoverage: "unavailable", textGeometry: "native_glyph_bounds",
      imageGeometry: "affine_footprint", paintVisibility: "unverified", textImageClipAssociation: "unavailable"},
    mayExecuteOcr: false, mayExecuteVlm: false, quantityEligible: false, requiresHumanReview: true};
}
