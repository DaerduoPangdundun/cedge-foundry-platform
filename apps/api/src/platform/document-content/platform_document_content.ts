import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {PlatformDocumentContentService, DocumentContentReadRequest, DocumentContentReadResponse, DocumentContentAccessScope, DocumentContentText} from "./document_content_contract.js";
import {DocumentContentError, documentContentSource, assertDocumentContentSource, documentContentDenied} from "./document_content_source.js";
import {documentContentSupported, readDocumentContentText} from "./document_content_parser.js";
import {legacyDocumentContentIndex, legacyDocumentContentSearch} from "./document_content_legacy.js";
export interface PlatformDocumentContentDependencies {projects: PlatformProjectService}
export function createPlatformDocumentContentService({projects}: PlatformDocumentContentDependencies): PlatformDocumentContentService {
  async function read(request: DocumentContentReadRequest, scope: DocumentContentAccessScope): Promise<DocumentContentReadResponse> {
    const source = await documentContentSource(projects, scope), snapshot = source.snapshot;
    let value: DocumentContentReadResponse["value"];
    if (request.action === "catalog") {
      const limit = request.limit ?? 25; assertLimit(limit, 100);
      value = {files: snapshot.catalog.slice(0, limit), total: snapshot.catalog.length, truncated: snapshot.catalog.length > limit};
    } else if (request.action === "inspect") {
      const file = snapshot.catalog.find(file => file.fileId === request.fileId); if (!file) return documentContentDenied("Document is unavailable.", 404);
      if (!documentContentSupported(file.fileName)) value = {file, supported: false, coverage: "requires-provider", reason: "Format requires its owning content provider."};
      else {
        try {await readDocumentContentText(snapshot, {action: "read", fileId: file.fileId, sha256: file.sha256, pageLimit: /\.pdf$/iu.test(file.fileName) ? 1 : undefined}, scope.signal);
          value = {file, supported: true, coverage: "bounded-window"};}
        catch (error) {if (!(error instanceof DocumentContentError) || ![413, 422].includes(error.status)) throw error;
          value = {file, supported: false, coverage: "requires-provider", reason: "Actual bounded parsing rejected this format, representation or budget; use a dedicated provider."};}
      }
    } else if (request.action === "read") {
      value = await readDocumentContentText(snapshot, request, scope.signal);
    } else {
      const limit = request.limit ?? 5; assertLimit(limit, 10);
      const query = request.query.trim(); if (!query || Buffer.byteLength(query) > 512) return documentContentDenied("Document query must contain 1–512 UTF-8 bytes.", 400);
      const matches: DocumentContentText[] = []; let scanned = 0, incompleteSelection = false;
      const candidates = snapshot.catalog.filter(file => documentContentSupported(file.fileName));
      for (const file of candidates.slice(0, 5)) {
        scope.signal?.throwIfAborted();
        const text = await readDocumentContentText(snapshot, {action: "read", fileId: file.fileId, sha256: file.sha256}, scope.signal);
        scanned++; incompleteSelection ||= text.selection.truncated; if (text.text.toLocaleLowerCase().includes(query.toLocaleLowerCase())) matches.push(text);
        await assertDocumentContentSource(projects, scope, source);
        if (matches.length === limit) break;
      }
      value = {query, matches, scanned, totalFiles: candidates.length,
        truncated: scanned < candidates.length || incompleteSelection};
    }
    await assertDocumentContentSource(projects, scope, source);
    return {kind: "document_content_read", action: request.action, catalogSha256: snapshot.catalogSha256, value};
  }
  const scope = (input?: DocumentContentAccessScope) => input ?? documentContentDenied("Document reads require an explicit original project/file credential.");
  const unsupported = async (): Promise<never> => documentContentDenied("Persistent document extraction jobs are not implemented by this native read service.", 501);
  return {read, index: (options, input) => legacyDocumentContentIndex(read, options, scope(input)),
    search: (query, limit, input) => legacyDocumentContentSearch(read, query, limit, scope(input)),
    extract: unsupported, batch: unsupported, listJobs: unsupported, getJob: unsupported};
}
function assertLimit(value: number, max: number) {if (!Number.isSafeInteger(value) || value < 1 || value > max) documentContentDenied(`Document selection limit must be between 1 and ${max}.`, 400);}
