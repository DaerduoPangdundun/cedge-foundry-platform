import {isDeepStrictEqual} from "node:util";
import type {CadReviewCoordinateFrame} from "#shared/applications";
import {assertDrawingDocumentPngIdentity, DRAWING_DOCUMENT_PNG_MAX_BYTES} from "./drawing_document_png.js";

type DrawingDocumentPageBounds = [number, number, number, number];

export type DrawingDocumentRegionRaster = {
  kind: "original_pdf_region"; schemaVersion: 1; sourceSha256: string; pageFingerprint: string;
  coordinateFrame: CadReviewCoordinateFrame; roi: DrawingDocumentPageBounds; parserVersion: "1.27.2.3";
  pixelWidth: number; pixelHeight: number; sizeBytes: number; sha256: string; scale: number;
  imageToPage: [number, number, number, number, number, number]; pageBounds: DrawingDocumentPageBounds;
  artifactIndex?: number;
};
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const fail = (): never => {throw new Error("The original PDF region raster or its pixel-to-page transform is invalid.");};

/** Pure validation used by execution and durable retrieval. The affine records integer raster rounding. */
export function parseDrawingDocumentRegionRaster(value: unknown, sourceSha256: string, frame: CadReviewCoordinateFrame,
  roi: DrawingDocumentPageBounds): DrawingDocumentRegionRaster {
  const region = object(value), width = region.pixelWidth, height = region.pixelHeight, scaleValue = region.scale, matrix = region.imageToPage, extent = region.pageBounds;
  if (region.kind !== "original_pdf_region" || region.schemaVersion !== 1 || region.sourceSha256 !== sourceSha256 || region.pageFingerprint !== frame.pageFingerprint
    || !isDeepStrictEqual(region.coordinateFrame, frame) || !isDeepStrictEqual(region.roi, roi) || region.parserVersion !== "1.27.2.3"
    || typeof region.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(region.sha256) || !Number.isSafeInteger(region.sizeBytes)
    || Number(region.sizeBytes) < 33 || Number(region.sizeBytes) > DRAWING_DOCUMENT_PNG_MAX_BYTES
    || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || Number(width) < 1 || Number(height) < 1 || Number(width) > 960 || Number(height) > 960
    || Number(width) * Number(height) > 921600 || !finite(scaleValue) || scaleValue <= 0 || scaleValue > 600 / 72
    || !Array.isArray(matrix) || matrix.length !== 6 || !matrix.every(finite) || !Array.isArray(extent) || extent.length !== 4 || !extent.every(finite)
    || region.artifactIndex !== undefined && (!Number.isSafeInteger(region.artifactIndex) || Number(region.artifactIndex) < 0)) fail();
  const [a, b, c, d, e, f] = matrix as number[], [l, bottom, r, top] = extent as number[];
  const scale = Number(scaleValue);
  if (!close(a!, 1 / scale) || b !== 0 || c !== 0 || !close(d!, -1 / scale)
    || !close(l!, e!) || !close(top!, f!) || !close(r!, e! + Number(width) / scale) || !close(bottom!, f! - Number(height) / scale)
    || Math.abs(e! * scale - Math.round(e! * scale)) > 1e-4 || Math.abs((frame.height - f!) * scale - Math.round((frame.height - f!) * scale)) > 1e-4
    || l! > roi[0] + 1e-5 || bottom! > roi[1] + 1e-5 || r! < roi[2] - 1e-5 || top! < roi[3] - 1e-5
    || roi[0] - l! > 1 / scale + 1e-5 || roi[1] - bottom! > 1 / scale + 1e-5 || r! - roi[2] > 1 / scale + 1e-5 || top! - roi[3] > 1 / scale + 1e-5
    || l! < -1 / scale - 1e-5 || bottom! < -1 / scale - 1e-5 || r! > frame.width + 1 / scale + 1e-5 || top! > frame.height + 1 / scale + 1e-5) fail();
  return region as DrawingDocumentRegionRaster;
}

export function drawingDocumentRegionFromWorker(metadata: Record<string, unknown>, image: Buffer, sourceSha256: string,
  frame: CadReviewCoordinateFrame, roi: DrawingDocumentPageBounds): DrawingDocumentRegionRaster {
  const rawFrame = {...frame} as Record<string, unknown>; delete rawFrame.pageFingerprint;
  if (metadata.ok !== true || metadata.kind !== "drawing_document_region" || metadata.schemaVersion !== 1
    || metadata.sourceSha256 !== sourceSha256 || metadata.parserVersion !== "1.27.2.3" || !isDeepStrictEqual(metadata.coordinateFrame, rawFrame)
    || !isDeepStrictEqual(metadata.roi, roi)) fail();
  const render = object(metadata.render), region = parseDrawingDocumentRegionRaster({...render, kind: "original_pdf_region", schemaVersion: 1,
    sourceSha256, pageFingerprint: frame.pageFingerprint, coordinateFrame: frame, roi, parserVersion: "1.27.2.3"}, sourceSha256, frame, roi);
  assertDrawingDocumentPngIdentity(image, region);
  return region;
}

export function drawingDocumentRegionPagePoint(point: [number, number], raster: DrawingDocumentRegionRaster): [number, number] {
  const [a, b, c, d, e, f] = raster.imageToPage;
  return [Number((a * point[0] + c * point[1] + e).toFixed(6)), Number((b * point[0] + d * point[1] + f).toFixed(6))];
}
