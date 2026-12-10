import {z} from "zod";
import {pdfBoundsSchema, pdfCanonicalFrameSchema} from "./index_contract.js";

const pageNumber = z.number().int().min(1).max(500);
const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
const frame = pdfCanonicalFrameSchema.strict();
const density = z.number().finite().positive().max(4);
export const inspectOptionsSchema = z.object({rotation: rotation.optional(), pageStart: pageNumber.optional(), pageLimit: z.number().int().min(1).max(50).optional()}).strict();
export const pageOptionsSchema = z.object({pageNumber, rotation: rotation.optional()}).strict();
export const regionOptionsSchema = z.object({pageNumber, rotation: rotation.optional(), expectedFrame: frame,
  roi: pdfBoundsSchema, maxEdge: z.literal(960), maxDpi: z.literal(600), pixelsPerPagePoint: density.optional()}).strict()
  .refine(v => v.expectedFrame.pageNumber === v.pageNumber && v.roi[0] >= 0 && v.roi[1] >= 0
    && v.roi[2] <= v.expectedFrame.width && v.roi[3] <= v.expectedFrame.height
    && v.roi[0] < v.roi[2] && v.roi[1] < v.roi[3], "The region must be a nonempty bound inside its expected page frame.");
export const visualPolicySchema = z.object({pairingConfirmed: z.literal(true),
  matrix: z.tuple([z.number().finite().min(-1000).max(1000),z.number().finite().min(-1000).max(1000),
    z.number().finite().min(-1000).max(1000),z.number().finite().min(-1000).max(1000),
    z.number().finite().min(-1_000_000).max(1_000_000),z.number().finite().min(-1_000_000).max(1_000_000)]),
  bounds: pdfBoundsSchema.optional(), excludedBounds: z.array(pdfBoundsSchema).max(8).optional(),
  pixelTolerance: z.number().int().min(0).max(64).optional(), registrationTolerancePixels: z.number().int().min(0).max(2).optional(),
  minRegionPixels: z.number().int().min(1).max(1024).optional(), pixelsPerPagePoint: density.optional()}).strict()
  .refine(v => Math.abs(v.matrix[0] * v.matrix[3] - v.matrix[1] * v.matrix[2]) >= 1e-8, "The comparison alignment is singular.");
export function readSourcePage(value: unknown) {return z.object({pageNumber, expectedFrame: frame}).strict().refine(v => v.expectedFrame.pageNumber === v.pageNumber).parse(value);}
