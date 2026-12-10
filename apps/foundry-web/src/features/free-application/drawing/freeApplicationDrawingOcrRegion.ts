import type {CadReviewCoordinateFrame} from "#shared/applications";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
function fail(): never {throw new Error("The original PDF ROI raster, native proof or pixel-to-page transform changed.");}
const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (a && b && typeof a === "object" && typeof b === "object") {const x = object(a), y = object(b), keys = Object.keys(x);
    return keys.length === Object.keys(y).length && keys.every(key => equal(x[key], y[key]));} return false;
};
export type DrawingOcrRegionRaster = {pixelWidth: number; pixelHeight: number; scale: number;
  imageToPage: [number, number, number, number, number, number]; pageBounds: [number, number, number, number]};

/** Presentation uses the sealed original page; the higher-resolution ROI supplies only OCR text boxes. */
export function readDrawingOcrRegionRaster(result: Record<string, unknown>, sourceSha256: string, frame: CadReviewCoordinateFrame,
  roi: [number, number, number, number], parseFrame: (value: unknown) => CadReviewCoordinateFrame): DrawingOcrRegionRaster {
  const raw = object(result.renderInput), matrix = raw.imageToPage, extent = raw.pageBounds, scale = raw.scale;
  if (raw.kind !== "original_pdf_region" || raw.schemaVersion !== 1 || raw.sourceSha256 !== sourceSha256 || raw.pageFingerprint !== frame.pageFingerprint
    || raw.parserVersion !== "1.27.2.3" || !equal(parseFrame(raw.coordinateFrame), frame) || !equal(raw.roi, roi)
    || !sha(raw.sha256) || !Number.isSafeInteger(raw.sizeBytes) || Number(raw.sizeBytes) < 33 || Number(raw.sizeBytes) > 6 * 1024 * 1024
    || !Number.isSafeInteger(raw.pixelWidth) || !Number.isSafeInteger(raw.pixelHeight) || Number(raw.pixelWidth) < 1 || Number(raw.pixelHeight) < 1
    || Number(raw.pixelWidth) > 960 || Number(raw.pixelHeight) > 960 || Number(raw.pixelWidth) * Number(raw.pixelHeight) > 921600
    || !finite(scale) || scale <= 0 || scale > 600 / 72 || !Array.isArray(matrix) || matrix.length !== 6 || !matrix.every(finite)
    || !Array.isArray(extent) || extent.length !== 4 || !extent.every(finite) || raw.artifactIndex !== 0) fail();
  const [a, b, c, d, e, f] = matrix as number[], [l, bottom, r, top] = extent as number[], width = Number(raw.pixelWidth), height = Number(raw.pixelHeight);
  const close = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y));
  if (!close(a!, 1 / scale) || b !== 0 || c !== 0 || !close(d!, -1 / scale) || !close(l!, e!) || !close(top!, f!)
    || !close(r!, e! + width / scale) || !close(bottom!, f! - height / scale)
    || Math.abs(e! * scale - Math.round(e! * scale)) > 1e-4 || Math.abs((frame.height - f!) * scale - Math.round((frame.height - f!) * scale)) > 1e-4
    || l! > roi[0] + 1e-5 || bottom! > roi[1] + 1e-5 || r! < roi[2] - 1e-5 || top! < roi[3] - 1e-5
    || roi[0] - l! > 1 / scale + 1e-5 || roi[1] - bottom! > 1 / scale + 1e-5 || r! - roi[2] > 1 / scale + 1e-5 || top! - roi[3] > 1 / scale + 1e-5) fail();
  const native = object(result.nativeOrigin), gate = object(result.nativeGate), qualification = object(gate.languageQualification);
  const validatedLanguages = qualification.validatedLanguages;
  if (typeof native.resultId !== "string" || !/^[a-f0-9-]{36}$/iu.test(native.resultId) || !sha(native.sha256) || !sha(native.manifestSha256)
    || typeof native.parserProfile !== "string" || !native.parserProfile || parseFrame(native.coordinateFrame).pageFingerprint !== parseFrame(gate.coordinateFrame).pageFingerprint
    || native.manifestSha256 !== gate.indexManifestSha256 || gate.sourceSha256 !== sourceSha256 || gate.status !== "eligible_candidate_ocr"
    || gate.mayExecuteCandidateOcr !== true || gate.nativeFallbackJustified !== true || gate.mayExecuteVlm !== false || gate.quantityEligible !== false
    || gate.requiresHumanReview !== true || gate.preservesNativeGeometry !== true || gate.preservesNativeText !== true || !sha(qualification.qualificationReceiptSha256)
    || qualification.modelSha256 !== object(object(result.engine).models).rec || !Array.isArray(gate.requestedLanguages) || !gate.requestedLanguages.length
    || !Array.isArray(validatedLanguages) || gate.requestedLanguages.some(language => !validatedLanguages.includes(language))
    || !Array.isArray(result.artifacts) || result.artifacts.length !== 1) fail();
  const artifact = object(result.artifacts[0]), payload = object(artifact.payload);
  if (artifact.kind !== "drawing_document_region" || artifact.sourceSha256 !== sourceSha256 || artifact.pageFingerprint !== frame.pageFingerprint
    || !equal(artifact.raster, raw) || payload.kind !== "tool_result_artifact" || payload.mediaType !== "image/png" || payload.sha256 !== raw.sha256 || payload.sizeBytes !== raw.sizeBytes) fail();
  return {pixelWidth: width, pixelHeight: height, scale, imageToPage: matrix as DrawingOcrRegionRaster["imageToPage"], pageBounds: extent as DrawingOcrRegionRaster["pageBounds"]};
}

export function drawingOcrRegionPoint(point: [number, number], raster: DrawingOcrRegionRaster): [number, number] {
  const [a, b, c, d, e, f] = raster.imageToPage;
  return [Number((a * point[0] + c * point[1] + e).toFixed(6)), Number((b * point[0] + d * point[1] + f).toFixed(6))];
}
