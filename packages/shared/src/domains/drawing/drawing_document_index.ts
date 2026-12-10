import type {CadReviewCoordinateFrame} from "./cad_review.js";

/** Native PDF evidence is kept separate from semantic engineering quantities. */
export const DRAWING_DOCUMENT_INDEX_SCHEMA = "drawing-document-index.v1" as const;
export type DrawingDocumentPoint = [number, number];
export type DrawingDocumentBounds = [number, number, number, number];
export type DrawingDocumentCanonicalFrame = Omit<CadReviewCoordinateFrame, "pageFingerprint">;
export type DrawingDocumentRecordKind = "vector" | "text" | "image" | "clip" | "context";

export interface DrawingDocumentVectorStyle {
  type: string;
  stroke: number[] | null;
  fill: number[] | null;
  width: number;
  strokeOpacity: number;
  fillOpacity: number;
  dash: string;
  lineCap: number[];
  lineJoin: number;
  closePath: boolean;
  evenOdd: boolean;
}

interface DrawingDocumentRecordBase {
  /** Generated from the source SHA, page, parser profile and native ordinal. */
  id: string;
  ordinal: number;
  bounds: DrawingDocumentBounds;
  layer: string;
  nativeSequence: number;
  clipLevel: number;
  contextIds: string[];
  scissor?: DrawingDocumentBounds;
  quantityEligible: false;
}

export interface DrawingDocumentVectorRecord extends DrawingDocumentRecordBase {
  kind: "vector" | "clip";
  pathId: string;
  segmentIndex: number;
  shape: "line" | "bezier" | "rectangle" | "quadrilateral";
  points: DrawingDocumentPoint[];
  rectangleOrientation?: -1 | 1;
  style: DrawingDocumentVectorStyle;
}

export interface DrawingDocumentTextRecord extends DrawingDocumentRecordBase {
  kind: "text";
  text: string;
  font: string;
  fontSize: number;
  flags: number;
  color: number;
  origin: DrawingDocumentPoint;
  direction: DrawingDocumentPoint;
  writingMode: number;
  blockNumber: number;
  lineNumber: number;
  spanNumber: number;
  partNumber: number;
  glyphs?: Array<{unicode: string; origin: DrawingDocumentPoint; bounds: DrawingDocumentBounds; synthetic?: boolean}>;
}

export interface DrawingDocumentImageRecord extends DrawingDocumentRecordBase {
  kind: "image";
  xref: number;
  pixelWidth: number;
  pixelHeight: number;
  transform: number[];
}

export interface DrawingDocumentContextRecord extends DrawingDocumentRecordBase {
  kind: "context";
  contextType: "clip" | "group";
  isolated?: boolean;
  knockout?: boolean;
  opacity?: number;
  blendMode?: string;
}

export type DrawingDocumentIndexRecord = DrawingDocumentVectorRecord | DrawingDocumentTextRecord | DrawingDocumentImageRecord | DrawingDocumentContextRecord;

export interface DrawingDocumentIndexHeader {
  type: "header";
  schemaVersion: typeof DRAWING_DOCUMENT_INDEX_SCHEMA;
  parserProfile: string;
  parserVersion: string;
  sourceSha256: string;
  pageNumber: number;
  pageCount: number;
  coordinateFrame: DrawingDocumentCanonicalFrame;
  metadata: Record<string, unknown>;
}

export interface DrawingDocumentIndexSummary {
  type: "summary";
  recordCount: number;
  pathCount: number;
  segmentCount: number;
  textCount: number;
  textCharacters: number;
  imageCount: number;
  clipCount: number;
  contextCount: number;
  unsupportedItemCount: number;
  complete: boolean;
  coverageScope: string;
  fallbackReasons: string[];
  geometryComplete: boolean;
  textComplete: boolean;
  clippingComplete: boolean;
  resourceUsage?: {peakRssKiB?: number | null; cpuSeconds?: number; protection?: string};
}

export type DrawingDocumentIndexMessage = DrawingDocumentIndexHeader
  | {type: "record"; record: DrawingDocumentIndexRecord}
  | DrawingDocumentIndexSummary
  | {type: "error"; code: string; error: string};

export interface DrawingDocumentIndexChunk {
  ordinal: number;
  firstRecord: number;
  recordCount: number;
  bounds: DrawingDocumentBounds;
  kinds: DrawingDocumentRecordKind[];
  encoding: "gzip";
  decodedBytes: number;
  decodedSha256: string;
  payload: {kind: "tool_result_artifact"; blobRef: string; sha256: string; sizeBytes: number; mediaType: "application/gzip"};
}

/** Only this small immutable manifest is referenced by the sealed tool result. */
export interface DrawingDocumentIndexManifest {
  schemaVersion: typeof DRAWING_DOCUMENT_INDEX_SCHEMA;
  header: DrawingDocumentIndexHeader;
  coordinateFrame: CadReviewCoordinateFrame;
  summary: DrawingDocumentIndexSummary;
  chunks: DrawingDocumentIndexChunk[];
  nativeTextDirectory?: DrawingDocumentNativeTextDirectoryDescriptor;
  quantityEligible: false;
}

/** Storage v2 retains the native v1 stream/header, IDs and semantic coverage.
 * It has an independently sealed pooled directory, never synthetic v1 chunks. */
export const DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA = "drawing-document-index.v2" as const;
export interface DrawingDocumentPooledIndexManifest {
  schemaVersion: typeof DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA;
  header: DrawingDocumentIndexHeader;
  coordinateFrame: CadReviewCoordinateFrame;
  summary: DrawingDocumentIndexSummary;
  storage: {
    schemaVersion: "drawing-document-clip-pool-storage.v2";
    payload: {kind: "tool_result_artifact"; blobRef: string; sha256: string; sizeBytes: number; mediaType: "application/json"};
    recordCount: number;
    expandedBytes: number;
    logicalRecordsSha256: string;
    chunkCount: number;
  };
  quantityEligible: false;
}
export type DrawingDocumentStoredIndexManifest = DrawingDocumentIndexManifest | DrawingDocumentPooledIndexManifest;

/** The catalog protocol stays v1; this marker identifies a true pooled outer. */
export interface DrawingDocumentIndexCatalogItem {
  resultId: string; sha256: string; createdAt: string; parserProfile: string; parserVersion: string;
  recordCount: number; complete: boolean; geometryComplete: boolean; textComplete: boolean; clippingComplete: boolean;
  storageSchemaVersion?: typeof DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA;
}

export interface DrawingDocumentIndexQuery {
  indexResultId: string;
  indexResultSha256: string;
  fileId: string;
  expectedSourceSha256: string;
  pageNumber: number;
  rotation?: 0 | 90 | 180 | 270;
  kinds?: DrawingDocumentRecordKind[];
  bounds?: DrawingDocumentBounds;
  layer?: string;
  text?: string;
  limit?: number;
  cursor?: string;
}

export interface DrawingDocumentIndexQueryPage {
  schemaVersion: typeof DRAWING_DOCUMENT_INDEX_SCHEMA;
  indexResultId: string;
  indexManifestSha256: string;
  coordinateFrame: CadReviewCoordinateFrame;
  records: DrawingDocumentIndexRecord[];
  nextCursor: string | null;
  pageComplete: boolean;
  coverage: {indexComplete: boolean; loadedRecordCount: number; totalRecordCount: number; semanticCoverage: "unavailable"};
  filters?: {rotation: 0 | 90 | 180 | 270; kinds?: DrawingDocumentRecordKind[]; bounds?: DrawingDocumentBounds; layer?: string; text?: string};
  quantityEligible: false;
}

/** Query semantics are unchanged; the storage marker must match the independent manifest. */
export interface DrawingDocumentStoredIndexQueryPage extends DrawingDocumentIndexQueryPage {
  storageSchemaVersion?: typeof DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA;
}

/** Qualified original-stream native text directory, referenced only through the independently authorized single manifest artifact. */
export interface DrawingDocumentNativeTextDirectoryDescriptor {
 schemaVersion:"drawing-document-native-text-directory.v1";producerProfile:string;qualificationReceiptSha256:string;
 payload:{kind:"tool_result_artifact";blobRef:string;sha256:string;sizeBytes:number;mediaType:"application/json"};
 recordCount:number;textRecordCount:number;textCharacters:number;lineCount:number;
}
