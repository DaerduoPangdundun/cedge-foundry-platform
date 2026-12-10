import {z} from "zod";
import type {CadReviewCoordinateFrame, DrawingDocumentBounds, DrawingDocumentIndexManifest,
  DrawingDocumentIndexQueryPage, DrawingDocumentIndexRecord, DrawingDocumentPoint} from "#shared/applications";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {PDF_INDEX_LIMITS, PDF_INDEX_SCHEMA, pdfBoundsSchema} from "./platform_core_runtime_drawing_document_index_contract.js";
import {pdfIndexFrame, pdfIndexSha, readDrawingDocumentIndexChunk} from "./platform_core_runtime_drawing_document_index_storage.js";
import {openDrawingDocumentCursor, sealDrawingDocumentCursor} from "./drawing_document_cursor.js";
import {assertFoundryDrawingDocumentStoredIndex, readFoundryDrawingDocumentStoredIndexChunk, type FoundryDrawingDocumentStoredIndex} from "./drawing_document_stored_index_adapter.js";

export const drawingDocumentQuerySchema = z.object({
  indexResultId: z.string().regex(/^[a-f0-9-]{36}$/iu), indexResultSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  fileId: z.string().min(1).max(200), expectedSourceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  pageNumber: z.number().int().min(1).max(500), rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  kinds: z.array(z.enum(["vector", "text", "image", "clip", "context"])).min(1).max(5).optional(),
  bounds: pdfBoundsSchema.optional(), layer: z.string().max(512).optional(), text: z.string().min(1).max(256).optional(),
  limit: z.number().int().min(1).max(PDF_INDEX_LIMITS.queryRecords).default(256), cursor: z.string().max(2048).optional()
});
type Query = z.infer<typeof drawingDocumentQuerySchema>;
type Affine = [number, number, number, number, number, number];

/** Extra user rotation is applied once. Source IDs and the original index remain unchanged. */
export function drawingDocumentViewAffine(frame: CadReviewCoordinateFrame, rotation: Query["rotation"]): Affine {
  if (rotation === 90) return [0, -1, 1, 0, 0, frame.width];
  if (rotation === 180) return [-1, 0, 0, -1, frame.width, frame.height];
  if (rotation === 270) return [0, 1, -1, 0, frame.height, 0];
  return [1, 0, 0, 1, 0, 0];
}
const point = (p: DrawingDocumentPoint, m: Affine): DrawingDocumentPoint => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
const vector = (p: DrawingDocumentPoint, m: Affine): DrawingDocumentPoint => [m[0] * p[0] + m[2] * p[1], m[1] * p[0] + m[3] * p[1]];
function bounds(b: DrawingDocumentBounds, m: Affine): DrawingDocumentBounds {
  const points = [[b[0], b[1]], [b[0], b[3]], [b[2], b[1]], [b[2], b[3]]].map(p => point(p as DrawingDocumentPoint, m));
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}
const intersects = (a: DrawingDocumentBounds, b: DrawingDocumentBounds) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
export function drawingDocumentViewRecord(record: DrawingDocumentIndexRecord, affine: Affine): DrawingDocumentIndexRecord {
  const common = {...record, bounds: bounds(record.bounds, affine), ...(record.scissor ? {scissor: bounds(record.scissor, affine)} : {})};
  if (record.kind === "vector" || record.kind === "clip") return {...common, points: record.points.map(p => point(p, affine))} as DrawingDocumentIndexRecord;
  if (record.kind === "text") return {...common, origin: point(record.origin, affine), direction: vector(record.direction, affine),
    ...(record.glyphs ? {glyphs: record.glyphs.map(g => ({...g, origin: point(g.origin, affine), bounds: bounds(g.bounds, affine)}))} : {})} as DrawingDocumentIndexRecord;
  if (record.kind === "image") {
    const b = record.transform, a = affine;
    return {...common, transform: [a[0] * b[0]! + a[2] * b[1]!, a[1] * b[0]! + a[3] * b[1]!,
      a[0] * b[2]! + a[2] * b[3]!, a[1] * b[2]! + a[3] * b[3]!,
      a[0] * b[4]! + a[2] * b[5]! + a[4], a[1] * b[4]! + a[3] * b[5]! + a[5]]} as DrawingDocumentIndexRecord;
  }
  return common;
}

/** The query schema describes logical records. A new storage container is
 * explicitly identified separately; it is never cast into a fake v1 manifest. */
export type FoundryDrawingDocumentIndexQueryPage = DrawingDocumentIndexQueryPage & {storageSchemaVersion?: "drawing-document-index.v2"};
type QueryOptions = {store: PlatformBlobStore; manifestSha256: string; cursorBindingSha256: string; request: Query; signal?: AbortSignal}
  & ({manifest: DrawingDocumentIndexManifest; storedIndex?: undefined} | {storedIndex: FoundryDrawingDocumentStoredIndex; manifest?: undefined});
export async function queryDrawingDocumentIndex(options: QueryOptions): Promise<FoundryDrawingDocumentIndexQueryPage> {
  const request = structuredClone(options.request), signal = options.signal, storedIndex = options.storedIndex,
    manifest = storedIndex ?? options.manifest!, chunks = storedIndex?.chunks ?? options.manifest!.chunks;
  if (storedIndex) assertFoundryDrawingDocumentStoredIndex(storedIndex);
  if (storedIndex && (storedIndex.header.sourceSha256 !== request.expectedSourceSha256 || storedIndex.header.pageNumber !== request.pageNumber))
    throw new Error("The query source or page differs from its authorized stored reader.");
  const manifestSha256 = options.manifestSha256, cursorBindingSha256 = options.cursorBindingSha256, store = options.store;
  if (storedIndex && storedIndex.manifestSha256 !== manifestSha256) throw new Error("The query manifest seal differs from its authorized stored reader.");
  const storageSchemaVersion = storedIndex?.storageKind === "clip-pool-v2" ? "drawing-document-index.v2" as const : undefined;
  const affine = drawingDocumentViewAffine(manifest.coordinateFrame, request.rotation);
  const base = manifest.header.coordinateFrame, swaps = request.rotation === 90 || request.rotation === 270;
  const coordinateFrame = pdfIndexFrame(request.expectedSourceSha256, {...base,
    width: swaps ? base.height : base.width, height: swaps ? base.width : base.height,
    rotation: ((base.rotation + request.rotation) % 360) as CadReviewCoordinateFrame["rotation"]});
  const filters = {rotation: request.rotation, kinds: request.kinds ? [...new Set(request.kinds)].sort() : null,
    bounds: request.bounds ?? null, layer: request.layer ?? null, text: request.text?.normalize("NFKC").toLocaleLowerCase("en-US") ?? null};
  const querySha256 = pdfIndexSha(JSON.stringify({schemaVersion: storageSchemaVersion ?? PDF_INDEX_SCHEMA, indexManifestSha256: manifestSha256, filters}));
  let offset = 0;
  if (request.cursor) {
    const cursor = openDrawingDocumentCursor("native-index", cursorBindingSha256, request.cursor);
    if (cursor.version !== 1 || cursor.manifestSha256 !== manifestSha256 || cursor.querySha256 !== querySha256
      || !Number.isSafeInteger(cursor.offset) || Number(cursor.offset) < 0 || Number(cursor.offset) > manifest.summary.recordCount)
      throw new Error("The PDF index cursor belongs to a different snapshot, filter or frame.");
    offset = Number(cursor.offset);
  }
  const rows: DrawingDocumentIndexRecord[] = []; let bytes = 0, nextOffset = offset;
  const deadline = Date.now() + 15_000;
  const result = (next: number | null): FoundryDrawingDocumentIndexQueryPage => ({schemaVersion: PDF_INDEX_SCHEMA,
    ...(storageSchemaVersion ? {storageSchemaVersion} : {}),
    indexResultId: request.indexResultId, indexManifestSha256: manifestSha256, coordinateFrame, records: rows,
    nextCursor: next !== null ? sealDrawingDocumentCursor("native-index", cursorBindingSha256, {version: 1, manifestSha256, querySha256, offset: next}) : null,
    pageComplete: next === null, coverage: {indexComplete: manifest.summary.complete, loadedRecordCount: rows.length,
      totalRecordCount: manifest.summary.recordCount, semanticCoverage: "unavailable"},
    filters: {rotation: request.rotation, ...(request.kinds ? {kinds: [...new Set(request.kinds)]} : {}),
      ...(request.bounds ? {bounds: request.bounds} : {}), ...(request.layer !== undefined ? {layer: request.layer} : {}),
      ...(request.text ? {text: request.text} : {})}, quantityEligible: false});
  const projection = storageSchemaVersion && (filters.text || filters.kinds?.every(kind => kind !== "clip" && kind !== "context"))
    ? "exclude-clip-context.v1" as const : undefined;
  for (const chunk of chunks) {
    signal?.throwIfAborted();
    if (chunk.firstRecord + chunk.recordCount <= offset) continue;
    if (Date.now() > deadline && nextOffset > offset) return result(nextOffset);
    if (filters.kinds && !chunk.kinds.some(kind => filters.kinds!.includes(kind))
      || request.bounds && !intersects(bounds(chunk.bounds, affine), request.bounds)) {
      nextOffset = chunk.firstRecord + chunk.recordCount; continue;
    }
    const records = storedIndex
      ? (await readFoundryDrawingDocumentStoredIndexChunk(storedIndex, chunk.ordinal, projection, signal)).slots
      : await readDrawingDocumentIndexChunk(store, options.manifest!.chunks[chunk.ordinal]!, signal);
    for (const [slot, record] of records.entries()) {
      if (record === null) {if (chunk.firstRecord + slot >= offset) nextOffset = chunk.firstRecord + slot + 1; signal?.throwIfAborted(); continue;}
      if (record.ordinal < offset) continue;
      signal?.throwIfAborted();
      // Kind, original layer and native text do not change under view rotation.
      // Keep full sealed-chunk validation, but avoid copying geometry that this
      // query cannot return. Skipped rows still advance the original cursor.
      if (filters.kinds && !filters.kinds.includes(record.kind)
        || request.layer !== undefined && record.layer !== request.layer
        || filters.text && (record.kind !== "text" || !record.text.normalize("NFKC").toLocaleLowerCase("en-US").includes(filters.text))) {
        nextOffset = record.ordinal + 1; continue;
      }
      const row = drawingDocumentViewRecord(record, affine);
      const match = !request.bounds || intersects(row.bounds, request.bounds);
      if (match) {
        const size = Buffer.byteLength(JSON.stringify(row));
        if (rows.length && (rows.length >= request.limit || bytes + size > PDF_INDEX_LIMITS.queryBytes - 8192)) return result(record.ordinal);
        rows.push(row); bytes += size;
      }
      nextOffset = record.ordinal + 1;
    }
  }
  return result(null);
}
