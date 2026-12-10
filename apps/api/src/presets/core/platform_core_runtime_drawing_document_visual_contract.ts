import {z} from "zod";
import {drawingDocumentRevisionIndexReferenceSchema, drawingDocumentRevisionAlignmentSchema} from "./platform_core_runtime_drawing_document_revision_contract.js";
import {pdfBoundsSchema} from "./platform_core_runtime_drawing_document_index_contract.js";

export const drawingDocumentVisualComparisonSchema = z.object({mode: z.literal("visual"), secondary: drawingDocumentRevisionIndexReferenceSchema,
  sheetPairing: z.object({mode: z.literal("manual"), confirmed: z.boolean(), note: z.string().trim().min(1).max(1000)}).strict(),
  alignment: drawingDocumentRevisionAlignmentSchema, bounds: pdfBoundsSchema.optional(), excludedBounds: z.array(pdfBoundsSchema).max(8).default([]),
  pixelTolerance: z.number().int().min(0).max(64).default(16), registrationTolerancePixels: z.number().int().min(0).max(2).default(1),
  minRegionPixels: z.number().int().min(1).max(1024).default(4),
  pixelsPerPagePoint: z.number().finite().positive().max(4).optional().describe("Optional fixed target pixels per canonical PDF page point. Omit for unchanged automatic sampling. A request exceeding this comparison's safe raster ceiling is rejected, never clamped; the renderer reports its deterministic downward float32 quantization.")}).strict();
