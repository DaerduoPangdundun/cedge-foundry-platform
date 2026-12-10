import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentRegionWorkerRequest, DrawingDocumentWorkerResponse} from "./binary_worker.js";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const fail = (): never => {throw new Error("The source-bound PDF region raster or its pixel-to-page transform is invalid.");};

/** The mature region raster checks, detached from OCR/Foundry authority. This
 * validates source/frame/ROI and outward integer grid rounding; it is not OCR. */
export function validateDrawingDocumentRegion(response: DrawingDocumentWorkerResponse, request: DrawingDocumentRegionWorkerRequest): void {
  const m = response.metadata, r = object(m.render), frame = request.expectedFrame, roi = request.roi;
  const width = r.pixelWidth, height = r.pixelHeight, scaleValue = r.scale, matrix = r.imageToPage, extent = r.pageBounds;
  if (m.ok !== true || m.kind !== "drawing_document_region" || m.schemaVersion !== 1 || m.sourceSha256 !== request.sourceSha256
    || m.parserVersion !== "1.27.2.3" || !isDeepStrictEqual(m.coordinateFrame, frame) || !isDeepStrictEqual(m.roi, roi)
    || typeof r.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(r.sha256) || !Number.isSafeInteger(r.sizeBytes)
    || Number(r.sizeBytes) < 33 || Number(r.sizeBytes) > 6 * 1024 * 1024
    || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || Number(width) < 1 || Number(height) < 1 || Number(width) > 960 || Number(height) > 960
    || Number(width) * Number(height) > 921600 || !finite(scaleValue) || scaleValue <= 0 || scaleValue > 600 / 72
    || !Array.isArray(matrix) || matrix.length !== 6 || Array.from({length: 6}, (_, i) => i).some(i => !Object.hasOwn(matrix, i) || !finite(matrix[i]))
    || !Array.isArray(extent) || extent.length !== 4 || Array.from({length: 4}, (_, i) => i).some(i => !Object.hasOwn(extent, i) || !finite(extent[i]))) fail();
  const [a, b, c, d, e, f] = matrix as number[], [l, bottom, right, top] = extent as number[], scale = Number(scaleValue);
  const maximum = Math.min(958 / Math.max(roi[2] - roi[0], roi[3] - roi[1]), 600 / 72, request.pixelsPerPagePoint ?? Infinity);
  const encoded = new DataView(new ArrayBuffer(4)); encoded.setFloat32(0, maximum);
  if (encoded.getFloat32(0) > maximum) encoded.setUint32(0, encoded.getUint32(0) - 1);
  if (scale !== encoded.getFloat32(0) || !close(a!, 1 / scale) || b !== 0 || c !== 0 || !close(d!, -1 / scale)
    || !close(l!, e!) || !close(top!, f!) || !close(right!, e! + Number(width) / scale) || !close(bottom!, f! - Number(height) / scale)
    || Math.abs(e! * scale - Math.round(e! * scale)) > 1e-4 || Math.abs((frame.height - f!) * scale - Math.round((frame.height - f!) * scale)) > 1e-4
    || l! > roi[0] + 1e-5 || bottom! > roi[1] + 1e-5 || right! < roi[2] - 1e-5 || top! < roi[3] - 1e-5
    || roi[0] - l! > 1 / scale + 1e-5 || roi[1] - bottom! > 1 / scale + 1e-5 || right! - roi[2] > 1 / scale + 1e-5 || top! - roi[3] > 1 / scale + 1e-5
    || l! < -1 / scale - 1e-5 || bottom! < -1 / scale - 1e-5 || right! > frame.width + 1 / scale + 1e-5 || top! > frame.height + 1 / scale + 1e-5) fail();
  const image = response.image;
  if (image.length !== r.sizeBytes || image.length < 33 || !image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    || image.readUInt32BE(8) !== 13 || image.toString("ascii", 12, 16) !== "IHDR" || image.readUInt32BE(16) !== width || image.readUInt32BE(20) !== height
    || createHash("sha256").update(image).digest("hex") !== r.sha256) fail();
}
