import {z} from "zod";
import type {DrawingDocumentMeasurementRequest, DrawingDocumentNativeFallbackRequest} from "#shared/applications";
import {pdfBoundsSchema, pdfPointSchema} from "./platform_core_runtime_drawing_document_index_contract.js";

export const PDF_MEASUREMENT_SCHEMA = "drawing-document-measurement.v1" as const;
export const PDF_MEASUREMENT_LIMITS = Object.freeze({requestBytes: 96 * 1024, resultBytes: 96 * 1024,
  selectedRecords: 1024, selectedBytes: 2 * 1024 * 1024, readChunks: 64, decodedReadBytes: 16 * 1024 * 1024,
  timeoutMs: 10_000, geometryOperations: 500_000, subdivisions: 32_768, curveDepth: 24,
  crossCheckRelativeDifference: 0.005, minCrossCheckAngleDegrees: 15});
export class DrawingDocumentMeasurementError extends Error {
  constructor(readonly code: string, message: string) {super(message); this.name = "DrawingDocumentMeasurementError";}
}
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const unit = z.enum(["mm", "cm", "m", "in", "ft"]);
export const measurementRecordRefSchema = z.object({id: z.string().regex(/^pdf-(?:vector|clip|text|image|context):[a-f0-9]{64}$/u),
  ordinal: z.number().int().min(0).max(999_999)}).strict();
const anchor = z.object({record: measurementRecordRefSchema, pointIndex: z.number().int().min(0).max(3)}).strict();
const distance = z.object({anchors: z.tuple([anchor, anchor]), knownDistance: z.number().finite().positive().max(1e9),
  unit, distanceTextRef: measurementRecordRefSchema.optional()}).strict();
const roi = z.array(pdfPointSchema).min(3).max(64);
const context = z.object({id: z.string().min(1).max(120), roi, primary: distance, secondary: distance,
  uniformScaleAssumptionAcknowledged: z.literal(true)}).strict();
export const measurementBindingSchema = z.object({indexResultId: z.string().uuid(), indexResultSha256: sha,
  fileId: z.string().min(1).max(200), expectedSourceSha256: sha, pageNumber: z.number().int().min(1).max(500),
  expectedPageFingerprint: sha, coordinateSpace: z.literal("canonical")}).strict();
const segment = z.object({record: measurementRecordRefSchema, reversed: z.boolean().optional()}).strict();
const calibrated = {scaleContextId: z.string().min(1).max(120), scaleContexts: z.array(context).min(1).max(8)};
const common = {...measurementBindingSchema.shape, schemaVersion: z.literal(PDF_MEASUREMENT_SCHEMA)};
export const drawingDocumentMeasurementRequestSchema = z.discriminatedUnion("kind", [
  z.object({...common, ...calibrated, kind: z.literal("length"), segments: z.array(segment).min(1).max(1024),
    absoluteTolerancePagePoints: z.number().finite().min(1e-6).max(1).optional()}).strict(),
  z.object({...common, ...calibrated, kind: z.literal("area"), boundaryMode: z.literal("manual_source_boundary"),
    fillRule: z.enum(["evenodd", "nonzero"]), rings: z.array(z.object({id: z.string().min(1).max(120),
      role: z.enum(["outer", "hole"]), segments: z.array(segment).min(1).max(1024)}).strict()).min(1).max(32)}).strict(),
  z.object({...common, kind: z.literal("count"), contextRoi: roi, instances: z.array(z.object({
    instanceId: z.string().min(1).max(120), label: z.string().min(1).max(256),
    evidence: z.array(measurementRecordRefSchema).min(1).max(64)}).strict()).min(1).max(100),
    duplicateOccurrencesReviewed: z.literal(true)}).strict()
]);
export const drawingDocumentNativeFallbackRequestSchema = measurementBindingSchema.extend({roi: pdfBoundsSchema,
  issue: z.enum(["raster_text", "outlined_text", "unmapped_native_text"]),
  requestedLanguages: z.array(z.string().regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u)).min(1).max(4),
  manualVisibleTextAttestation: z.literal(true).optional(), evidence: z.array(measurementRecordRefSchema).max(64).optional()}).strict();

export function parseDrawingDocumentMeasurementRequest(value: unknown): DrawingDocumentMeasurementRequest {
  if (Buffer.byteLength(JSON.stringify(value)) > PDF_MEASUREMENT_LIMITS.requestBytes)
    throw new DrawingDocumentMeasurementError("request_limit", "The source-bound measurement request exceeds its fixed limit.");
  return drawingDocumentMeasurementRequestSchema.parse(value);
}
export function parseDrawingDocumentNativeFallbackRequest(value: unknown): DrawingDocumentNativeFallbackRequest {
  if (Buffer.byteLength(JSON.stringify(value)) > 16 * 1024)
    throw new DrawingDocumentMeasurementError("request_limit", "The native fallback request exceeds its fixed limit.");
  return drawingDocumentNativeFallbackRequestSchema.parse(value);
}
