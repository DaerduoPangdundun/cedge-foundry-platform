import type {
  PlatformMemoryApprovalRequest,
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryDocumentInput,
  PlatformLongTurnMemoryDeleteResponse,
  PlatformLongTurnMemoryDatasetResponse,
  PlatformMemoryProposalApprovalResponse,
  PlatformMemoryProposalCreateResponse,
  PlatformMemoryProposalCursor,
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalRequest,
  PlatformMemoryProposalRejectResponse,
  PlatformMemoryProposalsResponse,
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobDrainResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobReplayRequest,
  PlatformLongTurnMemoryIngestJobResponse,
  PlatformLongTurnMemoryIngestJobsResponse,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryIngestResponse,
  PlatformLongTurnMemorySearchResponse,
  PlatformMemoryRejectRequest,
  PlatformMemorySearchResponse,
  PlatformMemorySkillCursor,
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillRecord,
  PlatformMemorySkillsResponse,
  PlatformMemorySnapshot
} from "#shared/memory";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { MemoryInvocationOptions, MemoryRetrievalOptions, MemorySourceOrigin } from "./retrieval/memory_runtime_authority.js";

export interface PreparedLongTurnMemoryDocument {
  document: PlatformLongTurnMemoryDocumentInput;
  origin: MemorySourceOrigin;
}

export interface PlatformMemoryService {
  snapshot(tenant?: PlatformTenantScope): Promise<PlatformMemorySnapshot>;
  search(query: string, tenant?: PlatformTenantScope): Promise<PlatformMemorySearchResponse>;
  ingestLongTurn(request: PlatformLongTurnMemoryIngestRequest, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestResponse>;
  startLongTurnIngestJob(request: PlatformLongTurnMemoryIngestRequest, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestJobResponse>;
  listLongTurnIngestJobs(scope: PlatformLongTurnMemoryAccessScope, limit?: number, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestJobsResponse>;
  getLongTurnIngestJobMetrics(scope: PlatformLongTurnMemoryAccessScope, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestJobMetricsResponse>;
  getLongTurnIngestJob(jobId: string, scope: PlatformLongTurnMemoryAccessScope, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestJobResponse>;
  replayLongTurnIngestJob(jobId: string, request: PlatformLongTurnMemoryIngestJobReplayRequest, scope: PlatformLongTurnMemoryAccessScope, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestJobResponse>;
  runLongTurnIngestJobs(scope: PlatformLongTurnMemoryAccessScope, limit?: number, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIngestJobDrainResponse>;
  listLongTurn(scope: PlatformLongTurnMemoryAccessScope, options?: MemoryInvocationOptions): Promise<PlatformLongTurnMemoryIndexResponse>;
  readLongTurnDataset(
    datasetId: string,
    scope: PlatformLongTurnMemoryAccessScope,
    options?: MemoryInvocationOptions & { maxChunks?: number }
  ): Promise<PlatformLongTurnMemoryDatasetResponse>;
  deleteLongTurnDataset(
    datasetId: string,
    scope: PlatformLongTurnMemoryAccessScope,
    options?: MemoryInvocationOptions & { collectionName?: string; vectorNamespace?: string }
  ): Promise<PlatformLongTurnMemoryDeleteResponse>;
  searchLongTurn(
    query: string,
    datasetId: string | undefined,
    limit: number | undefined,
    scope: PlatformLongTurnMemoryAccessScope,
    options?: MemoryRetrievalOptions
  ): Promise<PlatformLongTurnMemorySearchResponse>;
  authorizeLongTurnChunks?(
    scope: PlatformLongTurnMemoryAccessScope,
    receipts: readonly { datasetId: string; chunkId: string; documentId: string; text: string; sourceUri?: string }[],
    options?: MemoryInvocationOptions
  ): Promise<void>;
  prepareLongTurnProjectFile?(
    selection: { sourceResourceId: string; fileId: string; maxPreviewBytes?: number },
    scope: PlatformLongTurnMemoryAccessScope,
    options: MemoryInvocationOptions
  ): Promise<PreparedLongTurnMemoryDocument>;
  prepareLongTurnNotepadDocument?(
    selection: { sourceResourceId: string },
    scope: PlatformLongTurnMemoryAccessScope,
    options: MemoryInvocationOptions
  ): Promise<PreparedLongTurnMemoryDocument>;
  prepareLongTurnAgentSessionFile?(
    selection: { agentResourceId: string; agentId: string; sessionId: string; fileId: string },
    scope: PlatformLongTurnMemoryAccessScope,
    options: MemoryInvocationOptions
  ): Promise<PreparedLongTurnMemoryDocument>;
  readLongTurnSourceMedia?(sourceUri: string, scope: PlatformLongTurnMemoryAccessScope, options?: MemoryInvocationOptions): Promise<PlatformLongTurnSourceMediaResponse>;
  listSkills(tenant?: PlatformTenantScope): Promise<PlatformMemorySkillDescriptor[]>;
  listSkillsPage(options: { limit: number; cursor?: PlatformMemorySkillCursor } & PlatformTenantScope): Promise<PlatformMemorySkillsResponse>;
  getSkill(name: string, tenant?: PlatformTenantScope): Promise<PlatformMemorySkillRecord>;
  listProposals(limit: number, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalRecord[]>;
  listProposalsPage(options: { limit: number; cursor?: PlatformMemoryProposalCursor } & PlatformTenantScope): Promise<PlatformMemoryProposalsResponse>;
  createProposal(request: PlatformMemoryProposalRequest, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalCreateResponse>;
  getProposal(proposalId: string, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalRecord>;
  approveProposal(proposalId: string, request: PlatformMemoryApprovalRequest, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalApprovalResponse>;
  rejectProposal(proposalId: string, request: PlatformMemoryRejectRequest, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalRejectResponse>;
}

export type PlatformLongTurnSourceMediaResponse =
  | {
      ok: true;
      contentType: string;
      body: Uint8Array;
    }
  | {
      ok: false;
      status: 403 | 404;
    };

