import {createHash} from "node:crypto";
import type {DrawingDocumentIndexHeader, DrawingDocumentIndexSummary, DrawingDocumentTextRecord, PdfSource} from "../src/index.js";
import {DRAWING_DOCUMENT_ENGINE_BUNDLE} from "../src/index.js";
export const SOURCE = Buffer.from("%PDF-1.7\nEXPLICITLY-SYNTHETIC-NODE-TRANSPORT-NOT-A-REAL-PDF");
export const SHA = createHash("sha256").update(SOURCE).digest("hex");
export const FRAME = {coordinateSystem: "page-points-y-up", pageNumber: 1, width: 100, height: 80,
  rotation: 0, cropBox: [0, 0, 100, 80]} as const;
export const source = (loadContent: PdfSource["loadContent"] = async () => SOURCE): PdfSource => ({sourceSha256: SHA, sizeBytes: SOURCE.length, loadContent});
export function header(): DrawingDocumentIndexHeader {
  return {type: "header", schemaVersion: "drawing-document-index.v1", parserProfile: DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile,
    parserVersion: "1.27.2.3", sourceSha256: SHA, pageNumber: 1, pageCount: 1,
    coordinateFrame: {...FRAME, cropBox: [...FRAME.cropBox]}, metadata: {synthetic: true, purpose: "portable-engine-transport-control"}};
}
export function text(ordinal: number, value = "Ab𠮷"): DrawingDocumentTextRecord {
  return {kind: "text", id: `pdf-text:${createHash("sha256").update(`synthetic-${ordinal}`).digest("hex")}`, ordinal,
    bounds: [1, 1, 9, 9], layer: "", nativeSequence: -1, clipLevel: -1, contextIds: [], quantityEligible: false,
    text: value, font: "Synthetic", fontSize: 8, flags: 0, color: 0, origin: [1, 1], direction: [1, 0], writingMode: 0,
    blockNumber: 0, lineNumber: ordinal, spanNumber: 0, partNumber: 0};
}
export function summary(rows: DrawingDocumentTextRecord[] = []): DrawingDocumentIndexSummary {
  return {type: "summary", recordCount: rows.length, pathCount: 0, segmentCount: 0, textCount: rows.length,
    textCharacters: rows.reduce((n, r) => n + [...r.text].length, 0), imageCount: 0, clipCount: 0, contextCount: 0,
    unsupportedItemCount: 0, complete: true, geometryComplete: true, textComplete: true, clippingComplete: true,
    coverageScope: "explicitly-synthetic-transport-control", fallbackReasons: [],
    resourceUsage: {peakRssKiB: 1024, cpuSeconds: 0.001, protection: "synthetic-reported-usage"}};
}
export const wire = (rows: DrawingDocumentTextRecord[] = []) => [header(), ...rows.map(record => ({type: "record", record})), summary(rows)]
  .map(value => JSON.stringify(value) + "\n").join("");
export const inspectOutput = JSON.stringify({ok: true, document: {parser: "pymupdf", parserVersion: "1.27.2.3"}, resourceUsage: {peakRssKiB: 1024}}) + "\n";
