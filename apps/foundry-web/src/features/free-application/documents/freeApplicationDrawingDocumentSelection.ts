import type {
  CadReviewCoordinateFrame,
  DrawingDocumentBounds,
  DrawingDocumentContextRecord,
  DrawingDocumentIndexRecord,
  DrawingDocumentPoint,
  DrawingDocumentVectorRecord,
  DrawingDocumentVectorStyle
} from "#shared/applications";
import type { CadView } from "../../agent-studio/editor/CadViewerRenderPolicy";
import { createCadSpatialIndex } from "../../agent-studio/editor/CadViewerSpatialIndex";
import {
  drawingDocumentTransformPoint,
  drawingDocumentViewTransform,
  type ValidatedDrawingDocumentIndexQuery,
  type ValidatedDrawingDocumentStoredIndexQuery
} from "./freeApplicationDrawingDocumentIndex";
import {drawingDocumentNativePathSelectionEvidence,type DrawingDocumentNativePathEvidence} from './freeApplicationDrawingDocumentNativePath';

/** The frozen worker/profile, including its six-decimal coordinates and rectangle orientation. */
export const DRAWING_DOCUMENT_NATIVE_SELECTION_PROFILE =
  "pymupdf:1.27.2.3:99bcf560afb564d86b81371e6cc78e5bff28aed50154338083c97f25408ed145";

/** Additional parser profiles enter only through an independently sealed geometry qualification. */
type NativeSelectionProfileQualification=Readonly<{parserProfile:string;parserVersion:'1.27.2.3';geometryModuleSha256:string;qualificationReceiptSha256:string}>;
const NATIVE_SELECTION_GEOMETRY_MODULE_SHA256='194aea143513cdec332781c4954e213ba5b6d98dbc6a9733accf3833f770451e';
// Independent geometry qualification; text extraction/directory receipts cannot authorize picking.
const NATIVE_SELECTION_ADDITIONAL_PROFILE_QUALIFICATIONS:readonly NativeSelectionProfileQualification[]=Object.freeze([
 Object.freeze({
  parserProfile:'pymupdf:1.27.2.3:f6c4322d484e400fc1a20605f67aaf34f15b5eb34cbc9c9beacc6a6b23125bd2',
  parserVersion:'1.27.2.3',
  geometryModuleSha256:'194aea143513cdec332781c4954e213ba5b6d98dbc6a9733accf3833f770451e',
  qualificationReceiptSha256:'9c787bff72b785fc86b7fc0c74b38527158d4b3f89c54db2eb9737f0b2898176'
 }),
 Object.freeze({
  parserProfile:'pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62',
  parserVersion:'1.27.2.3',
  geometryModuleSha256:'194aea143513cdec332781c4954e213ba5b6d98dbc6a9733accf3833f770451e',
  qualificationReceiptSha256:'edf1021ef4d9f1b3ca5bced7d4a810653c27642d550410f65dbfc598e5f49ad7'
 })
]);
function nativeSelectionProfileQualified(parserProfile:string,parserVersion:string):boolean{
 if(parserVersion!=='1.27.2.3')return false;
 if(parserProfile===DRAWING_DOCUMENT_NATIVE_SELECTION_PROFILE)return true;
 return NATIVE_SELECTION_ADDITIONAL_PROFILE_QUALIFICATIONS.some(entry=>entry.parserProfile===parserProfile&&entry.parserVersion===parserVersion&&entry.geometryModuleSha256===NATIVE_SELECTION_GEOMETRY_MODULE_SHA256&&/^[a-f0-9]{64}$/u.test(entry.qualificationReceiptSha256));
}

export const DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS = Object.freeze({
  windows: 64,
  records: 16384,
  pathRecords: 4096,
  segments: 32768,
  pickWork: 32768,
  pickDurationMs: 32,
  pickHits: 32,
  reportedLimitations: 48,
  curveDepth: 32,
  coordinate: 1_000_000
});

export type DrawingDocumentNativeSelectionBinding = Readonly<{
  sourceSha256: string;
  pageNumber: number;
  pageFingerprint: string;
  indexResultId: string;
  indexResultSha256: string;
  indexManifestSha256: string;
  parserProfile: string;
}>;

export type DrawingDocumentNativeSelectionLimitation =
  | "source_profile_unqualified"
  | "native_index_incomplete"
  | "partial_native_page"
  | "input_record_budget_exceeded"
  | "path_record_budget_exceeded"
  | "segment_budget_exceeded"
  | "partial_native_path"
  | "unproved_fill_closure"
  | "unproved_stroke_closure"
  | "stroke_subpath_unproved"
  | "unknown_rectangle_orientation"
  | "dash_not_supported"
  | "hairline_device_width_unreported"
  | "mixed_line_caps"
  | "miter_limit_unreported"
  | "curve_endpoint_cap_unproved"
  | "degenerate_curve_tangent"
  | "degenerate_line_direction"
  | "clip_context_unavailable"
  | "clip_path_unproved"
  | "group_compositing_unproved"
  | "selection_boundary_uncertain"
  | "pick_work_budget_exceeded"
  | "pick_time_budget_exceeded"
  | "pick_output_budget_exceeded"
  | "limitation_report_truncated"
  | "non_vector_content_not_picked"
  | "document_default_ocg_only"
  | "source_rendering_not_reproduced"
  | "stale_source_binding";

export type DrawingDocumentNativeSelectionIssue = Readonly<{
  code: DrawingDocumentNativeSelectionLimitation;
  pathId?: string;
  contextId?: string;
}>;

export type DrawingDocumentNativeSelectionModel = Readonly<{
  binding: DrawingDocumentNativeSelectionBinding;
  coordinateFrame: CadReviewCoordinateFrame;
  coverage: Readonly<{
    indexComplete: boolean;
    loadedPageComplete: boolean;
    loadedRecordCount: number;
    totalRecordCount: number;
    sourcePathCount: number;
    loadedPathCount: number;
  }>;
  limitations: readonly DrawingDocumentNativeSelectionIssue[];
  /** The authorized original PNG remains the renderer. This is a point-selection aid. */
  requiresRasterBackground: true;
  sourceRenderingFaithful: false;
  quantityEligible: false;
}>;

export type DrawingDocumentNativeSelectionHit = Readonly<{
  recordId: string;
  ordinal: number;
  pathId: string;
  mode: "stroke" | "fill";
  nativeSequence: number;
  /** A native centerline distance certificate, in page points. Never an engineering length. */
  distanceInterval?: readonly [number, number];
  geometryCertified: true;
  quantityEligible: false;
}>;

export type DrawingDocumentNativeSelectionResult = Readonly<{
  status: "complete" | "partial" | "unsupported";
  scope: "native-record-point-selection";
  binding: DrawingDocumentNativeSelectionBinding;
  point: DrawingDocumentPoint;
  hits: readonly DrawingDocumentNativeSelectionHit[];
  limitations: readonly DrawingDocumentNativeSelectionIssue[];
  work: number;
  evaluatedPaths: number;
  /** Layer restriction selects native records; it does not toggle PDF OCG rendering. */
  layerFilterOnly: true;
  sourceRenderingFaithful: false;
  callerGeometryAuthority: false;
  quantityEligible: false;
}>;

type XY = DrawingDocumentPoint;
type Line = { kind: "line"; a: XY; b: XY; record: DrawingDocumentVectorRecord };
type Cubic = { kind: "bezier"; points: [XY, XY, XY, XY]; record: DrawingDocumentVectorRecord };
type Edge = Line | Cubic;
type Contour = { edges: Edge[]; closed: boolean; intrinsic: boolean };
type NativePath = {
  id: string;
  records: DrawingDocumentVectorRecord[];
  edges: Edge[];
  contours: Contour[];
  bounds: DrawingDocumentBounds;
  complete: boolean;
  fillProved: boolean;
  style: DrawingDocumentVectorStyle;
  issues: DrawingDocumentNativeSelectionIssue[];
};
type Internals = {
  qualified: boolean;
  paths: NativePath[];
  pathIndex: ReturnType<typeof createCadSpatialIndex<NativePath>>;
  contexts: Map<string, DrawingDocumentContextRecord>;
  clips: Map<string, NativePath>;
};
const models = new WeakMap<DrawingDocumentNativeSelectionModel, Internals>();
const invalid = (message: string): never => { throw new Error(`Invalid native PDF selection: ${message}.`); };
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n)
  && Math.abs(n) <= DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.coordinate;
const point = (p: readonly number[]): XY => {
  if (p.length !== 2 || !p.every(finite)) return invalid("point");
  return [p[0]!, p[1]!];
};
const equal = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1];
const issue = (code: DrawingDocumentNativeSelectionLimitation, pathId?: string, contextId?: string): DrawingDocumentNativeSelectionIssue =>
  ({ code, ...(pathId ? { pathId } : {}), ...(contextId ? { contextId } : {}) });
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}
function bound(value: number | undefined, fallback: number, maximum: number, minimum = 1) {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum) return invalid("work limit");
  return result;
}
function frameEqual(a: CadReviewCoordinateFrame, b: CadReviewCoordinateFrame) {
  return a.coordinateSystem === b.coordinateSystem && a.pageNumber === b.pageNumber && a.pageFingerprint === b.pageFingerprint
    && a.width === b.width && a.height === b.height && a.rotation === b.rotation && a.cropBox.every((n, i) => n === b.cropBox[i]);
}
function bindingEqual(a: DrawingDocumentNativeSelectionBinding, b: DrawingDocumentNativeSelectionBinding) {
  return Object.keys(a).every(key => a[key as keyof typeof a] === b[key as keyof typeof b]);
}
function bindingFor(q: ValidatedDrawingDocumentStoredIndexQuery): DrawingDocumentNativeSelectionBinding {
  return {
    sourceSha256: q.source.sourceSha256,
    pageNumber: q.manifest.coordinateFrame.pageNumber,
    pageFingerprint: q.manifest.coordinateFrame.pageFingerprint,
    indexResultId: q.indexResult.resultId,
    indexResultSha256: q.indexResult.sha256,
    indexManifestSha256: q.indexManifestSha256,
    parserProfile: q.manifest.header.parserProfile
  };
}
type Matrix = [number, number, number, number, number, number];
function inverse(matrix: Matrix): Matrix {
  const [a, b, c, d, e, f] = matrix, determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) !== 1) return invalid("quarter-turn transform");
  return [d / determinant, -b / determinant, -c / determinant, a / determinant,
    (c * f - d * e) / determinant, (b * e - a * f) / determinant];
}
function expectedView(frame: CadReviewCoordinateFrame, viewFrame: CadReviewCoordinateFrame, rotation: 0 | 90 | 180 | 270) {
  const transform = drawingDocumentViewTransform(frame, rotation);
  if (viewFrame.coordinateSystem !== frame.coordinateSystem || viewFrame.pageNumber !== frame.pageNumber
    || viewFrame.width !== transform.width || viewFrame.height !== transform.height || viewFrame.rotation !== transform.rotation
    || !viewFrame.cropBox.every((n, i) => n === frame.cropBox[i])
    || rotation === 0 && viewFrame.pageFingerprint !== frame.pageFingerprint) return invalid("view/source frame");
  return transform;
}
/** Shared CadView inversion followed by ONE inverse additional PDF rotation. No physical unit conversion. */
export function drawingDocumentNativeSelectionPointer(options: {
  screenPoint: DrawingDocumentPoint;
  view: CadView;
  coordinateFrame: CadReviewCoordinateFrame;
  viewFrame: CadReviewCoordinateFrame;
  extraRotation: 0 | 90 | 180 | 270;
  pixelTolerance?: number;
}): { point: DrawingDocumentPoint; tolerance: number } {
  const { view } = options, screen = point(options.screenPoint), pixels = options.pixelTolerance ?? 5;
  if (![view.x, view.y, view.scale].every(Number.isFinite) || view.scale <= 0 || !finite(pixels) || pixels < 0 || pixels > 32)
    return invalid("camera");
  const transform = expectedView(options.coordinateFrame, options.viewFrame, options.extraRotation);
  const result = drawingDocumentTransformPoint([(screen[0] - view.x) / view.scale, (view.y - screen[1]) / view.scale], inverse(transform.matrix));
  const tolerance = pixels / view.scale;
  if (!finite(tolerance)) return invalid("camera tolerance");
  return { point: result, tolerance };
}

function canonicalRecord(record: DrawingDocumentIndexRecord, matrix: Matrix, rotate: boolean): DrawingDocumentIndexRecord {
  // Query records have already been view-rotated by the API. Do not rotate them forward again.
  const xy = (p: XY): XY => {
    const value = rotate ? drawingDocumentTransformPoint(p, matrix) : point(p);
    return [Math.round(value[0] * 1e6) / 1e6, Math.round(value[1] * 1e6) / 1e6];
  };
  const box = (b: DrawingDocumentBounds): DrawingDocumentBounds => {
    const corners = [xy([b[0], b[1]]), xy([b[0], b[3]]), xy([b[2], b[1]]), xy([b[2], b[3]])];
    return [Math.min(...corners.map(p => p[0])), Math.min(...corners.map(p => p[1])),
      Math.max(...corners.map(p => p[0])), Math.max(...corners.map(p => p[1]))];
  };
  const base = { ...record, bounds: box(record.bounds), contextIds: [...record.contextIds], ...(record.scissor ? { scissor: box(record.scissor) } : {}) };
  if (record.kind === "vector" || record.kind === "clip") return {
    ...base, kind: record.kind, pathId: record.pathId, segmentIndex: record.segmentIndex, shape: record.shape,
    points: record.points.map(xy), style: structuredClone(record.style),
    ...(record.rectangleOrientation !== undefined ? { rectangleOrientation: record.rectangleOrientation } : {})
  };
  if (record.kind === "text") {
    const direction: XY = rotate ? [matrix[0] * record.direction[0] + matrix[2] * record.direction[1],
      matrix[1] * record.direction[0] + matrix[3] * record.direction[1]] : [...record.direction];
    return { ...base, kind: "text", text: record.text, font: record.font, fontSize: record.fontSize, flags: record.flags, color: record.color,
      origin: xy(record.origin), direction, writingMode: record.writingMode, blockNumber: record.blockNumber,
      lineNumber: record.lineNumber, spanNumber: record.spanNumber, partNumber: record.partNumber,
      ...(record.glyphs ? { glyphs: record.glyphs.map(g => ({ ...g, origin: xy(g.origin), bounds: box(g.bounds) })) } : {}) };
  }
  if (record.kind === "image") {
    const [a, b, c, d, e, f] = record.transform as [number, number, number, number, number, number];
    const origin = xy([e, f]);
    return { ...base, kind: "image", xref: record.xref, pixelWidth: record.pixelWidth, pixelHeight: record.pixelHeight,
      transform: rotate ? [matrix[0] * a + matrix[2] * b, matrix[1] * a + matrix[3] * b,
        matrix[0] * c + matrix[2] * d, matrix[1] * c + matrix[3] * d, ...origin] : [...record.transform] };
  }
  return base;
}
function endpoints(edge: Edge): [XY, XY] {
  return edge.kind === "line" ? [edge.a, edge.b] : [edge.points[0], edge.points[3]];
}
function edgesFor(record: DrawingDocumentVectorRecord): Edge[] {
  if (record.shape === "line") return [{ kind: "line", a: record.points[0]!, b: record.points[1]!, record }];
  if (record.shape === "bezier") return [{ kind: "bezier", points: record.points as [XY, XY, XY, XY], record }];
  const vertices = record.shape === "rectangle" && record.rectangleOrientation === -1 ? [...record.points].reverse() : record.points;
  return vertices.map((a, i) => ({ kind: "line" as const, a, b: vertices[(i + 1) % vertices.length]!, record }));
}
function pathFor(records: DrawingDocumentVectorRecord[], completePage: boolean, maxPathRecords: number, remaining: { segments: number }): NativePath {
  records.sort((a, b) => a.segmentIndex - b.segmentIndex);
  const first = records[0]!, issues: DrawingDocumentNativeSelectionIssue[] = [];
  if (first.kind === "vector" ? !["s", "f", "fs"].includes(first.style.type) : first.style.type !== "clip")
    return invalid("native paint type");
  const styleKey = JSON.stringify(first.style), contextKey = JSON.stringify([first.contextIds, first.clipLevel, first.scissor ?? null, first.layer, first.nativeSequence]);
  if (records.some((r, i) => i > 0 && r.segmentIndex === records[i - 1]!.segmentIndex
    || JSON.stringify(r.style) !== styleKey || JSON.stringify([r.contextIds, r.clipLevel, r.scissor ?? null, r.layer, r.nativeSequence]) !== contextKey))
    return invalid("inconsistent sealed native path");
  const complete = completePage && records.every((r, i) => r.segmentIndex === i) && records.length <= maxPathRecords;
  if (!complete) issues.push(issue("partial_native_path", first.pathId));
  if (records.length > maxPathRecords) issues.push(issue("path_record_budget_exceeded", first.pathId));
  const edges: Edge[] = [], contours: Contour[] = [];
  let current: Contour | undefined;
  for (const record of records.slice(0, maxPathRecords)) {
    const sourceEdges = edgesFor(record);
    if (remaining.segments < sourceEdges.length) { issues.push(issue("segment_budget_exceeded", first.pathId)); break; }
    remaining.segments -= sourceEdges.length;
    edges.push(...sourceEdges);
    if (record.shape === "rectangle" || record.shape === "quadrilateral") {
      if (current) { contours.push(current); current = undefined; }
      contours.push({ edges: sourceEdges, closed: true, intrinsic: true });
      if (record.shape === "rectangle" && record.rectangleOrientation === undefined)
        issues.push(issue("unknown_rectangle_orientation", first.pathId));
      continue;
    }
    const [start, end] = endpoints(sourceEdges[0]!);
    if (!current || !equal(endpoints(current.edges[current.edges.length - 1]!)[1], start)) {
      if (current) contours.push(current);
      current = { edges: [], closed: false, intrinsic: false };
    }
    current.edges.push(sourceEdges[0]!);
    if (equal(end, endpoints(current.edges[0]!)[0])) { current.closed = true; contours.push(current); current = undefined; }
  }
  if (current) contours.push(current);
  // Explicit native segments and intrinsic re/qu edges only. closePath never supplies a guessed edge.
  const fillProved = complete && !issues.some(i => i.code === "segment_budget_exceeded" || i.code === "unknown_rectangle_orientation")
    && contours.length > 0 && contours.every(c => c.closed);
  if (!fillProved && (first.kind === "clip" || first.style.fill !== null || first.style.type.includes("f")))
    issues.push(issue("unproved_fill_closure", first.pathId));
  const paintsStroke = first.style.type.includes("s") && first.style.stroke !== null && first.style.strokeOpacity > 0;
  if (paintsStroke && first.style.closePath && contours.some(c => !c.intrinsic)) issues.push(issue("unproved_stroke_closure", first.pathId));
  // Segment item continuity does not retain source m/h operator lineage. Round caps AND round joins
  // produce the same tube at a latent subpath break; other inferred joins are not source-proved.
  const allRound = first.style.lineJoin === 1 && first.style.lineCap.every(cap => cap === 1);
  if (paintsStroke && !allRound && contours.some(c => !c.intrinsic && c.edges.length > 1))
    issues.push(issue("stroke_subpath_unproved", first.pathId));
  if (first.style.type.includes("s") && first.style.stroke !== null && first.style.strokeOpacity > 0 && first.style.lineJoin === 0
    && contours.some(c => c.edges.length > 1)) issues.push(issue("miter_limit_unreported", first.pathId));
  const coords = edges.flatMap(edge => edge.kind === "line" ? [edge.a, edge.b] : edge.points);
  // Include control hulls, not merely source bounding rectangles; stroke broad phase expands them later.
  const bounds: DrawingDocumentBounds = coords.length ? [Math.min(...coords.map(p => p[0])), Math.min(...coords.map(p => p[1])),
    Math.max(...coords.map(p => p[0])), Math.max(...coords.map(p => p[1]))] : [...first.bounds];
  const pad = first.style.width;
  return { id: first.pathId, records, edges, contours, complete, fillProved, style: first.style, issues,
    bounds: [bounds[0] - pad, bounds[1] - pad, bounds[2] + pad, bounds[3] + pad] };
}

/**
 * Host-only construction from readDrawingDocumentIndexQueryPage outputs, never an iframe raw-geometry payload.
 * Full-page membership is proved by unfiltered sealed windows AND exact ordinal coverage. A query's pageComplete
 * only terminates that query; it does not prove full path membership. All capacity limits yield explicit partial state.
 */
export type DrawingDocumentNativeSelectionOptions = {
  maxRecords?: number;
  maxPathRecords?: number;
  maxSegments?: number;
  /** Host-only, independently read sealed membership. It does not make the query or full page complete. */
  nativePaths?:readonly DrawingDocumentNativePathEvidence[];
};
export function createDrawingDocumentNativeSelection(windows:readonly ValidatedDrawingDocumentIndexQuery[],options:DrawingDocumentNativeSelectionOptions={}):DrawingDocumentNativeSelectionModel {
  if(windows.some(window=>window.manifest.schemaVersion!=="drawing-document-index.v1"))return invalid("legacy selection storage schema");
  return createDrawingDocumentStoredNativeSelection(windows,options);
}
/** Ordinary v2 query rows reuse the existing selection algorithm, without legacy path-evidence admission. */
export function createDrawingDocumentStoredNativeSelection(windows:readonly ValidatedDrawingDocumentStoredIndexQuery[],options:DrawingDocumentNativeSelectionOptions={}):DrawingDocumentNativeSelectionModel {
  if (!windows.length || windows.length > DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.windows) return invalid("query windows");
  if(windows.some(window=>window.manifest.schemaVersion!=="drawing-document-index.v1")&&options.nativePaths!==undefined)return invalid("pooled storage has no legacy path qualification");
  const first = windows[0]!, binding = bindingFor(first), frame = first.manifest.coordinateFrame;
  const maxRecords = bound(options.maxRecords, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.records, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.records);
  const maxPathRecords = bound(options.maxPathRecords, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pathRecords, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pathRecords);
  const remaining = { segments: bound(options.maxSegments, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.segments, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.segments) };
  const records = new Map<number, DrawingDocumentIndexRecord>(), identifiers = new Map<string, number>();
  const limitations: DrawingDocumentNativeSelectionIssue[] = [];
  let allUnfiltered = true, inputTruncated = false;
  for (const q of windows) {
    if (q.manifest.schemaVersion!==first.manifest.schemaVersion || !bindingEqual(binding, bindingFor(q)) || !frameEqual(frame, q.manifest.coordinateFrame)
      || q.source.fileId !== first.source.fileId || q.source.resourceId !== first.source.resourceId || q.source.projectId !== first.source.projectId
      || q.manifest.summary.recordCount !== first.manifest.summary.recordCount
      || q.manifest.header.parserVersion !== first.manifest.header.parserVersion || q.page.records.length > 512)
      return invalid("mixed source/index/page");
    const rotation = q.request.rotation ?? 0, transform = expectedView(frame, q.page.coordinateFrame, rotation);
    const matrix = inverse(transform.matrix);
    if (q.request.bounds || q.request.kinds || q.request.text !== undefined || q.request.layer !== undefined) allUnfiltered = false;
    for (const raw of q.page.records) {
      if (raw.quantityEligible !== false || !Number.isSafeInteger(raw.ordinal) || raw.ordinal < 0 || raw.ordinal >= q.manifest.summary.recordCount
        || !new RegExp(`^pdf-${raw.kind}:[a-f0-9]{64}$`, "u").test(raw.id)) return invalid("native record identity");
      if (raw.kind === "vector" || raw.kind === "clip") {
        if (!/^pdf-(?:path|clip-path):[a-f0-9]{64}$/u.test(raw.pathId) || !Number.isSafeInteger(raw.segmentIndex)
          || raw.segmentIndex < 0 || raw.points.length !== (raw.shape === "line" ? 2 : 4)) return invalid("native shape contract");
      }
      const record = canonicalRecord(raw, matrix, rotation !== 0), duplicate = records.get(record.ordinal), ordinal = identifiers.get(record.id);
      if (duplicate) {
        if (JSON.stringify(duplicate) !== JSON.stringify(record)) return invalid("changed sealed record");
        continue;
      }
      if (ordinal !== undefined && ordinal !== record.ordinal) return invalid("rebound native identifier");
      if (records.size >= maxRecords) { inputTruncated = true; continue; }
      records.set(record.ordinal, record); identifiers.set(record.id, record.ordinal);
    }
  }
  const total = first.manifest.summary.recordCount;
  const completePage = !inputTruncated && allUnfiltered && first.manifest.summary.complete && first.manifest.summary.geometryComplete
    && records.size === total && [...records.keys()].sort((a, b) => a - b).every((n, i) => n === i);
  // Compute page coverage from the original query windows BEFORE adding any bounded path/dependency evidence.
  const provenPaths=new Map<string,{kind:'vector'|'clip';firstOrdinal:number;recordCount:number}>();
  if(options.nativePaths){
    if(options.nativePaths.length>DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.windows)return invalid('path evidence count');
    for(const evidence of options.nativePaths){
      if(first.manifest.schemaVersion!=="drawing-document-index.v1")return invalid("legacy path storage schema");
      const proof=drawingDocumentNativePathSelectionEvidence(evidence,{...first,manifest:first.manifest});
      for(const raw of proof.records){
        const record=canonicalRecord(raw,[1,0,0,1,0,0],false),duplicate=records.get(record.ordinal),ordinal=identifiers.get(record.id);
        if(duplicate){if(JSON.stringify(duplicate)!==JSON.stringify(record))return invalid('changed sealed path record');continue;}
        if(ordinal!==undefined&&ordinal!==record.ordinal)return invalid('rebound path identifier');
        if(records.size>=maxRecords)return invalid('path evidence record budget');
        records.set(record.ordinal,record);identifiers.set(record.id,record.ordinal);
      }
      for(const path of proof.paths){
        const item={kind:path.kind,firstOrdinal:path.firstOrdinal,recordCount:path.recordCount},previous=provenPaths.get(path.pathId);
        if(previous&&JSON.stringify(previous)!==JSON.stringify(item))return invalid('changed sealed path interval');
        provenPaths.set(path.pathId,item);
      }
    }
  }
  const pathMembershipComplete=(values:DrawingDocumentVectorRecord[]):boolean=>{
    const proof=provenPaths.get(values[0]!.pathId);if(!proof)return false;
    const ordered=values.slice().sort((a,b)=>a.ordinal-b.ordinal);
    if(ordered.length!==proof.recordCount||ordered.some((row,i)=>row.kind!==proof.kind||row.ordinal!==proof.firstOrdinal+i||row.segmentIndex!==i))return invalid('sealed path members');
    return true;
  };
  const qualified = nativeSelectionProfileQualified(first.manifest.header.parserProfile, first.manifest.header.parserVersion);
  if (!qualified) limitations.push(issue("source_profile_unqualified"));
  if (!first.manifest.summary.complete || !first.manifest.summary.geometryComplete) limitations.push(issue("native_index_incomplete"));
  if (!completePage) limitations.push(issue("partial_native_page"));
  if (inputTruncated) limitations.push(issue("input_record_budget_exceeded"));
  const vectors = new Map<string, DrawingDocumentVectorRecord[]>(), clipRecords = new Map<string, DrawingDocumentVectorRecord[]>();
  const contexts = new Map<string, DrawingDocumentContextRecord>();
  for (const record of records.values()) {
    if (record.kind === "vector" || record.kind === "clip") {
      const map = record.kind === "vector" ? vectors : clipRecords, path = map.get(record.pathId) ?? [];
      path.push(record); map.set(record.pathId, path);
    } else if (record.kind === "context") contexts.set(record.id, record);
  }
  if (first.manifest.summary.textCount || first.manifest.summary.imageCount) limitations.push(issue("non_vector_content_not_picked"));
  const optional = first.manifest.header.metadata.optionalContent as { groupCount?: unknown } | undefined;
  if (typeof optional?.groupCount !== "number" || optional.groupCount > 0) limitations.push(issue("document_default_ocg_only"));
  // Source paint transforms, masks, text/image clipping and occlusion are not fully represented by native records.
  limitations.push(issue("source_rendering_not_reproduced"));
  const paths = [...vectors.values()].map(values => pathFor(values, completePage || pathMembershipComplete(values), maxPathRecords, remaining));
  // An unreported miter limit can extend a join beyond every finite broad-phase pad. Do not claim
  // complete no-hit coverage for such a source path merely because its control bounds missed p.
  if (paths.some(path => path.issues.some(i => i.code === "miter_limit_unreported"))) limitations.push(issue("miter_limit_unreported"));
  const clips = new Map<string, NativePath>();
  for (const values of clipRecords.values()) {
    const path = pathFor(values, (completePage || pathMembershipComplete(values)) && first.manifest.summary.clippingComplete, maxPathRecords, remaining);
    const ownerId = values[0]!.contextIds.at(-1), owner = ownerId ? contexts.get(ownerId) : undefined;
    if (!owner || owner.contextType !== "clip" || clips.has(owner.id)) {
      limitations.push(issue("clip_context_unavailable", path.id, ownerId)); continue;
    }
    clips.set(owner.id, path);
  }
  const model = freeze<DrawingDocumentNativeSelectionModel>({
    binding, coordinateFrame: structuredClone(frame),
    coverage: { indexComplete: first.manifest.summary.complete, loadedPageComplete: completePage, loadedRecordCount: records.size,
      totalRecordCount: total, sourcePathCount: first.manifest.summary.pathCount, loadedPathCount: paths.length },
    limitations: limitations.length <= DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.reportedLimitations ? limitations
      : [...limitations.slice(0, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.reportedLimitations - 1), issue("limitation_report_truncated")],
    requiresRasterBackground: true, sourceRenderingFaithful: false, quantityEligible: false
  });
  models.set(model, { qualified, paths, contexts, clips, pathIndex: createCadSpatialIndex(paths) });
  return model;
}

class WorkLimit extends Error {
  constructor(readonly code: "pick_work_budget_exceeded" | "pick_time_budget_exceeded") { super(code); }
}
type Work = { count: number; maximum: number; deadline: number };
function spend(work: Work) {
  if (++work.count > work.maximum) { work.count = work.maximum; throw new WorkLimit("pick_work_budget_exceeded"); }
  if ((work.count & 31) === 1 && performance.now() >= work.deadline) throw new WorkLimit("pick_time_budget_exceeded");
}
function midpoint(a: XY, b: XY): XY { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
function split(points: Cubic["points"]): [Cubic["points"], Cubic["points"]] {
  const [a, b, c, d] = points, ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d), abc = midpoint(ab, bc), bcd = midpoint(bc, cd), m = midpoint(abc, bcd);
  return [[a, ab, abc, m], [m, bcd, cd, d]];
}
function distanceLine(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0], dy = b[1] - a[1], denominator = dx * dx + dy * dy;
  const t = denominator === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / denominator));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function numericPad(points: readonly XY[], p: XY) {
  return Math.max(1, Math.abs(p[0]), Math.abs(p[1]), ...points.flatMap(v => v.map(Math.abs))) * Number.EPSILON * 128;
}
function flatness(points: Cubic["points"]) { return Math.max(distanceLine(points[1], points[0], points[3]), distanceLine(points[2], points[0], points[3])); }
function curveNode(points: Cubic["points"], p: XY, depth: number) {
  const error = flatness(points), distance = distanceLine(p, points[0], points[3]), pad = numericPad(points, p);
  const left = Math.min(...points.map(v => v[0])), right = Math.max(...points.map(v => v[0])), bottom = Math.min(...points.map(v => v[1])), top = Math.max(...points.map(v => v[1]));
  const boxDistance = Math.hypot(Math.max(left - p[0], 0, p[0] - right), Math.max(bottom - p[1], 0, p[1] - top));
  const m = split(points)[0][3];
  return { points, depth, low: Math.max(0, boxDistance - pad, distance - error - pad),
    high: Math.min(Math.hypot(p[0] - points[0][0], p[1] - points[0][1]), Math.hypot(p[0] - points[3][0], p[1] - points[3][1]),
      Math.hypot(p[0] - m[0], p[1] - m[1]), distance + error) + pad };
}
type CurveNode = ReturnType<typeof curveNode>;
function heapPush(heap: CurveNode[], node: CurveNode) {
  heap.push(node); let i = heap.length - 1;
  while (i > 0) { const parent = (i - 1) >> 1; if (heap[parent]!.low <= node.low) break; heap[i] = heap[parent]!; i = parent; }
  heap[i] = node;
}
function heapPop(heap: CurveNode[]) {
  const first = heap[0]!, last = heap.pop()!;
  if (heap.length) {
    let i = 0;
    while (i * 2 + 1 < heap.length) {
      const left = i * 2 + 1, right = left + 1, child = right < heap.length && heap[right]!.low < heap[left]!.low ? right : left;
      if (last.low <= heap[child]!.low) break;
      heap[i] = heap[child]!; i = child;
    }
    heap[i] = last;
  }
  return first;
}
/** Convex-hull / chord-tube branch-and-bound. A cubic is never replaced by its bounding box for a hit. */
function curveDistance(points: Cubic["points"], p: XY, precision: number, work: Work): [number, number] {
  const heap: CurveNode[] = [curveNode(points, p, 0)];
  let high = heap[0]!.high;
  while (heap.length) {
    spend(work);
    const low = heap[0]!.low;
    if (high - low <= precision) return [low, high];
    const node = heapPop(heap);
    if (node.low > high) continue;
    if (node.depth >= DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.curveDepth) return [Math.min(low, node.low), high];
    for (const child of split(node.points)) {
      const item = curveNode(child, p, node.depth + 1);
      high = Math.min(high, item.high);
      if (item.low <= high) heapPush(heap, item);
    }
  }
  return [high, high];
}
function windingLine(p: XY, a: XY, b: XY) {
  const cross = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
  return a[1] <= p[1] && b[1] > p[1] && cross > 0 ? 1 : a[1] > p[1] && b[1] <= p[1] && cross < 0 ? -1 : 0;
}
type Containment = "inside" | "outside" | "uncertain";
function contains(path: NativePath, p: XY, work: Work): Containment {
  let winding = 0;
  for (const edge of path.edges) {
    if (edge.kind === "line") {
      spend(work);
      if (distanceLine(p, edge.a, edge.b) <= numericPad([edge.a, edge.b], p)) return "uncertain";
      winding += windingLine(p, edge.a, edge.b); continue;
    }
    const pending = [{ points: edge.points, depth: 0 }];
    while (pending.length) {
      spend(work);
      const node = pending.pop()!, error = flatness(node.points), pad = numericPad(node.points, p);
      // The curve/chord homotopy stays in this convex tube, which does not contain p.
      // Its winding is therefore identical even if the chord itself is a coarse display approximation.
      if (distanceLine(p, node.points[0], node.points[3]) > error + pad) {
        winding += windingLine(p, node.points[0], node.points[3]); continue;
      }
      if (node.depth >= DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.curveDepth) return "uncertain";
      const [left, right] = split(node.points);
      pending.push({ points: right, depth: node.depth + 1 }, { points: left, depth: node.depth + 1 });
    }
  }
  return (path.style.evenOdd ? Math.abs(winding) % 2 !== 0 : winding !== 0) ? "inside" : "outside";
}
function insideBounds(p: XY, bounds: DrawingDocumentBounds) { return p[0] >= bounds[0] && p[0] <= bounds[2] && p[1] >= bounds[1] && p[1] <= bounds[3]; }
function tangent(edge: Edge, end: boolean): XY | null {
  if (edge.kind === "line") {
    const v: XY = [edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]], length = Math.hypot(...v);
    return length > 0 ? [v[0] / length, v[1] / length] : null;
  }
  const points = end ? [...edge.points].reverse() : edge.points, a = points[0]!;
  // The first nonzero derivative term supplies the one-sided tangent, including repeated endpoint controls.
  for (const b of points.slice(1)) {
    const v: XY = [b[0] - a[0], b[1] - a[1]], length = Math.hypot(...v);
    if (length > 0) return [v[0] / length * (end ? -1 : 1), v[1] / length * (end ? -1 : 1)];
  }
  return null;
}
function polygonDistance(p: XY, vertices: readonly XY[]) {
  let winding = 0, distance = Infinity;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]!, b = vertices[(i + 1) % vertices.length]!;
    winding += windingLine(p, a, b); distance = Math.min(distance, distanceLine(p, a, b));
  }
  return winding !== 0 ? 0 : distance;
}
function lineStrokeDistance(edge: Line, p: XY, radius: number, cap: number): number {
  if (cap === 1) return Math.max(0, distanceLine(p, edge.a, edge.b) - radius);
  const dx = edge.b[0] - edge.a[0], dy = edge.b[1] - edge.a[1], length = Math.hypot(dx, dy);
  if (length === 0) return Infinity; // A square cap cannot acquire an invented axis from a zero-length native line.
  const along = ((p[0] - edge.a[0]) * dx + (p[1] - edge.a[1]) * dy) / length;
  const normal = Math.abs(((p[0] - edge.a[0]) * dy - (p[1] - edge.a[1]) * dx) / length), extension = cap === 2 ? radius : 0;
  return Math.hypot(Math.max(-extension - along, 0, along - length - extension), Math.max(normal - radius, 0));
}
type StrokeAnswer = { hit?: { record: DrawingDocumentVectorRecord; distance: [number, number] }; issues: DrawingDocumentNativeSelectionIssue[] };
function stroke(path: NativePath, p: XY, tolerance: number, precision: number, work: Work): StrokeAnswer {
  const issues: DrawingDocumentNativeSelectionIssue[] = [], s = path.style, radius = s.width / 2;
  if (!s.type.includes("s") || s.stroke === null || s.strokeOpacity === 0) return { issues };
  if (!/^\[\s*\]\s*(?:[+-]?0(?:\.0*)?)\s*$/u.test(s.dash)) return { issues: [issue("dash_not_supported", path.id)] };
  if (radius === 0) return { issues: [issue("hairline_device_width_unreported", path.id)] };
  if (s.lineCap.some(n => n !== s.lineCap[0])) return { issues: [issue("mixed_line_caps", path.id)] };
  const cap = s.lineCap[0] ?? 0;
  let best: StrokeAnswer["hit"];
  const select = (record: DrawingDocumentVectorRecord, distance: [number, number]) => {
    if (!best || distance[1] < best.distance[1]) best = { record, distance };
  };
  for (const contour of path.contours) {
    const closedStroke = contour.intrinsic;
    const allRound = s.lineJoin === 1 && cap === 1;
    for (let i = 0; i < contour.edges.length; i++) {
      spend(work);
      const edge = contour.edges[i]!, isStart = i === 0 && !closedStroke, isEnd = i === contour.edges.length - 1 && !closedStroke;
      // Internal edges have butt ends; proven round/bevel joins are handled separately below.
      // For a partial path only the known segment's interior is proved, never guessed endpoint caps/joins.
      const edgeCap = path.complete && !s.closePath && (isStart || isEnd) ? cap : 0;
      if (edge.kind === "line") {
        if (equal(edge.a, edge.b)) {
          if (path.complete && cap === 1 && !closedStroke && !s.closePath) {
            const distance = Math.hypot(p[0] - edge.a[0], p[1] - edge.a[1]);
            if (distance <= radius + tolerance) select(edge.record, [distance, distance]);
          } else if (cap !== 0) issues.push(issue("degenerate_line_direction", path.id));
          continue;
        }
        // An edge at only one end cannot use that end's cap at its other (internal) end.
        const a = lineStrokeDistance(edge, p, radius, 0);
        let d = a;
        if (path.complete && !closedStroke && contour.edges.length === 1 && !s.closePath) d = lineStrokeDistance(edge, p, radius, cap);
        else if (path.complete && edgeCap !== 0) {
          const direction = tangent(edge, false)!;
          for (const [endpoint, outward] of [[edge.a, -1], [edge.b, 1]] as const) {
            if (outward === -1 && !isStart || outward === 1 && !isEnd) continue;
            const x = p[0] - endpoint[0], y = p[1] - endpoint[1], axial = (x * direction[0] + y * direction[1]) * outward;
            if (axial < 0) continue;
            if (cap === 1) d = Math.min(d, Math.max(0, Math.hypot(x, y) - radius));
            else d = Math.min(d, Math.hypot(Math.max(axial - radius, 0), Math.max(Math.abs(x * direction[1] - y * direction[0]) - radius, 0)));
          }
        }
        if (d <= tolerance) select(edge.record, [distanceLine(p, edge.a, edge.b), distanceLine(p, edge.a, edge.b)]);
      } else {
        const distance = curveDistance(edge.points, p, precision, work), threshold = radius + tolerance;
        if (distance[0] > threshold) continue;
        const [a, b] = endpoints(edge), nearStart = Math.hypot(p[0] - a[0], p[1] - a[1]) <= threshold,
          nearEnd = Math.hypot(p[0] - b[0], p[1] - b[1]) <= threshold;
        // Endpoint discs are the only part of a centerline tube that can overstate a butt/square cap.
        // Outside those discs the nearest tube point is interior; inside one require a proven round join/cap
        // or an inward/tangential endpoint direction. Ambiguous outward regions are never selected by guessing.
        let capsProved = true;
        for (const [near, endpoint, atEnd, atContourEnd] of [[nearStart, a, false, isStart], [nearEnd, b, true, isEnd]] as const) {
          if (!near) continue;
          const direction = tangent(edge, atEnd);
          if (!direction) { issues.push(issue("degenerate_curve_tangent", path.id)); capsProved = false; continue; }
          const outward = ((p[0] - endpoint[0]) * direction[0] + (p[1] - endpoint[1]) * direction[1]) * (atEnd ? 1 : -1);
          const roundProved = path.complete && (allRound || (contour.intrinsic ? s.lineJoin === 1 : atContourEnd && !s.closePath && cap === 1));
          if (outward > numericPad([endpoint], p) && !roundProved) {
            issues.push(issue("curve_endpoint_cap_unproved", path.id)); capsProved = false;
          }
        }
        if (!capsProved) continue;
        if (distance[1] <= threshold) select(edge.record, distance);
        else issues.push(issue("selection_boundary_uncertain", path.id));
      }
    }
    if (!path.complete || contour.edges.length < 2 || !contour.intrinsic && !allRound) continue;
    for (let i = 1; i < contour.edges.length + (closedStroke ? 1 : 0); i++) {
      spend(work);
      const before = contour.edges[(i - 1) % contour.edges.length]!, after = contour.edges[i % contour.edges.length]!, at = endpoints(before)[1];
      if (Math.hypot(p[0] - at[0], p[1] - at[1]) > radius * 2 + tolerance) continue;
      if (s.lineJoin === 1) {
        if (Math.hypot(p[0] - at[0], p[1] - at[1]) <= radius + tolerance) select(before.record, [Math.hypot(p[0] - at[0], p[1] - at[1]), Math.hypot(p[0] - at[0], p[1] - at[1])]);
      } else if (s.lineJoin === 2) {
        const incoming = tangent(before, true), outgoing = tangent(after, false);
        if (!incoming || !outgoing) { issues.push(issue("degenerate_curve_tangent", path.id)); continue; }
        const cross = incoming[0] * outgoing[1] - incoming[1] * outgoing[0], side = cross >= 0 ? -1 : 1;
        const a: XY = [at[0] - incoming[1] * radius * side, at[1] + incoming[0] * radius * side],
          b: XY = [at[0] - outgoing[1] * radius * side, at[1] + outgoing[0] * radius * side];
        if (polygonDistance(p, [at, a, b]) <= tolerance) select(before.record, [Math.hypot(p[0] - at[0], p[1] - at[1]), Math.hypot(p[0] - at[0], p[1] - at[1])]);
      } else issues.push(issue("miter_limit_unreported", path.id));
    }
  }
  return { ...(best ? { hit: best } : {}), issues };
}

/**
 * Native point picking, not final PDF pixel visibility, area selection or an engineering measurement.
 * tolerance expands solid strokes in PAGE POINTS. Fill and clip predicates use the anchor itself, so a
 * pointer in a hole/fully clipped region cannot be selected from a bounding rectangle or a padded mask.
 * Hits are certified; uncertain boundaries, unsupported paint styles and exhausted work are explicit.
 */
export function pickDrawingDocumentNativeSelection(model: DrawingDocumentNativeSelectionModel, request: {
  binding: DrawingDocumentNativeSelectionBinding;
  point: DrawingDocumentPoint;
  tolerance?: number;
  precision?: number;
  layer?: string;
  maxWork?: number;
  maxHits?: number;
  maxDurationMs?: number;
}): DrawingDocumentNativeSelectionResult {
  const internal = models.get(model);
  if (!internal) return invalid("host selection model");
  const p = point(request.point), tolerance = request.tolerance ?? 0, precision = request.precision ?? 1e-4;
  if (!finite(tolerance) || tolerance < 0 || !finite(precision) || precision < 1e-8 || precision > 1
    || request.layer !== undefined && (typeof request.layer !== "string" || request.layer.length > 4096)) return invalid("pick settings");
  const duration = request.maxDurationMs ?? 16;
  if (!Number.isFinite(duration) || duration < 1 || duration > DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pickDurationMs) return invalid("pick deadline");
  const work: Work = { count: 0, maximum: bound(request.maxWork, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pickWork, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pickWork), deadline: performance.now() + duration };
  const maxHits = bound(request.maxHits, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pickHits, DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.pickHits);
  const limitations: DrawingDocumentNativeSelectionIssue[] = [...model.limitations], hits: DrawingDocumentNativeSelectionHit[] = [];
  let evaluatedPaths = 0, unsupported = false;
  const addIssues = (values: readonly DrawingDocumentNativeSelectionIssue[]) => {
    for (const value of values) if (!limitations.some(i => i.code === value.code && i.pathId === value.pathId && i.contextId === value.contextId)) {
      if (limitations.length < DRAWING_DOCUMENT_NATIVE_SELECTION_LIMITS.reportedLimitations) limitations.push(value);
      else if (!limitations.some(i => i.code === "pick_output_budget_exceeded")) limitations[limitations.length - 1] = issue("pick_output_budget_exceeded");
    }
  };
  if (!bindingEqual(model.binding, request.binding)) { addIssues([issue("stale_source_binding")]); unsupported = true; }
  else if (!internal.qualified) unsupported = true;
  else if (insideBounds(p, [0, 0, model.coordinateFrame.width, model.coordinateFrame.height])) {
    const candidates = [...internal.pathIndex.query([p[0] - tolerance, p[1] - tolerance, p[0] + tolerance, p[1] + tolerance]).items];
    // Native paint order, without pretending that rawdict text/images have a vector paint sequence.
    candidates.sort((a, b) => b.records[0]!.nativeSequence - a.records[0]!.nativeSequence || b.records[0]!.ordinal - a.records[0]!.ordinal);
    const clipCache = new Map<string, Containment>();
    try {
      for (const path of candidates) {
        spend(work); evaluatedPaths++;
        const first = path.records[0]!;
        if (request.layer !== undefined && first.layer !== request.layer) continue;
        if (first.scissor && !insideBounds(p, first.scissor)) continue;
        let clipped = false, clipUnproved = false;
        if (first.clipLevel > 0 && !first.contextIds.length) { addIssues([issue("clip_context_unavailable", path.id)]); clipUnproved = true; }
        for (const id of first.contextIds) {
          const context = internal.contexts.get(id);
          if (!context) { addIssues([issue("clip_context_unavailable", path.id, id)]); clipUnproved = true; continue; }
          if (context.contextType === "group") {
            if (context.opacity === 0) { clipped = true; break; }
            if (context.opacity !== 1 || context.blendMode !== "Normal" || context.knockout !== false || context.isolated !== false) {
              addIssues([issue("group_compositing_unproved", path.id, id)]); clipUnproved = true;
            }
            continue;
          }
          const clip = internal.clips.get(id);
          if (!clip?.fillProved) { addIssues([issue("clip_path_unproved", path.id, id)]); clipUnproved = true; continue; }
          let result = clipCache.get(id);
          if (!result) { result = contains(clip, p, work); clipCache.set(id, result); }
          if (result === "outside") { clipped = true; break; }
          if (result === "uncertain") { addIssues([issue("selection_boundary_uncertain", path.id, id)]); clipUnproved = true; }
        }
        if (clipped || clipUnproved) continue;
        addIssues(path.issues);
        let selected: DrawingDocumentNativeSelectionHit | undefined;
        if (path.style.type.includes("f") && path.style.fill !== null && path.style.fillOpacity > 0) {
          if (path.fillProved) {
            const result = contains(path, p, work);
            if (result === "inside") selected = { recordId: first.id, ordinal: first.ordinal, pathId: path.id, mode: "fill", nativeSequence: first.nativeSequence,
              geometryCertified: true, quantityEligible: false };
            else if (result === "uncertain") addIssues([issue("selection_boundary_uncertain", path.id)]);
          }
        }
        if (!selected) {
          const answer = stroke(path, p, tolerance, precision, work);
          addIssues(answer.issues);
          if (answer.hit) selected = { recordId: answer.hit.record.id, ordinal: answer.hit.record.ordinal, pathId: path.id, mode: "stroke", nativeSequence: first.nativeSequence,
            distanceInterval: answer.hit.distance, geometryCertified: true, quantityEligible: false };
        }
        if (selected) {
          if (hits.length >= maxHits) { addIssues([issue("pick_output_budget_exceeded")]); break; }
          hits.push(selected);
        }
      }
    } catch (error) {
      if (!(error instanceof WorkLimit)) throw error;
      addIssues([issue(error.code)]);
    }
  }
  const geometricLimitations = limitations.filter(i => !["source_rendering_not_reproduced", "document_default_ocg_only", "non_vector_content_not_picked"].includes(i.code));
  return freeze<DrawingDocumentNativeSelectionResult>({
    status: unsupported ? "unsupported" : geometricLimitations.length ? "partial" : "complete",
    scope: "native-record-point-selection", binding: model.binding, point: p, hits, limitations, work: work.count, evaluatedPaths,
    layerFilterOnly: true, sourceRenderingFaithful: false, callerGeometryAuthority: false, quantityEligible: false
  });
}
