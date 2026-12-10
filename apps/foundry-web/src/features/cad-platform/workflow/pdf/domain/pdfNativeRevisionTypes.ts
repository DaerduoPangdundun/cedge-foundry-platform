import type {PdfCompareFrame} from './pdfComparison';
export type CadReviewCoordinateFrame=PdfCompareFrame;
export type DrawingDocumentBounds=[number,number,number,number];
export type DrawingDocumentRecordKind='vector'|'text'|'image'|'clip'|'context';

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



/** A native-evidence comparison is a review candidate, never engineering approval. */
export const DRAWING_DOCUMENT_REVISION_SCHEMA = "drawing-document-revision.v1" as const;
export type DrawingDocumentRevisionSide = "primary" | "secondary";
export type DrawingDocumentRevisionStatus = "unchanged" | "added" | "removed" | "geometry-change" | "text-change" | "style-change" | "unpaired";
export type DrawingDocumentRevisionAffine = [number,number,number,number,number,number];

export interface DrawingDocumentRevisionIndexReference {
 sourceResourceId:string;fileId:string;expectedSourceSha256:string;pageNumber:number;
 indexResultId:string;indexResultSha256:string;
}
export type DrawingDocumentRevisionAlignment = {
 mode:"manual_affine";matrix:DrawingDocumentRevisionAffine;confirmed:boolean;note:string;
} | {mode:"unaligned";note:string};
export interface DrawingDocumentRevisionOptions {
 secondary:DrawingDocumentRevisionIndexReference;
 /** User sheet selection; confirmed is NOT a governed approval or quantity gate. */
 sheetPairing:{mode:"manual";confirmed:boolean;note:string};
 /** Transforms secondary canonical page-points-y-up into primary canonical space. */
 alignment:DrawingDocumentRevisionAlignment;
 coordinateTolerance:number;
 kinds?:DrawingDocumentRecordKind[];
 bounds?:DrawingDocumentBounds;
 /** Explicitly excluded primary-space regions, e.g. a human-selected title block. */
 excludedBounds?:DrawingDocumentBounds[];
 recordPairs?:Array<{primaryRecordId:string;secondaryRecordId:string}>;
 /** Display window only; full native selection is still recomputed and counted. */
 rowFilter?:"changed_or_unpaired_v1";
 /** Original sealed text-record parts only; no normalization or line joining. */
 textEvidenceMode?:"native_text_parts_v1";
 /** Opt-in bounded storage. Unaligned refs never match; aligned signatures require confirmed sheet/affine review and preserve native matching policy. */
 signatureStorageProfile?:"compact_unaligned_refs_v1"|"compact_aligned_signatures_v1";
 limit?:number;cursor?:string;
}
export interface DrawingDocumentRevisionRequest extends DrawingDocumentRevisionIndexReference {
 operation:"compare";comparison:DrawingDocumentRevisionOptions;
}
export interface DrawingDocumentRevisionSource extends DrawingDocumentRevisionIndexReference {
 sourceScope:"project_file";projectId:string;resourceId:string;sourceSha256:string;sizeBytes:number;fileName:string;
 indexManifestSha256:string;parserProfile:string;coordinateFrame:CadReviewCoordinateFrame;
}
/** A prefix of one sealed native text record, bounded to 256 Unicode scalars. */
export interface DrawingDocumentRevisionNativeTextEvidence {
 text:string;originalScalarCount:number;returnedScalarCount:number;truncated:boolean;
}
/** Raw evidence remains at these independently sealed indices; no new native IDs. */
export interface DrawingDocumentRevisionRecordReference {
 side:DrawingDocumentRevisionSide;recordId:string;ordinal:number;kind:DrawingDocumentRecordKind;
 fileId:string;sourceSha256:string;pageNumber:number;pageFingerprint:string;
 indexResultId:string;indexResultSha256:string;indexManifestSha256:string;
 pathId?:string;segmentIndex?:number;sourceBounds:DrawingDocumentBounds;alignedBounds:DrawingDocumentBounds;
 /** Required for text-kind references only when native_text_parts_v1 is requested. */
 nativeText?:DrawingDocumentRevisionNativeTextEvidence;
}
export interface DrawingDocumentRevisionRow {
 id:string;status:DrawingDocumentRevisionStatus;changes:Array<"geometry"|"text"|"style">;
 basis:"identical-source-identity"|"unique-native-content"|"unique-native-geometry"|"unique-native-anchor"|"manual-record-pair"|"no-counterpart"|"unpaired";
 primary?:DrawingDocumentRevisionRecordReference;secondary?:DrawingDocumentRevisionRecordReference;
 reason?:string;quantityEligible:false;requiresHumanReview:true;
}
export interface DrawingDocumentRevisionPage {
 schemaVersion:typeof DRAWING_DOCUMENT_REVISION_SCHEMA;comparisonSha256:string;
 primary:DrawingDocumentRevisionSource;secondary:DrawingDocumentRevisionSource;
 alignment:DrawingDocumentRevisionAlignment;sheetPairing:DrawingDocumentRevisionOptions["sheetPairing"];
 coordinateTolerance:number;records:DrawingDocumentRevisionRow[];nextCursor:string|null;pageComplete:boolean;
 summary:{rowCount:number;filteredRowCount?:number;rowsSha256:string;/** Legacy serialized-entry charge, or bounded retained arena/scratch charge under the explicit compact profile. Not process RSS. */signatureBytes:number;counts:Record<DrawingDocumentRevisionStatus,number>;changeCounts:{geometry:number;text:number;style:number};
  primary:{indexRecords:number;scannedRecords:number;selectedRecords:number;excludedRecords:number};
  secondary:{indexRecords:number;scannedRecords:number;selectedRecords:number;excludedRecords:number}};
 coverage:{comparisonComplete:boolean;scope:"native-evidence-candidates";semanticCoverage:"unavailable";rowFilter?:"changed_or_unpaired_v1";textEvidenceMode?:"native_text_parts_v1";signatureStorageProfile?:"compact_unaligned_refs_v1"|"compact_aligned_signatures_v1";
  nativeIndexComplete:{primary:boolean;secondary:boolean};filters:{kinds:DrawingDocumentRecordKind[];bounds:DrawingDocumentBounds|null;excludedBounds:DrawingDocumentBounds[]};
  limitations:string[];matchingPolicy:"unique-evidence-and-explicit-manual-pairs.v1";coordinatesPolicy:"explicit-affine-and-quantized-coordinate-keys";
  stylePolicy:"original-native-style-values";imagePixelComparison:"unavailable"};
 quantityEligible:false;requiresHumanReview:true;engineeringChangeProven:false;
}
