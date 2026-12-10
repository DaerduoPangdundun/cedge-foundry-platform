import type {CadReviewCoordinateFrame} from "./cad_review.js";
import type {DrawingDocumentBounds} from "./drawing_document_index.js";

export type DrawingDocumentHybridStatus = "native_text" | "mixed_native_raster" | "raster_review"
  | "unmapped_text_review" | "text_geometry_review" | "vector_review" | "no_text_evidence";
export interface DrawingDocumentHybridCell {
  id: string;
  bounds: DrawingDocumentBounds;
  status: DrawingDocumentHybridStatus;
  nativeTextRecords: number;
  readableGlyphs: number;
  unmappedGlyphs: number;
  uncertainTextRecords: number;
  imageRecords: number;
  uncertainImageRecords: number;
  vectorRecords: number;
  /** Bounded locators, not text replacement, OCR permission or a complete object list. */
  examples: {kind: "text" | "image" | "vector"; id: string; ordinal: number}[];
  nextAction: "use_native_text" | "select_smaller_roi" | "review_raster_region" | "review_native_mapping"
    | "review_text_geometry" | "attest_visible_outlined_text" | "no_text_evidence";
}
export interface DrawingDocumentHybridAnalysis {
  schemaVersion: "drawing-document-hybrid-analysis.v1";
  indexResultId: string;
  indexManifestSha256: string;
  parserProfile: string;
  canonicalPageFingerprint: string;
  canonicalCoordinateFrame: CadReviewCoordinateFrame;
  coordinateFrame: CadReviewCoordinateFrame;
  bounds: DrawingDocumentBounds;
  grid: {columns: number; rows: number};
  cells: DrawingDocumentHybridCell[];
  coverage: {scanComplete: true; indexComplete: boolean; scannedRecords: number; skippedChunks: number;
    decodedBytes: number; totalRecordCount: number; semanticCoverage: "unavailable";
    textGeometry: "native_glyph_bounds"; imageGeometry: "affine_footprint";
    paintVisibility: "unverified"; textImageClipAssociation: "unavailable"};
  /** A review map never substitutes for the source-bound, language-qualified ROI OCR gate. */
  mayExecuteOcr: false;
  mayExecuteVlm: false;
  quantityEligible: false;
  requiresHumanReview: true;
}
