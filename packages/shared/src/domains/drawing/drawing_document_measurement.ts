import type {CadReviewCoordinateFrame} from "./cad_review.js";
import type {DrawingDocumentBounds, DrawingDocumentPoint} from "./drawing_document_index.js";

/** Candidate evidence only. This contract deliberately carries no approval or price. */
export const DRAWING_DOCUMENT_MEASUREMENT_SCHEMA = "drawing-document-measurement.v1" as const;
export type DrawingDocumentMeasurementUnit = "mm" | "cm" | "m" | "in" | "ft";
export type DrawingDocumentNativeRecordRef = {id: string; ordinal: number};
export type DrawingDocumentNativeAnchor = {record: DrawingDocumentNativeRecordRef; pointIndex: number};
export type DrawingDocumentCalibrationDistance = {
  anchors: [DrawingDocumentNativeAnchor, DrawingDocumentNativeAnchor];
  knownDistance: number;
  unit: DrawingDocumentMeasurementUnit;
  /** Optional original native annotation, never parsed as an authoritative distance. */
  distanceTextRef?: DrawingDocumentNativeRecordRef;
};
export type DrawingDocumentScaleContext = {
  id: string;
  /** Manually declared simple polygon in the immutable canonical page frame. */
  roi: DrawingDocumentPoint[];
  primary: DrawingDocumentCalibrationDistance;
  secondary: DrawingDocumentCalibrationDistance;
  uniformScaleAssumptionAcknowledged: true;
};
export type DrawingDocumentMeasurementBinding = {
  indexResultId: string;
  indexResultSha256: string;
  fileId: string;
  expectedSourceSha256: string;
  pageNumber: number;
  expectedPageFingerprint: string;
  coordinateSpace: "canonical";
};
export type DrawingDocumentMeasurementSegment = {record: DrawingDocumentNativeRecordRef; reversed?: boolean};
export type DrawingDocumentMeasurementRing = {
  id: string;
  role: "outer" | "hole";
  segments: DrawingDocumentMeasurementSegment[];
};
export type DrawingDocumentManualInstance = {
  instanceId: string;
  label: string;
  evidence: DrawingDocumentNativeRecordRef[];
};
type Calibrated = {
  scaleContextId: string;
  /** Every known scale context for this page must be declared; overlap is checked. */
  scaleContexts: DrawingDocumentScaleContext[];
};
export type DrawingDocumentMeasurementRequest = DrawingDocumentMeasurementBinding & {
  schemaVersion: typeof DRAWING_DOCUMENT_MEASUREMENT_SCHEMA;
} & (
  | Calibrated & {kind: "length"; segments: DrawingDocumentMeasurementSegment[]; absoluteTolerancePagePoints?: number}
  | Calibrated & {kind: "area"; boundaryMode: "manual_source_boundary"; fillRule: "evenodd" | "nonzero";
      rings: DrawingDocumentMeasurementRing[]}
  | {kind: "count"; contextRoi: DrawingDocumentPoint[]; instances: DrawingDocumentManualInstance[];
      duplicateOccurrencesReviewed: true}
);
export type DrawingDocumentCalibrationEvidence = {
  contextId: string;
  roi: DrawingDocumentPoint[];
  metersPerPagePoint: number;
  outputUnit: DrawingDocumentMeasurementUnit;
  primary: DrawingDocumentCalibrationDistance & {pagePoints: [DrawingDocumentPoint, DrawingDocumentPoint]; pageDistance: number};
  secondary: DrawingDocumentCalibrationDistance & {pagePoints: [DrawingDocumentPoint, DrawingDocumentPoint]; pageDistance: number};
  crossCheckRelativeDifference: number;
  crossCheckAngleDegrees: number;
  maxCrossCheckRelativeDifference: number;
  fingerprint: string;
  status: "manually_declared_uniform_candidate";
};
export type DrawingDocumentMeasurementCandidate = {
  schemaVersion: typeof DRAWING_DOCUMENT_MEASUREMENT_SCHEMA;
  status: "candidate";
  requiresHumanReview: true;
  quantityEligible: false;
  kind: "length" | "area" | "count";
  origin: "native_geometry_manually_calibrated" | "manual_grouped_instances";
  source: {sourceScope: "project_file"; projectId: string; resourceId: string; fileId: string;
    fileName: string; sizeBytes: number; sourceSha256: string};
  index: {resultId: string; resultSha256: string; manifestSha256: string; parserProfile: string};
  coordinateFrame: CadReviewCoordinateFrame;
  actor: string;
  createdAt: string;
  geometryFingerprint: string;
  /** Includes source, index, calibration and measurement geometry; excludes presentation labels. */
  measurementFingerprint: string;
  candidateValue: number;
  candidateUnit: DrawingDocumentMeasurementUnit | `${DrawingDocumentMeasurementUnit}2` | "count";
  /** Computational interval only; excludes source fidelity and manual calibration uncertainty. */
  computationalBounds: {lower: number; upper: number; maxAbsoluteError: number;
    scope: "native_geometry_numeric_only"};
  pageGeometry?: {value: number; lower: number; upper: number; unit: "pt" | "pt2"};
  calibration?: DrawingDocumentCalibrationEvidence;
  evidence: DrawingDocumentNativeRecordRef[];
  manualInstances?: DrawingDocumentManualInstance[];
  areaBoundary?: {mode: "manual_source_boundary"; fillRule: "evenodd" | "nonzero"; rings: DrawingDocumentMeasurementRing[]};
  /** Closing edges proved from original PDF operators, not inferred from native endpoint continuity. */
  sourceClosures?: Array<{ringId: string; pathId: string; origin: "source_close_operator";
    points: [DrawingDocumentPoint, DrawingDocumentPoint]; certificateFingerprint: string; authorityFingerprint: string;
    nativeRecordsSha256: string; sourceSha256: string; pageFingerprint: string;
    indexResultId: string; indexResultSha256: string; indexManifestSha256: string;
    artifactIndex: number; artifactSha256: string}>;
  engine: {name: "source-bound-pdf-measurement"; version: "1"; algorithm: string};
  limitations: string[];
};

export type DrawingDocumentNativeFallbackRequest = DrawingDocumentMeasurementBinding & {
  roi: DrawingDocumentBounds;
  issue: "raster_text" | "outlined_text" | "unmapped_native_text";
  requestedLanguages: string[];
  /** This is a manual assertion, not a machine classification of strokes as glyphs. */
  manualVisibleTextAttestation?: true;
  evidence?: DrawingDocumentNativeRecordRef[];
};
export type DrawingDocumentNativeFallbackDecision = {
  schemaVersion: "drawing-document-native-fallback-gate.v1";
  status: "eligible_candidate_ocr" | "native_available" | "blocked";
  nativeFallbackJustified: boolean;
  mayExecuteCandidateOcr: boolean;
  mayExecuteVlm: false;
  requiresHumanReview: true;
  quantityEligible: false;
  reason: string;
  sourceSha256: string;
  indexManifestSha256: string;
  coordinateFrame: CadReviewCoordinateFrame;
  roi: DrawingDocumentBounds;
  nativeRoiEvidence: {scanComplete: boolean; nativeTextRecords: number; readableTextRecords: number;
    unmappedTextRecords: number; imageRecords: number; selectedVectorRecords: number};
  requestedLanguages: string[];
  languageQualification: {modelSha256: string; validatedLanguages: string[]; qualificationReceiptSha256: string | null};
  preservesNativeGeometry: true;
  preservesNativeText: true;
};
