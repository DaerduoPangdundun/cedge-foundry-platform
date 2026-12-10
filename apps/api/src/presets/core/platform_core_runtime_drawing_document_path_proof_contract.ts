import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import type {DrawingDocumentCanonicalFrame, DrawingDocumentIndexRecord, DrawingDocumentIndexSummary,
  DrawingDocumentVectorRecord} from "#shared/applications";
import {pdfPointSchema} from "./platform_core_runtime_drawing_document_index_contract.js";

export const DRAWING_DOCUMENT_PATH_PROOF_SCHEMA = "drawing-document-path-proof.v1" as const;
export const DRAWING_DOCUMENT_PATH_PROOF_LIMITS = Object.freeze({requestBytes: 4096, sourceBytes: 32 * 1024 * 1024,
  outputBytes: 256 * 1024, contentBytes: 2 * 1024 * 1024, streams: 32, operators: 25_000, paints: 256, records: 1024});
export class DrawingDocumentPathProofError extends Error {
  constructor(readonly code: string, message: string) {super(message); this.name = "DrawingDocumentPathProofError";}
}
const fail = (message: string): never => {throw new DrawingDocumentPathProofError("path_proof_mismatch", message);};
const sha = z.string().regex(/^[a-f0-9]{64}$/u), ordinal = z.number().int().nonnegative().max(999_999);
const pathId = z.string().regex(/^pdf-path:[a-f0-9]{64}$/u);
const ref = z.object({id: z.string().regex(/^pdf-vector:[a-f0-9]{64}$/u), ordinal}).strict();
const frame = z.object({coordinateSystem: z.literal("page-points-y-up"), pageNumber: z.number().int().min(1).max(500),
  width: z.number().finite().positive().max(1_000_000), height: z.number().finite().positive().max(1_000_000),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), cropBox: z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()])}).strict();
const location = z.object({contentXref: z.number().int().positive(), byteOffset: z.number().int().nonnegative().max(2 * 1024 * 1024),
  operatorOrdinal: z.number().int().nonnegative().max(24_999), operator: z.string().min(1).max(2)}).strict();
const closeOperator = location.extend({points: z.tuple([pdfPointSchema, pdfPointSchema])}).strict();
const affine = z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]);
const bookend = z.discriminatedUnion("kind", [z.object({kind: z.literal("index_start")}).strict(), z.object({kind: z.literal("index_end")}).strict(),
  z.object({kind: z.literal("record"), record: ref, recordKind: z.literal("vector"), pathId, recordSha256: sha}).strict()]);
export const drawingDocumentPathProofRequestSchema = z.object({operation: z.literal("path-proof"), sourceSha256: sha,
  pageNumber: z.number().int().min(1).max(500), pathId, runtimeMemoryLimitMiB: z.number().int().min(128).max(512).optional()}).strict();
export type DrawingDocumentPathProofRequest = z.infer<typeof drawingDocumentPathProofRequestSchema>;
export function parseDrawingDocumentPathProofRequest(value: unknown): DrawingDocumentPathProofRequest {
  if (Buffer.byteLength(JSON.stringify(value)) > DRAWING_DOCUMENT_PATH_PROOF_LIMITS.requestBytes)
    throw new DrawingDocumentPathProofError("request_limit", "The source path proof request exceeds its fixed byte policy.");
  return drawingDocumentPathProofRequestSchema.parse(value);
}
export const drawingDocumentPathProofSchema = z.object({ok: z.literal(true), kind: z.literal("drawing_document_path_proof"),
  schemaVersion: z.literal(DRAWING_DOCUMENT_PATH_PROOF_SCHEMA), sourceSha256: sha, pageNumber: z.number().int().min(1).max(500),
  parserProfile: z.string().regex(/^pymupdf:1\.27\.2\.3:[a-f0-9]{64}$/u), parserVersion: z.literal("1.27.2.3"), coordinateFrame: frame,
  qualification: z.object({scope: z.literal("simple-graphics-page-with-source-content-operator-proof"), complete: z.literal(true),
    contentStreams: z.array(z.object({xref: z.number().int().positive(), decodedBytes: z.number().int().nonnegative().max(2 * 1024 * 1024), sha256: sha}).strict()).min(1).max(32),
    operatorCount: z.number().int().min(1).max(25_000), paintOccurrenceCount: z.number().int().min(1).max(256), unsupported: z.array(z.never()).max(0)}).strict(),
  path: z.object({pathId, nativeSequence: ordinal, sourceSubpathCount: z.literal(1), records: z.array(ref.extend({segmentIndex: ordinal}).strict()).min(1).max(1024),
    nativeRecordsSha256: sha, styleSha256: sha, indexRecordCount: z.number().int().min(1).max(1_000_000), before: bookend, after: bookend,
    moveOperator: location, closeOperator: closeOperator.nullable(), paintOperator: location,
    transform: z.object({sourceToMuPdfMatrix: affine, muPdfToCanonicalMatrix: affine,
      rounding: z.literal("float32-source-transform-then-six-decimal-native-frame.v1")}).strict(),
    closure: z.object({origin: z.literal("source_close_operator"), derivedEdgeRequired: z.boolean(),
      points: z.tuple([pdfPointSchema, pdfPointSchema]), nativeExplicitlyClosed: z.boolean()}).strict()}).strict(),
  quantityEligible: z.literal(false), requiresHumanReview: z.literal(true), limitations: z.array(z.string().max(512)).min(1).max(8),
  resourceUsage: z.object({peakRssKiB: z.number().finite().nonnegative().nullable(), cpuSeconds: z.number().finite().nonnegative(), protection: z.string().max(128)}).strict()}).strict();
export type DrawingDocumentPathProof = z.infer<typeof drawingDocumentPathProofSchema>;

/** Exact cross-runtime typed-value encoding. It hashes native rows, not caller geometry or JSON number spellings. */
export function drawingDocumentPathValueSha256(value: unknown): string {
  const hash = createHash("sha256");
  const count = (n: number) => {const bytes = Buffer.allocUnsafe(4); bytes.writeUInt32BE(n); hash.update(bytes);};
  const add = (input: unknown, depth = 0): void => {
    if (depth > 16) fail("The path evidence exceeds its fixed typed-value depth.");
    if (input === null) {hash.update("n"); return;}
    if (typeof input === "boolean") {hash.update(input ? "t" : "f"); return;}
    if (typeof input === "number") {if (!Number.isFinite(input)) fail("The path evidence contains a non-finite number.");
      const bytes = Buffer.allocUnsafe(8); bytes.writeDoubleBE(input === 0 ? 0 : input); hash.update("d"); hash.update(bytes); return;}
    if (typeof input === "string") {const bytes = Buffer.from(input); if (bytes.length > 8192) fail("The path evidence string exceeds its fixed bound.");
      hash.update("s"); count(bytes.length); hash.update(bytes); return;}
    if (Array.isArray(input)) {if (input.length > 16_384) fail("The path evidence list exceeds its fixed bound.");
      hash.update("a"); count(input.length); for (const item of input) add(item, depth + 1); return;}
    if (typeof input === "object" && input && Object.getPrototypeOf(input) === Object.prototype) {
      const keys = Object.keys(input).sort();
      if (keys.length > 64 || keys.some(key => !/^[\x00-\x7f]*$/u.test(key))) fail("The native evidence keys are outside the fixed typed-value profile.");
      hash.update("o"); count(keys.length); for (const key of keys) {add(key, depth + 1); add((input as Record<string, unknown>)[key], depth + 1);} return;
    }
    fail("The path evidence contains unsupported typed values.");
  };
  add(value); return hash.digest("hex");
}

export type DrawingDocumentSealedPathProofExpectation = {
  sourceSha256: string; pageNumber: number; parserProfile: string; coordinateFrame: DrawingDocumentCanonicalFrame;
  /** Obtained by the caller's guarded immutable index reads, never directly from a UI request. */
  records: DrawingDocumentVectorRecord[];
  neighbors: ReadonlyMap<number, DrawingDocumentIndexRecord>;
  summary: Pick<DrawingDocumentIndexSummary, "recordCount" | "complete" | "geometryComplete" | "clippingComplete" | "unsupportedItemCount">;
};

/** Pure contract only. Future execution must authorize/revalidate the raw source and run the pinned worker independently. */
export function validateDrawingDocumentSourcePathProof(value: unknown, expected: DrawingDocumentSealedPathProofExpectation): DrawingDocumentPathProof {
  if (Buffer.byteLength(JSON.stringify(value)) > DRAWING_DOCUMENT_PATH_PROOF_LIMITS.outputBytes) fail("The source path proof exceeds its fixed output bound.");
  let proof: DrawingDocumentPathProof;
  try {proof = drawingDocumentPathProofSchema.parse(value);} catch {return fail("The source path proof violates its fixed worker contract.");}
  const {path, qualification} = proof, rows = expected.records, first = rows[0], last = rows[rows.length - 1];
  if (!first || !last || !expected.summary.complete || !expected.summary.geometryComplete || !expected.summary.clippingComplete || expected.summary.unsupportedItemCount
    || rows.length !== path.records.length || proof.sourceSha256 !== expected.sourceSha256 || proof.pageNumber !== expected.pageNumber
    || proof.parserProfile !== expected.parserProfile || !isDeepStrictEqual(proof.coordinateFrame, expected.coordinateFrame)
    || path.indexRecordCount !== expected.summary.recordCount || path.pathId !== first.pathId
    || path.nativeRecordsSha256 !== drawingDocumentPathValueSha256(rows) || path.styleSha256 !== drawingDocumentPathValueSha256(first.style))
    fail("The source path operator certificate differs from the current authorized sealed native index.");
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, ref = path.records[i]!;
    if (row.kind !== "vector" || row.pathId !== first.pathId || row.segmentIndex !== i || row.ordinal !== first.ordinal + i
      || row.nativeSequence !== path.nativeSequence || !isDeepStrictEqual(row.style, first.style) || row.layer !== first.layer
      || row.contextIds.length || row.clipLevel !== 0 || row.scissor && row.points.some(p => p[0] < row.scissor![0] || p[0] > row.scissor![2] || p[1] < row.scissor![1] || p[1] > row.scissor![3])
      || ref.id !== row.id || ref.ordinal !== row.ordinal || ref.segmentIndex !== i)
      fail("Only a complete, ordered, uniform and unclipped native source path can use a source close operator.");
  }
  const checkBookend = (end: DrawingDocumentPathProof["path"]["before"], ordinal: number, boundary: "index_start" | "index_end") => {
    if (ordinal < 0 || ordinal >= expected.summary.recordCount) {
      if (end.kind !== boundary) fail("The source path bookend disagrees with the sealed index boundary."); return;
    }
    const row = expected.neighbors.get(ordinal);
    if (end.kind !== "record" || !row || row.kind !== "vector" || row.ordinal !== ordinal || row.pathId === path.pathId
      || end.record.ordinal !== ordinal || end.record.id !== row.id || end.pathId !== row.pathId || end.recordSha256 !== drawingDocumentPathValueSha256(row))
      fail("The native path completeness needs its independently sealed neighboring record.");
  };
  checkBookend(path.before, first.ordinal - 1, "index_start"); checkBookend(path.after, last.ordinal + 1, "index_end");
  const streams = new Map(qualification.contentStreams.map(stream => [stream.xref, stream]));
  if (streams.size !== qualification.contentStreams.length || qualification.contentStreams.reduce((sum, stream) => sum + stream.decodedBytes, 0) > DRAWING_DOCUMENT_PATH_PROOF_LIMITS.contentBytes)
    fail("The source operator stream scope exceeds or duplicates its sealed content profile.");
  for (const operator of [path.moveOperator, path.paintOperator, ...(path.closeOperator ? [path.closeOperator] : [])]) {
    const stream = streams.get(operator.contentXref);
    if (!stream || operator.byteOffset >= stream.decodedBytes || operator.operatorOrdinal >= qualification.operatorCount)
      fail("A source operator location is outside its qualified content stream.");
  }
  if (!["m", "re"].includes(path.moveOperator.operator) || !["S", "s", "f", "F", "f*", "B", "B*", "b", "b*"].includes(path.paintOperator.operator)
    || path.moveOperator.operatorOrdinal > path.paintOperator.operatorOrdinal || path.closeOperator &&
      (path.closeOperator.operatorOrdinal < path.moveOperator.operatorOrdinal || path.closeOperator.operatorOrdinal > path.paintOperator.operatorOrdinal))
    fail("The source move/close/paint operator ordering is invalid.");
  if (path.closure.derivedEdgeRequired) {
    if (!first.style.closePath || path.closure.nativeExplicitlyClosed || !path.closeOperator || !["h", "s", "b", "b*"].includes(path.closeOperator.operator)
      || rows.some(row => row.shape !== "line" && row.shape !== "bezier")
      || !isDeepStrictEqual(path.closure.points, [last.points[last.points.length - 1], first.points[0]])
      || !isDeepStrictEqual(path.closeOperator.points, path.closure.points) || isDeepStrictEqual(path.closure.points[0], path.closure.points[1]))
      fail("The claimed derived edge is not the proven source closing operator over these native endpoints.");
  } else if (!path.closure.nativeExplicitlyClosed || !isDeepStrictEqual(path.closure.points[0], path.closure.points[1]))
    fail("A path without a derived close edge must already be closed by native geometry.");
  return proof;
}
