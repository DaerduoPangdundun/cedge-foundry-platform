import type {DocumentContentIndexResponse, DocumentContentSearchResponse, DocumentContentRecord} from "#shared/content";
import type {PlatformDocumentContentService, DocumentContentAccessScope, DocumentContentReadResponse, DocumentContentText} from "./document_content_contract.js";
import {documentContentSupported} from "./document_content_parser.js";
type Read = NonNullable<PlatformDocumentContentService["read"]>;
function root(scope: DocumentContentAccessScope) {return `project-resource-file:/${encodeURIComponent(scope.projectId!)}/${encodeURIComponent(scope.resourceId!)}`;}
/** Legacy DTO projection contains no filesystem paths, remote credentials or fictitious durable index records. */
export async function legacyDocumentContentIndex(read: Read, options: {candidateLimit: number; includeIndexedCandidates: boolean}, scope: DocumentContentAccessScope): Promise<DocumentContentIndexResponse> {
  const response = await read({action: "catalog", limit: options.candidateLimit}, scope);
  const value = response.value as Extract<DocumentContentReadResponse["value"], {files: unknown}>;
  const byExtension: Record<string, number> = {};
  for (const file of value.files) {const extension = file.fileName.split(".").pop()?.toLowerCase() ?? ""; byExtension[extension] = (byExtension[extension] ?? 0) + 1;}
  return {ok: true, kind: "document_content_index", root: root(scope), records: [], candidates: value.files.map(file => ({
    documentNumber: file.fileId, documentName: file.fileName, primaryContentFile: file.fileName, primaryContentMimeType: file.mimeType,
    primaryContentSize: file.sizeBytes, supported: false, indexed: false,
    reason: documentContentSupported(file.fileName) ? "Format candidate only: native inspection must validate its actual bounded content; no persistent index exists." : "Requires its owning content or OCR adapter."})),
    summary: {totalDocuments: value.total, documentsWithPrimaryContent: value.total,
      supportedCandidates: 0, indexedRecords: 0, failedRecords: 0, skippedRecords: 0,
      searchableRecords: 0, totalTextChars: 0, byExtension, generatedAt: new Date().toISOString()},
    nextActions: value.truncated ? ["The candidate catalog is bounded; use the native file catalog to select other exact file IDs."] : []};
}
export async function legacyDocumentContentSearch(read: Read, query: string, limit: number, scope: DocumentContentAccessScope): Promise<DocumentContentSearchResponse> {
  const response = await read({action: "search", query, limit}, scope);
  const value = response.value as Extract<DocumentContentReadResponse["value"], {matches: unknown}>;
  const record = (content: DocumentContentText): DocumentContentRecord => ({documentId: content.file.fileId, documentNumber: content.file.fileId,
    documentName: content.file.fileName, primaryContentFile: content.file.fileName, primaryContentMimeType: content.file.mimeType,
    primaryContentSize: content.file.sizeBytes, indexedAt: new Date().toISOString(), status: "indexed",
    method: content.format === "text" ? "text" : content.format === "pdf" ? "pdf_light" : "metadata_only",
    bytes: content.file.sizeBytes, sha256: content.file.sha256, text: content.text, textChars: content.text.length, textPreview: content.text,
    warnings: ["Computed from current native file content; this result is not a persistent index.", ...(content.selection.truncated ? ["Only the explicit bounded content selection was searched."] : [])]});
  return {ok: true, kind: "document_content_search", query: value.query, limit, indexedRecords: 0, searchableRecords: value.scanned,
    results: value.matches.map(content => ({score: 1, documentNumber: content.file.fileId, documentName: content.file.fileName,
      primaryContentFile: content.file.fileName, status: "indexed", method: content.format === "text" ? "text" : content.format === "pdf" ? "pdf_light" : "metadata_only",
      textPreview: content.text, matchedTerms: [value.query], record: record(content)}))};
}
