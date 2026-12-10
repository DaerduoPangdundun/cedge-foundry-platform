import type {IncomingMessage, ServerResponse} from "node:http";
import type {DrawingDocumentBlobStore} from "#drawing-document-engine";

export const PDF_SOURCE_LIMIT = 32 * 1024 * 1024;
export const PDF_SERVICE_VERSION = "cad-pdf.v1";
export type PdfNativeOperation = "inspect" | "page" | "region" | "index" | "compare_visual";
export interface PdfEngineSource {
  sourceSha256: string;
  sizeBytes: number;
  loadContent(signal?: AbortSignal): Promise<Buffer>;
}
export interface PdfEngineWork {operation: string; options: Record<string, unknown>}
export interface PdfEngineOutput {
  metadata: unknown;
  images?: Array<{name: string; bytes: Buffer}>;
}
export interface PdfEngineExecutionContext {
  sealedIndex?: {blobStore: DrawingDocumentBlobStore; revalidateSource(): Promise<void>};
}
export interface PdfOperationExtension {
  optionKeys: readonly string[];
  validateOptions(options: Record<string, unknown>): void;
}
/** Portable transport port. Its adapter depends on the shared engine, never API internals. */
export interface PdfEnginePort {
  execute(work: PdfEngineWork, sources: PdfEngineSource[], signal: AbortSignal,
    onIndexMessage: (message: unknown) => Promise<void>, context?: PdfEngineExecutionContext): Promise<PdfEngineOutput>;
  capabilities: Record<string, unknown>;
  additionalOperations?: Readonly<Record<string, PdfOperationExtension>>;
}
export class PdfServiceError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) {super(message); this.name = "PdfServiceError";}
}
export type PdfAuthenticatedHandler = (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;
export const isSha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/u.test(v);
export const isId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v);
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PdfServiceError("invalid_request", 400, "A JSON object is required.");
  return value as Record<string, unknown>;
}
export function publicError(error: unknown) {
  if (error instanceof PdfServiceError) return {code: error.code, message: error.message};
  const code = error && typeof error === "object" ? (error as {code?: unknown}).code : undefined;
  const known = new Set(["requires_capacity", "renderer_busy", "source_changed", "invalid_request", "invalid_source", "canceled", "timeout"]);
  return {code: typeof code === "string" && known.has(code) ? code : "pdf_processing_failed",
    message: "The PDF operation could not complete. Check the source, request and service capacity."};
}
