import type {DocumentContentBatchJobRecord, DocumentContentBatchJobsResponse, DocumentContentBatchRequest, DocumentContentBatchResponse,
  DocumentContentExtractRequest, DocumentContentExtractResponse, DocumentContentIndexResponse, DocumentContentSearchResponse} from "#shared/content";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformProjectAccessOptions} from "../projects/platform_project_contract.js";
import type {PlatformProjectContextFilters} from "../projects/access/project_context_filtering.js";
import type {PlatformTenantScope} from "../tenancy/platform_tenant_scope.js";
import type {publicProjectSnapshotFile} from "../projects/files/platform_file_snapshot.js";
export interface DocumentContentAccessScope extends PlatformProjectContextFilters, PlatformProjectAccessOptions, PlatformTenantScope {
  /** Private original credential capability is carried by this server-owned access object, never JSON. */
  objectAccess?: PlatformObjectSetAccessRequest;
  signal?: AbortSignal;
}
export type DocumentContentReadRequest = {action: "catalog"; limit?: number}
  | {action: "inspect"; fileId: string}
  | {action: "read"; fileId: string; sha256: string; byteOffset?: number; byteLength?: number; pageStart?: number; pageLimit?: number}
  | {action: "search"; query: string; limit?: number};
export interface DocumentContentText {
  file: ReturnType<typeof publicProjectSnapshotFile>;
  format: string; parser: string; text: string;
  selection: {byteOffset: number; byteLength: number; truncated: boolean; pageStart?: number; pageCount?: number; totalPages?: number};
}
export interface DocumentContentReadResponse {
  kind: "document_content_read"; action: DocumentContentReadRequest["action"]; catalogSha256: string;
  value: {files: ReturnType<typeof publicProjectSnapshotFile>[]; total: number; truncated: boolean}
    | {file: ReturnType<typeof publicProjectSnapshotFile>; supported: boolean; coverage: "bounded-window" | "requires-provider"; reason?: string}
    | DocumentContentText
    | {query: string; matches: DocumentContentText[]; scanned: number; totalFiles: number; truncated: boolean};
}
export interface PlatformDocumentContentService {
  read?(request: DocumentContentReadRequest, scope: DocumentContentAccessScope): Promise<DocumentContentReadResponse>;
  index(options: {candidateLimit: number; includeIndexedCandidates: boolean}, filters?: DocumentContentAccessScope): Promise<DocumentContentIndexResponse>;
  search(query: string, limit: number, filters?: DocumentContentAccessScope): Promise<DocumentContentSearchResponse>;
  extract(request: DocumentContentExtractRequest, filters?: DocumentContentAccessScope): Promise<DocumentContentExtractResponse>;
  batch(request: DocumentContentBatchRequest, filters?: DocumentContentAccessScope): Promise<DocumentContentBatchResponse>;
  listJobs(limit: number, filters?: DocumentContentAccessScope): Promise<DocumentContentBatchJobsResponse>;
  getJob(jobId: string, filters?: DocumentContentAccessScope): Promise<DocumentContentBatchJobRecord | null>;
}
