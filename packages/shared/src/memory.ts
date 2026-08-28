import type { AgentAuditResult } from "./index.js";

import type { PageEnvelope } from "./pagination.js";

export type PlatformMemoryScope =
  | "project"
  | "runtime"
  | "source"
  | "quality"
  | "user"
  | "workflow"
  | "guardrail"
  | (string & {});
export type PlatformMemoryStatus = "active" | "archived";
export type PlatformMemoryConfidence = "seeded" | "observed" | "operator_approved";
export type PlatformMemoryProposalStatus = "draft" | "approved" | "rejected";
export type PlatformMemorySourceType =
  | "system_seed"
  | "operator"
  | "scenario_run"
  | "tool_result"
  | "audit"
  | "doc"
  | (string & {});

export interface PlatformMemorySource {
  type: PlatformMemorySourceType;
  ref?: string;
  note?: string;
}

export interface PlatformMemoryEntry {
  memoryId: string;
  createdAt: string;
  updatedAt: string;
  status: PlatformMemoryStatus;
  scope: PlatformMemoryScope;
  title: string;
  content: string;
  tags: string[];
  confidence: PlatformMemoryConfidence;
  source: PlatformMemorySource;
  reviewAt?: string;
}

export interface PlatformMemoryStore {
  version: "platform-memory-v1";
  updatedAt: string;
  frozenSnapshotCharLimit: number;
  maxEntries: number;
  entries: PlatformMemoryEntry[];
}

export interface PlatformMemoryProposalRequest {
  scope: PlatformMemoryScope;
  title: string;
  content: string;
  tags?: string[];
  source?: PlatformMemorySource;
  reviewAt?: string;
}

export interface PlatformMemoryProposalRecord {
  proposalId: string;
  createdAt: string;
  updatedAt: string;
  status: PlatformMemoryProposalStatus;
  proposedEntry: Omit<PlatformMemoryEntry, "memoryId" | "createdAt" | "updatedAt" | "status" | "confidence">;
  rationale: string;
  approvalRequired: true;
  approvedAt?: string;
  approvalComment?: string;
  rejectedAt?: string;
  rejectionReason?: string;
}

export interface PlatformMemoryProposalCursor {
  createdAt: string;
  proposalId: string;
}

export interface PlatformMemoryApprovalRequest {
  approvalSecret: string;
  comment?: string;
}

export interface PlatformMemoryRejectRequest {
  reason?: string;
}

export interface PlatformMemoryProposalCreateResponse {
  proposal: PlatformMemoryProposalRecord;
  audit: AgentAuditResult;
}

export interface PlatformMemoryProposalApprovalResponse {
  proposal: PlatformMemoryProposalRecord;
  memory: PlatformMemoryEntry;
  audit: AgentAuditResult;
}

export interface PlatformMemoryProposalRejectResponse {
  proposal: PlatformMemoryProposalRecord;
  audit: AgentAuditResult;
}

export interface PlatformMemorySkillDescriptor {
  name: string;
  title: string;
  summary: string;
  tags: string[];
  path: string;
  bytes: number;
  updatedAt: string;
}

export interface PlatformMemorySkillRecord extends PlatformMemorySkillDescriptor {
  content: string;
}

export interface PlatformMemorySkillCursor {
  name: string;
}

export type PlatformMemorySkillsResponse = PageEnvelope<
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillCursor
>;

export interface PlatformMemorySkillResponse {
  skill: PlatformMemorySkillRecord;
}

export type PlatformMemoryProposalsResponse = PageEnvelope<
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalCursor
>;

export interface PlatformMemoryProposalResponse {
  proposal: PlatformMemoryProposalRecord;
}

export interface PlatformMemorySnapshot {
  ok: true;
  generatedAt: string;
  store: PlatformMemoryStore;
  frozenSnapshot: string;
  proposals: {
    draft: number;
    approved: number;
    rejected: number;
  };
  skills: PlatformMemorySkillDescriptor[];
}

export interface PlatformMemorySearchResult {
  kind: "pinned" | "proposal" | "skill";
  id: string;
  title: string;
  scope?: PlatformMemoryScope;
  score: number;
  text: string;
  source?: PlatformMemorySource;
}

export interface PlatformMemorySearchResponse {
  ok: true;
  query: string;
  results: PlatformMemorySearchResult[];
}

export interface PlatformLongTurnMemoryDocumentInput {
  documentId?: string;
  title: string;
  text: string;
  sourceUri?: string;
  metadata?: Record<string, unknown>;
  tags?: string[];
}

export interface PlatformLongTurnMemoryAccessScope {
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
}

export interface PlatformLongTurnMemoryIngestRequest {
  idempotencyKey?: string;
  datasetId?: string;
  collectionName?: string;
  vectorNamespace?: string;
  title?: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  scope?: PlatformMemoryScope;
  chunkChars?: number;
  overlapChars?: number;
  maxChunksPerRun?: number;
  embed?: boolean;
  embeddingEndpoint?: string;
  embeddingModel?: string;
  embeddingModelId?: string;
  embeddingProvider?: string;
  documents: PlatformLongTurnMemoryDocumentInput[];
}

export interface PlatformLongTurnMemoryProjectFilesIngestRequest {
  datasetId?: string;
  collectionName?: string;
  vectorNamespace?: string;
  title?: string;
  resourceTypes?: string[];
  resourceIds?: string[];
  files?: PlatformLongTurnMemoryProjectFileSelection[];
  limit?: number;
  maxBytesPerFile?: number;
  chunkChars?: number;
  overlapChars?: number;
  maxChunksPerRun?: number;
  embed?: boolean;
}

export interface PlatformLongTurnMemoryProjectFileSelection {
  resourceId: string;
  fileId: string;
}

export interface PlatformLongTurnMemoryProjectFilesSkippedFile {
  projectId: string;
  resourceId: string;
  fileId: string;
  fileName: string;
  mimeType?: string;
  reason: string;
}

export interface PlatformLongTurnMemoryChunk {
  chunkId: string;
  datasetId: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  title: string;
  text: string;
  tags: string[];
  sourceUri?: string;
  embedding?: {
    status: "not_requested" | "embedded" | "failed";
    endpoint?: string;
    endpointSource?: "request" | "aip_control" | "aip_env" | "long_turn_env";
    model?: string;
    modelId?: string;
    provider?: string;
    dim?: number;
    error?: string;
  };
  memoryId: string;
  updatedAt: string;
}

export interface PlatformLongTurnMemoryIngestResponse {
  ok: true;
  datasetId: string;
  documents: number;
  chunks: number;
  embedded: number;
  failedEmbeddings: number;
  vectorStore?: {
    status: "not_configured" | "indexed" | "failed";
    collectionName?: string;
    upserted?: number;
    error?: string;
  };
  chunksPreview: PlatformLongTurnMemoryChunk[];
}

export type PlatformLongTurnMemoryIngestJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed";

export interface PlatformLongTurnMemoryIngestJobRecord extends PlatformLongTurnMemoryAccessScope {
  jobId: string;
  idempotencyKey?: string;
  datasetId: string;
  collectionName?: string;
  vectorNamespace?: string;
  status: PlatformLongTurnMemoryIngestJobStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  claimedBy?: string;
  leaseToken?: string;
  leaseUntil?: string;
  nextDocumentIndex?: number;
  nextChunkIndex?: number;
  failedAttempts?: number;
  requestedDocuments: number;
  completedDocuments: number;
  chunks: number;
  embedded: number;
  failedEmbeddings: number;
  vectorStore?: PlatformLongTurnMemoryIngestResponse["vectorStore"];
  error?: string;
}

export interface PlatformLongTurnMemoryIngestJobResponse {
  ok: true;
  job: PlatformLongTurnMemoryIngestJobRecord;
}

export interface PlatformLongTurnMemoryDeleteResponse {
  ok: true;
  kind: "long_turn_memory_delete";
  datasetId: string;
  entriesDeleted: number;
  chunksDeleted: number;
  vectorStore?: {
    status: "not_configured" | "deleted" | "failed";
    collectionName?: string;
    deleted?: number;
    error?: string;
  };
}

export interface PlatformLongTurnMemoryProjectFilesIngestResponse {
  ok: true;
  kind: "long_turn_memory_project_files_ingest";
  datasetId: string;
  title: string;
  documents: number;
  skipped: number;
  resourcesScanned: number;
  filesScanned: number;
  skippedFiles: PlatformLongTurnMemoryProjectFilesSkippedFile[];
  job: PlatformLongTurnMemoryIngestJobRecord;
}

export interface PlatformLongTurnMemoryIngestJobReplayRequest {
  resetProgress?: boolean;
}

export interface PlatformLongTurnMemoryIngestJobsResponse {
  ok: true;
  generatedAt: string;
  jobs: PlatformLongTurnMemoryIngestJobRecord[];
}

export interface PlatformLongTurnMemoryIngestJobMetricsResponse {
  ok: true;
  generatedAt: string;
  total: number;
  byStatus: Record<PlatformLongTurnMemoryIngestJobStatus, number>;
  queued: number;
  running: number;
  staleRunning: number;
  failed: number;
  completed: number;
  requestedDocuments: number;
  completedDocuments: number;
  chunks: number;
  embedded: number;
  failedEmbeddings: number;
  vectorStoreFailures: number;
  oldestQueuedAt?: string;
  latestUpdatedAt?: string;
}

export interface PlatformLongTurnMemoryIngestJobDrainResponse {
  ok: true;
  generatedAt: string;
  processed: number;
  completed: number;
  failed: number;
  jobs: PlatformLongTurnMemoryIngestJobRecord[];
}

export interface PlatformLongTurnMemoryIndexResponse {
  ok: true;
  generatedAt: string;
  datasets: Array<{
    datasetId: string;
    title: string;
    organizationId?: string;
    spaceId?: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    indexId?: string;
    documents: number;
    chunks: number;
    embedded: number;
    updatedAt: string;
  }>;
}

export interface PlatformLongTurnMemoryDatasetResponse {
  ok: true;
  datasetId: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  chunks: PlatformLongTurnMemoryChunk[];
}

export interface PlatformLongTurnMemorySearchResponse {
  ok: true;
  query: string;
  datasetId?: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  retrieval: "vector" | "keyword";
  embedding?: {
    status: "not_configured" | "configured" | "embedded" | "failed";
    endpointSource?: "request" | "aip_control" | "aip_env" | "long_turn_env";
    model?: string;
    modelId?: string;
    provider?: string;
    dim?: number;
    error?: string;
  };
  results: Array<PlatformLongTurnMemoryChunk & { score: number }>;
}
