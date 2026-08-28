export type DocumentContentExtractionStatus = "indexed" | "skipped" | "failed";
export type DocumentContentExtractionMethod =
  | "text"
  | "pdf_light"
  | "xlsx_light"
  | "metadata_only"
  | "unsupported";

export interface DocumentContentRecord {
  documentId: string;
  documentNumber: string;
  documentName: string;
  title?: string;
  context?: string;
  version?: string;
  revision?: string;
  state?: string;
  primaryContentFile: string;
  primaryContentMimeType?: string;
  primaryContentSize?: number;
  contentUrl?: string;
  downloadedAt?: string;
  indexedAt: string;
  status: DocumentContentExtractionStatus;
  method: DocumentContentExtractionMethod;
  bytes?: number;
  sha256?: string;
  filePath?: string;
  textPath?: string;
  text?: string;
  textChars: number;
  textPreview: string;
  warnings: string[];
  error?: string;
}

export interface DocumentContentCandidate {
  documentNumber: string;
  documentName: string;
  title?: string;
  context?: string;
  primaryContentFile?: string | null;
  primaryContentMimeType?: string | null;
  primaryContentSize?: number | null;
  supported: boolean;
  reason: string;
  indexed?: boolean;
  status?: DocumentContentExtractionStatus;
  textChars?: number;
}

export interface DocumentContentIndexSummary {
  totalDocuments: number;
  documentsWithPrimaryContent: number;
  supportedCandidates: number;
  indexedRecords: number;
  failedRecords: number;
  skippedRecords: number;
  searchableRecords: number;
  totalTextChars: number;
  byExtension: Record<string, number>;
  generatedAt: string;
}

export interface DocumentContentIndexResponse {
  ok: boolean;
  kind: "document_content_index";
  root: string;
  summary: DocumentContentIndexSummary;
  records: DocumentContentRecord[];
  candidates: DocumentContentCandidate[];
  nextActions: string[];
}

export interface DocumentContentExtractRequest {
  documentNumber?: string;
  limit?: number;
  maxBytes?: number;
  refresh?: boolean;
}

export interface DocumentContentExtractResponse {
  ok: boolean;
  kind: "document_content_extract";
  root: string;
  requested: DocumentContentExtractRequest;
  extracted: DocumentContentRecord[];
  summary: DocumentContentIndexSummary;
  warnings: string[];
  nextActions: string[];
}

export type DocumentContentExtractionOrder = "smallest_first" | "largest_first" | "document_number";
export type DocumentContentBatchJobStatus = "planned" | "completed" | "partial" | "failed";

export interface DocumentContentBatchRequest {
  documentNumbers?: string[];
  limit?: number;
  maxBytes?: number;
  refresh?: boolean;
  dryRun?: boolean;
  extensions?: string[];
  includePdf?: boolean;
  order?: DocumentContentExtractionOrder;
  persist?: boolean;
}

export interface DocumentContentBatchPlanItem extends DocumentContentCandidate {
  action: "extract" | "reuse" | "skip";
  estimatedBytes: number;
  existingStatus?: DocumentContentExtractionStatus;
  existingMethod?: DocumentContentExtractionMethod;
  resultStatus?: DocumentContentExtractionStatus;
  resultMethod?: DocumentContentExtractionMethod;
  warningCount?: number;
  error?: string;
}

export interface DocumentContentBatchJobRecord {
  jobId: string;
  createdAt: string;
  completedAt: string;
  status: DocumentContentBatchJobStatus;
  request: DocumentContentBatchRequest;
  plan: DocumentContentBatchPlanItem[];
  extracted: DocumentContentRecord[];
  summary: DocumentContentIndexSummary;
  warnings: string[];
}

export interface DocumentContentBatchResponse {
  ok: boolean;
  kind: "document_content_batch";
  root: string;
  job: DocumentContentBatchJobRecord;
  nextActions: string[];
}

export interface DocumentContentBatchJobsResponse {
  ok: boolean;
  kind: "document_content_jobs";
  root: string;
  jobs: DocumentContentBatchJobRecord[];
}

export interface DocumentContentSearchHit {
  score: number;
  documentNumber: string;
  documentName: string;
  title?: string;
  context?: string;
  primaryContentFile: string;
  status: DocumentContentExtractionStatus;
  method: DocumentContentExtractionMethod;
  textPreview: string;
  matchedTerms: string[];
  record: DocumentContentRecord;
}

export interface DocumentContentSearchResponse {
  ok: boolean;
  kind: "document_content_search";
  query: string;
  limit: number;
  results: DocumentContentSearchHit[];
  indexedRecords: number;
  searchableRecords: number;
}
