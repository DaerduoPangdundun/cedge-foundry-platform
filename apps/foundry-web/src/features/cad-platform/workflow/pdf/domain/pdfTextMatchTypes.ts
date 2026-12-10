import type {PdfCompareFrame} from './pdfComparison';
export type CadReviewCoordinateFrame=PdfCompareFrame;
export type DrawingDocumentBounds=[number,number,number,number];

/** Sealed decoded-native text ranges; geometry is bbox evidence, not native quads or engineering quantities. */
export interface DrawingDocumentTextMatchProfile {
  schemaVersion:"native-text-contribution-projection.v1";normalization:"NFKC";casing:"toLocaleLowerCase(en-US)";
  unicodeVersion:string;icuVersion:string;joinPolicy:string;contributionPolicy:string;geometryPolicy:string;
  sha256:string;
}

export interface DrawingDocumentTextSourceRange {
  recordId:string;ordinal:number;spanNumber:number;partNumber:number;
  recordUtf16Start:number;recordUtf16End:number;spanUtf16Start:number;spanUtf16End:number;
}

export interface DrawingDocumentTextGlyphBounds {recordId:string;glyphIndex:number;bounds:DrawingDocumentBounds;synthetic:boolean}

export interface DrawingDocumentTextMatch {
  id:string;matchOrdinal:number;normalizedUtf16Start:number;normalizedUtf16End:number;normalizedText:string;
  lineKey:[number,number,number];lineSourceValueSha256:string;sourceRanges:DrawingDocumentTextSourceRange[];
  sourceDecodedText:string[];partialNativeCharacter:boolean;partialGlyph:boolean;syntheticGlyphPresent:boolean;
  geometry:{kind:"native_glyph_axis_aligned_bounds";bounds:DrawingDocumentBounds;canonicalBounds:DrawingDocumentBounds;
    glyphBounds:DrawingDocumentTextGlyphBounds[];coordinateSpace:"view";quadStatus:"not_present_in_frozen_index";
    quadEvidence:[];visibility:"unknown";clipAssociation:"unavailable";inkOutline:"unavailable"};
  quantityEligible:false;requiresHumanReview:true;
}

export interface DrawingDocumentTextMatchBinding {
  sourceSha256:string;pageNumber:number;parserProfile:string;pageFingerprint:string;
  indexResultId:string;indexResultSha256:string;indexManifestSha256:string;
}

export interface DrawingDocumentLegacyTextMatchPage {
  schemaVersion:"drawing-document-text-matches.v1";operation:"search_matches";
  binding:DrawingDocumentTextMatchBinding;coordinateFrame:CadReviewCoordinateFrame;canonicalFrame:CadReviewCoordinateFrame;
  profile:DrawingDocumentTextMatchProfile;qualification:{parserProfile:string;receiptSha256:string;scope:string};
  matches:DrawingDocumentTextMatch[];nextCursor:string|null;pageComplete:boolean;
  coverage:{indexComplete:true;nativeTextComplete:true;scanStartOrdinal:number;nextScanOrdinal:number;scannedRecords:number;
    scannedLines:number;readChunks:number;decodedBytes:number;totalRecordCount:number;
    stopReason:"index_end"|"match_window"|"response_window"|"scan_window"|"read_window"|"deadline";
    readingOrder:"native-line-order-only";semanticCoverage:"unavailable"};
  filters:{text:string;normalizedText:string;rotation:0|90|180|270;bounds?:DrawingDocumentBounds;layer?:string;limit:number;scanRecords:number};
  sourceRangePolicy:"record-local and complete-span decoded-native UTF-16; not PDF operator/byte/CID/GID offsets";
  quantityEligible:false;requiresHumanReview:true;
}

export interface DrawingDocumentTextMatchToolResult {
  ok:true;kind:"drawing_document";operation:"search_matches";projectId:string;
  source:{sourceScope:"project_file";projectId:string;resourceId:string;fileId:string;fileName:string;sourceSha256:string;sizeBytes:number};
  page:CadReviewCoordinateFrame&{coordinateFrame:CadReviewCoordinateFrame};textMatches:DrawingDocumentTextMatchPage;
  artifacts:[];quantityEligible:false;requiresHumanReview:true;guidance:string;
}

/** Parsed request defaults are supplied by the server. Runtime actor/App authority is separate. */
export interface DrawingDocumentTextMatchRequest {
  operation:"search_matches";fileId:string;sourceResourceId?:string;expectedSourceSha256:string;
  pageNumber:number;indexResultId:string;indexResultSha256:string;expectedPageFingerprint?:string;text:string;
  rotation:0|90|180|270;bounds?:DrawingDocumentBounds;layer?:string;limit:number;scanRecords:number;cursor?:string;searchMode?:"sealed_text_directory_v1";
}

/** Iframe input contains opaque sealed references only. The host reopens all source/index/match results. */
export interface DrawingDocumentNativeTextPreviewReference {
  indexResultId:string;indexResultSha256:string;matchResultId:string;matchResultSha256:string;focusMatchId:string;
  fileId:string;sourceResourceId:string;expectedSourceSha256:string;pageNumber:number;expectedPageFingerprint:string;
}

/** Availability of the display overlay, not actual paint/clipping visibility or measurement authority. */
export interface DrawingDocumentNativeTextPreviewAvailability {
  matchResultId:string;indexResultId:string;focusMatchId:string;focusAvailable:boolean;
  focusUnavailableReason?:"outside_page_bounds"|"degenerate_bounds";
  geometryKind:"native_glyph_axis_aligned_bounds";quadAvailable:false;
}

export interface DrawingDocumentDirectoryTextMatchPage extends Omit<DrawingDocumentLegacyTextMatchPage,"schemaVersion"|"coverage"|"filters"> {
 schemaVersion:"drawing-document-text-matches.sealed-directory.v1";mode:"sealed_text_directory_v1";
 directory:{schemaVersion:"drawing-document-native-text-directory.v1";sha256:string;producerProfile:string;qualificationReceiptSha256:string;verification:"producer-sealed-complete-lines";nonTextIntegrity:"verified-at-index-production"};
 coverage:DrawingDocumentLegacyTextMatchPage["coverage"]&{directorySkippedRecords:number};
 filters:DrawingDocumentLegacyTextMatchPage["filters"]&{searchMode:"sealed_text_directory_v1"};
}
export type DrawingDocumentTextMatchPage=DrawingDocumentLegacyTextMatchPage|DrawingDocumentDirectoryTextMatchPage;

export interface DrawingDocumentNativeTextDirectoryDescriptor {
 schemaVersion:"drawing-document-native-text-directory.v1";producerProfile:string;qualificationReceiptSha256:string;
 payload:{kind:"tool_result_artifact";blobRef:string;sha256:string;sizeBytes:number;mediaType:"application/json"};
 recordCount:number;textRecordCount:number;textCharacters:number;lineCount:number;
}

/** Bounded, SHA-checked immutable manifest data needed by the existing host DTO reader. */
export type DrawingDocumentIndexManifest={schemaVersion:'drawing-document-index.v1';quantityEligible:false;coordinateFrame:PdfCompareFrame;
 header:{schemaVersion:'drawing-document-index.v1';sourceSha256:string;pageNumber:number;parserProfile:string;coordinateFrame:Omit<PdfCompareFrame,'pageFingerprint'>};
 summary:{complete:boolean;textComplete:boolean;recordCount:number;textCharacters:number;segmentCount:number;clipCount:number;contextCount:number;textCount:number;imageCount:number};nativeTextDirectory?:DrawingDocumentNativeTextDirectoryDescriptor;chunks:unknown[]};

/** Physical v2 container, with the unchanged native v1 header. It has no classic chunks or P2 directory. */
export type DrawingDocumentPooledIndexManifest={schemaVersion:'drawing-document-index.v2';quantityEligible:false;coordinateFrame:PdfCompareFrame;
 header:DrawingDocumentIndexManifest['header']&{type:'header';parserVersion:string;pageCount:number;metadata:Record<string,unknown>};
 summary:DrawingDocumentIndexManifest['summary'];
 storage:{schemaVersion:'drawing-document-clip-pool-storage.v2';payload:{kind:'tool_result_artifact';blobRef:string;sha256:string;sizeBytes:number;mediaType:'application/json'};recordCount:number;expandedBytes:number;logicalRecordsSha256:string;chunkCount:number};
};
export type DrawingDocumentStoredIndexManifest=DrawingDocumentIndexManifest|DrawingDocumentPooledIndexManifest;
