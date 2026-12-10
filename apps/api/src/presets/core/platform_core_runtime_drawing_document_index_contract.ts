import {z} from "zod";
import type {DrawingDocumentIndexHeader, DrawingDocumentIndexRecord, DrawingDocumentIndexSummary} from "#shared/applications";

export const PDF_INDEX_SCHEMA = "drawing-document-index.v1" as const;
export const PDF_INDEX_LIMITS = Object.freeze({lineBytes: 32 * 1024, chunkBytes: 256 * 1024,
  outputBytes: 512 * 1024 * 1024, records: 1_000_000, chunks: 4096,
  manifestBytes: 2 * 1024 * 1024, queryBytes: 128 * 1024, queryRecords: 512});
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
export const pdfPointSchema = z.tuple([coordinate, coordinate]);
export const pdfBoundsSchema = z.tuple([coordinate, coordinate, coordinate, coordinate])
  .refine(b => b[0] <= b[2] && b[1] <= b[3], "PDF bounds are reversed.");
const id = z.string().min(1).max(256);
const count = z.number().int().min(0).max(10_000_000);
export const pdfCanonicalFrameSchema = z.object({coordinateSystem: z.literal("page-points-y-up"),
  pageNumber: z.number().int().min(1).max(500), width: coordinate.positive(), height: coordinate.positive(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), cropBox: pdfBoundsSchema});
export const pdfHeaderSchema = z.object({type: z.literal("header"), schemaVersion: z.literal(PDF_INDEX_SCHEMA),
  parserProfile: z.string().min(1).max(256), parserVersion: z.string().min(1).max(64),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u), pageNumber: z.number().int().min(1).max(500),
  pageCount: z.number().int().min(1).max(500), coordinateFrame: pdfCanonicalFrameSchema,
  metadata: z.record(z.string(), z.unknown())}).strict();
const base = {id, ordinal: count, bounds: pdfBoundsSchema, layer: z.string().max(512),
  nativeSequence: z.number().int().min(-1).max(10_000_000), clipLevel: z.number().int().min(-1).max(1000),
  contextIds: z.array(id).max(1000), scissor: pdfBoundsSchema.optional(), quantityEligible: z.literal(false)};
const color = z.array(z.number().finite().min(0).max(1)).max(4).nullable();
const opacity = z.number().finite().min(0).max(1);
const style = z.object({type: z.string().max(32), stroke: color, fill: color,
  width: z.number().finite().min(0).max(100_000), strokeOpacity: opacity, fillOpacity: opacity,
  dash: z.string().max(2048), lineCap: z.array(z.number().int().min(0).max(2)).max(3),
  lineJoin: z.number().int().min(0).max(2), closePath: z.boolean(), evenOdd: z.boolean()}).strict();
const vector = z.object({...base, kind: z.enum(["vector", "clip"]), pathId: id, segmentIndex: count,
  shape: z.enum(["line", "bezier", "rectangle", "quadrilateral"]), points: z.array(pdfPointSchema).min(2).max(4),
  rectangleOrientation: z.union([z.literal(-1), z.literal(1)]).optional(), style}).strict();
const text = z.object({...base, kind: z.literal("text"), text: z.string().max(16_384), font: z.string().max(512),
  fontSize: z.number().finite().min(0).max(100_000), flags: count, color: z.number().int().min(0).max(0xffffff),
  origin: pdfPointSchema, direction: pdfPointSchema, writingMode: z.number().int().min(0).max(1),
  blockNumber: count, lineNumber: count, spanNumber: count, partNumber: count,
  glyphs: z.array(z.object({unicode: z.string().max(16), origin: pdfPointSchema, bounds: pdfBoundsSchema,
    synthetic: z.boolean().optional()}).strict()).max(256).optional()}).strict();
const image = z.object({...base, kind: z.literal("image"), xref: count, pixelWidth: count, pixelHeight: count,
  transform: z.array(coordinate).length(6)}).strict();
const context = z.object({...base, kind: z.literal("context"), contextType: z.enum(["clip", "group"]),
  isolated: z.boolean().optional(), knockout: z.boolean().optional(), opacity: opacity.optional(),
  blendMode: z.string().max(256).optional()}).strict();
const record = z.union([vector, text, image, context]);
const summary = z.object({type: z.literal("summary"), recordCount: count, pathCount: count, segmentCount: count,
  textCount: count, textCharacters: count, imageCount: count, clipCount: count, contextCount: count,
  unsupportedItemCount: count, complete: z.boolean(), coverageScope: z.string().min(1).max(512),
  fallbackReasons: z.array(z.string().max(512)).max(32), geometryComplete: z.boolean(), textComplete: z.boolean(),
  clippingComplete: z.boolean(), resourceUsage: z.object({peakRssKiB: z.number().finite().nonnegative().nullable().optional(),
    cpuSeconds: z.number().finite().nonnegative().optional(), protection: z.string().max(128).optional()}).optional()}).strict();

export function parsePdfIndexHeader(value: unknown): DrawingDocumentIndexHeader {
  const parsed = pdfHeaderSchema.parse(value);
  if (parsed.coordinateFrame.pageNumber !== parsed.pageNumber || parsed.pageNumber > parsed.pageCount)
    throw new Error("The PDF index header refers to a different page.");
  return parsed;
}
export function parsePdfIndexRecord(value: unknown): DrawingDocumentIndexRecord {
  const parsed = record.parse(value);
  if ((parsed.kind === "vector" || parsed.kind === "clip")
    && parsed.points.length !== (parsed.shape === "line" ? 2 : 4)) throw new Error("The native PDF segment has invalid control points.");
  return parsed;
}
export function parsePdfIndexSummary(value: unknown): DrawingDocumentIndexSummary {
  const parsed = summary.parse(value);
  if (parsed.complete && (!parsed.geometryComplete || !parsed.textComplete || parsed.unsupportedItemCount !== 0))
    throw new Error("The PDF index cannot claim completeness for missing native evidence.");
  return parsed;
}
