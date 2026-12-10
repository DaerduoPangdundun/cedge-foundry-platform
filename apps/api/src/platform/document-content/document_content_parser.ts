import type {ProjectFileSnapshot} from "../projects/files/platform_file_snapshot.js";
import {readVerifiedProjectFileContent, readVerifiedProjectFileWindow, decodeProjectFileUtf8Window} from "../projects/files/platform_file_verified_read.js";
import {runDocumentParserWorker} from "./document_content_worker.js";
import {documentContentDenied} from "./document_content_source.js";
import type {DocumentContentReadRequest, DocumentContentText} from "./document_content_contract.js";
export const DOCUMENT_CONTENT_TEXT_BYTES = 48 * 1024;
const structured = /\.(pdf|docx|pptx|odt|rtf|xlsx)$/iu;
export const documentContentSupported = (name: string) => structured.test(name) || /\.(txt|md|csv|tsv|json|xml|html?|log|yaml|yml)$/iu.test(name);
export async function readDocumentContentText(snapshot: ProjectFileSnapshot, request: Extract<DocumentContentReadRequest, {action: "read"}>, signal?: AbortSignal): Promise<DocumentContentText> {
  const file = snapshot.catalog.find(file => file.fileId === request.fileId);
  if (!file || file.sha256 !== request.sha256) return documentContentDenied("Document is outside its exact file snapshot.", 404);
  if (file.sizeBytes > 16 * 1024 * 1024) return documentContentDenied("Document exceeds the bounded 16 MiB content inspection budget; use native Files windows for larger files.", 413);
  if (!documentContentSupported(file.fileName)) return documentContentDenied("This file requires its owning structured content or OCR adapter.", 422);
  const offset = request.byteOffset ?? 0, length = request.byteLength ?? DOCUMENT_CONTENT_TEXT_BYTES;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > DOCUMENT_CONTENT_TEXT_BYTES)
    return documentContentDenied("Invalid document byte window.", 400);
  if (!structured.test(file.fileName)) {
    if (request.pageStart !== undefined || request.pageLimit !== undefined) return documentContentDenied("Page windows require a PDF document.", 400);
    const read = await readVerifiedProjectFileWindow(snapshot, {fileId: file.fileId, sha256: file.sha256, offset, length}, signal);
    const decoded = decodeProjectFileUtf8Window(read.bytes, offset + read.bytes.length === file.sizeBytes);
    return {file, format: "text", parser: "utf8", text: decoded.content,
      selection: {byteOffset: offset, byteLength: decoded.bytes.length, truncated: offset > 0 || offset + decoded.bytes.length < file.sizeBytes}};
  }
  if (offset !== 0) return documentContentDenied("Structured extraction supports a bounded leading text window; PDFs additionally support exact pages.", 400);
  const read = await readVerifiedProjectFileContent(snapshot, file.fileId, 16 * 1024 * 1024, signal);
  signal?.throwIfAborted();
  if (/\.pdf$/iu.test(file.fileName)) {
    const start = request.pageStart ?? 1, limit = request.pageLimit ?? 5;
    if (!Number.isSafeInteger(start) || start < 1 || start > 200 || !Number.isSafeInteger(limit) || limit < 1 || limit > 25)
      return documentContentDenied("PDF page window is limited to 25 pages within the first 200 pages.", 400);
  } else if (request.pageStart !== undefined || request.pageLimit !== undefined) return documentContentDenied("Page windows require a PDF document.", 400);
  const parsed = await runDocumentParserWorker(read.bytes, file, {byteLength: length, pageStart: request.pageStart, pageLimit: request.pageLimit}, signal);
  signal?.throwIfAborted();
  return {file, ...parsed};
}
