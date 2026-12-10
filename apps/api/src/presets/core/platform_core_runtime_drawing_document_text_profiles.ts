import type {DrawingDocumentTextProfileQualification} from "./platform_core_runtime_drawing_document_text_contract.js";

/** Server-only exact qualifications. These are never taken from a tool request. No ID lineage translation is performed. */
export const DRAWING_DOCUMENT_TEXT_PROFILE_QUALIFICATIONS:readonly DrawingDocumentTextProfileQualification[]=Object.freeze([
  Object.freeze({parserProfile:"pymupdf:1.27.2.3:99bcf560afb564d86b81371e6cc78e5bff28aed50154338083c97f25408ed145",parserVersion:"1.27.2.3",
    qualificationReceiptSha256:"98718640adbc036a627f7accefff5d0571b324631f651e002ca11fad739cc438",
    indexSchema:"drawing-document-index.v1" as const,textFlags:195 as const,sort:false as const,glyphsPerPart:128 as const,
    textOrder:"native-rawdict-line-span-part-order" as const,coordinatePolicy:"original-page-rotation-y-up-round6" as const,
    scope:"Original immutable 99bc native profile; independent Linux 58 files/60 pages/5,103,947 record oracle audit. This qualifies extraction compatibility, not range API/UI or Japanese OCR."}),
  Object.freeze({parserProfile:"pymupdf:1.27.2.3:d713daafbb43d303e4e488c974a5a7bc1c302e44f483055cceef6fab0ed9cabd",parserVersion:"1.27.2.3",
    qualificationReceiptSha256:"390bcb65ebb1324e859467089f8ea09c47303e6a589b0244cb8a8cf6837f00f7",
    indexSchema:"drawing-document-index.v1" as const,textFlags:195 as const,sort:false as const,glyphsPerPart:128 as const,
    textOrder:"native-rawdict-line-span-part-order" as const,coordinatePolicy:"original-page-rotation-y-up-round6" as const,
    scope:"Exact versioned d713 native profile; independent Linux 58 files/60 pages/5,103,947 record qualification and final freeze 653e71b9. Old references retain their own profiles/IDs; no runtime lineage bridge."}),
  Object.freeze({parserProfile:"pymupdf:1.27.2.3:f6c4322d484e400fc1a20605f67aaf34f15b5eb34cbc9c9beacc6a6b23125bd2",parserVersion:"1.27.2.3",
    qualificationReceiptSha256:"2c91614f6f68f1a10c30b6803457507065f3b3b430fd411dd9548e5635ff4c76",
    indexSchema:"drawing-document-index.v1" as const,textFlags:195 as const,sort:false as const,glyphsPerPart:128 as const,
    textOrder:"native-rawdict-line-span-part-order" as const,coordinatePolicy:"original-page-rotation-y-up-round6" as const,
    scope:"Exact f6c PyMuPDF1.27.2.3 native extraction compatibility: immutable58 PDFs/60 default physical pages on Windows and fresh Linux;5,103,947 records per profile/platform, complete ordered fields, original glyph/image affine and raw callback oracles. Profile-derived IDs remain distinct from old profiles; no ID lineage bridge. This receipt does not qualify visible paint, OCR, engineering quantities, API/Host/App or Agent/model acceptance."}),
  Object.freeze({
  "parserProfile": "pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62",
  "parserVersion": "1.27.2.3",
  "qualificationReceiptSha256": "4c518af1e8f9030330a36e789d90336314291844ed39327d4fa6c41179091885",
  "indexSchema": "drawing-document-index.v1",
  "textFlags": 195,
  "sort": false,
  "glyphsPerPart": 128,
  "textOrder": "native-rawdict-line-span-part-order",
  "coordinatePolicy": "original-page-rotation-y-up-round6",
  "scope": "Exact513f PyMuPDF1.27.2.3 native extraction compatibility for58 immutable original PDFs/60 default physical pages, freshly supervised on Windows and Linux:5,103,947 records per platform, complete ordered native semantics and original glyph/image/raw-callback oracles. All new-profile record IDs and unaltered fields match cross-platform. Linux current-exec VmHWM and paint-contiguity controls are independent evidence. No visible-ink reproduction, OCR, engineering quantities, API/Host/App or Agent/model acceptance."
} as const)
]);
