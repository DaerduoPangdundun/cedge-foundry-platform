
import { randomUUID, timingSafeEqual } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type {
  AgentAuditResult
} from "#shared";
import type {
  PlatformMemoryApprovalRequest,
  PlatformMemoryEntry,
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryChunk,
  PlatformLongTurnMemoryDocumentInput,
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobDrainResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemoryIngestJobReplayRequest,
  PlatformLongTurnMemoryIngestJobResponse,
  PlatformLongTurnMemoryIngestJobsResponse,
  PlatformLongTurnMemoryIngestJobStatus,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryIngestResponse,
  PlatformLongTurnMemorySearchResponse,
  PlatformMemoryProposalApprovalResponse,
  PlatformMemoryProposalCreateResponse,
  PlatformMemoryProposalCursor,
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalRequest,
  PlatformMemoryProposalRejectResponse,
  PlatformMemoryProposalsResponse,
  PlatformMemoryRejectRequest,
  PlatformMemoryScope,
  PlatformMemorySearchResponse,
  PlatformMemorySearchResult,
  PlatformMemorySkillCursor,
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillRecord,
  PlatformMemorySkillsResponse,
  PlatformMemorySnapshot,
  PlatformMemorySource,
  PlatformMemoryStore
} from "#shared/memory";
import { MemoryError } from "./memory_errors.js";
import {
  ensureSkillSeeds,
  listMemorySkillPage as readMemorySkillPage,
  getMemorySkill as readMemorySkill,
  listMemorySkills as readMemorySkills,
  writeSkillSeeds,
  type PlatformMemorySkillSeed
} from "./memory_skills.js";
import {
  listAllMemoryProposalRecords,
  listMemoryProposalRecords,
  listMemoryProposalRecordPage,
  memoryProposalWriteOperations,
  persistMemoryProposal,
  readMemoryProposal
} from "./memory_proposals.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import {
  PlatformPersistenceConflictError,
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformProjectionWorker } from "../core/persistence/platform_projection_workers.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import { approvalSecret, REAL_WRITE_ENV_FLAG } from "../core/runtime/runtime_env.js";
import type { PlatformMemorySettingsRecord } from "./memory_persistence.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import type { PlatformVectorStoreRecord } from "#shared/vector-store";
import {
  createAipEmbeddingProviderConfig,
  requestAipEmbedding,
  type AipEmbeddingProviderConfig
} from "../aip_control/aip_control.js";
import type { PlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export { MemoryError } from "./memory_errors.js";
export type { PlatformMemorySkillSeed } from "./memory_skills.js";

import {
  MAX_ENTRIES,
  approvalSecretMatches,
  cleanSource,
  cleanTags,
  cleanText,
  ensureStore,
  frozenSnapshot,
  memoryStoreWriteBatch,
  now,
  requireMemoryPersistence,
  scoreText,
  validateSafeMemory,
  validateScope,
  writeStore
} from "./memory_core.js";

export { ensureMemorySeeds } from "./memory_core.js";
export type { LongTurnMemoryAccessScope, PlatformMemorySeedEntry } from "./memory_core.js";
export {
  authorizeLongTurnMemoryChunks,
  createLongTurnMemoryIngestProjectionWorker,
  deleteLongTurnMemoryDataset,
  getLongTurnMemoryIngestJob,
  getLongTurnMemoryIngestJobMetrics,
  hasLongTurnMemorySourceUri,
  ingestLongTurnMemory,
  listLongTurnMemory,
  listLongTurnMemoryIngestJobs,
  readLongTurnMemoryDataset,
  replayLongTurnMemoryIngestJob,
  runQueuedLongTurnMemoryIngestJobs,
  searchLongTurnMemory,
  startLongTurnMemoryIngestJob
} from "./memory_long_turn.js";
export type { LongTurnMemoryIngestProjectionWorkerOptions } from "./memory_long_turn.js";

export async function listMemorySkills(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySkillDescriptor[]> {
  await ensureStore(appRoot, storage, persistence, tenant);
  return readMemorySkills(appRoot, storage, persistence, tenant);
}

export async function listMemorySkillsPage(
  appRoot: string,
  options: PlatformTenantScope & {
    limit?: number;
    cursor?: PlatformMemorySkillCursor;
  } = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<PlatformMemorySkillsResponse> {
  await ensureStore(appRoot, storage, persistence, options);
  return readMemorySkillPage(appRoot, options, storage, persistence);
}

export async function getMemorySkill(
  appRoot: string,
  name: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySkillRecord> {
  await ensureStore(appRoot, storage, persistence, tenant);
  return readMemorySkill(appRoot, name, storage, persistence, tenant);
}

export async function listMemoryProposals(
  appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRecord[]> {
  await ensureStore(appRoot, storage, persistence, tenant);
  return listMemoryProposalRecords(appRoot, limit, storage, persistence, tenant);
}

export async function listMemoryProposalsPage(
  appRoot: string,
  options: PlatformTenantScope & {
    limit?: number;
    cursor?: PlatformMemoryProposalCursor;
  } = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<PlatformMemoryProposalsResponse> {
  await ensureStore(appRoot, storage, persistence, options);
  return listMemoryProposalRecordPage(appRoot, options, storage, persistence);
}

export async function createMemoryProposal(
  appRoot: string,
  request: PlatformMemoryProposalRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalCreateResponse> {
  await ensureStore(appRoot, storage, persistence, tenant);
  const scope = validateScope(request.scope);
  const title = cleanText(request.title, 120);
  const content = cleanText(request.content);
  validateSafeMemory(`${title} ${content}`);
  const source = cleanSource(request.source);
  const createdAt = now();
  const proposal: PlatformMemoryProposalRecord = {
    proposalId: randomUUID(),
    createdAt,
    updatedAt: createdAt,
    status: "draft",
    proposedEntry: {
      scope,
      title,
      content,
      tags: cleanTags(request.tags),
      source,
      reviewAt: request.reviewAt
    },
    rationale: "Memory proposal only. Operator approval is required before this becomes pinned memory.",
    approvalRequired: true
  };
  return {
    proposal,
    audit: await persistMemoryProposal(appRoot, proposal, storage, persistence, "memory.proposal.created", tenant)
  };
}

export async function getMemoryProposal(
  appRoot: string,
  proposalId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRecord> {
  await ensureStore(appRoot, storage, persistence, tenant);
  return readMemoryProposal(appRoot, proposalId, storage, persistence, tenant);
}

export async function approveMemoryProposal(
  appRoot: string,
  proposalId: string,
  request: PlatformMemoryApprovalRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalApprovalResponse> {
  if (!approvalSecretMatches(request.approvalSecret)) {
    throw new MemoryError("approval secret is invalid", 403);
  }
  const persistenceService = requireMemoryPersistence(persistence);
  const store = await ensureStore(appRoot, storage, persistence, tenant);
  const proposal = await readMemoryProposal(appRoot, proposalId, storage, persistence, tenant);
  if (proposal.status !== "draft") {
    throw new MemoryError(`memory proposal must be draft before approval, current status is ${proposal.status}`, 409);
  }
  const timestamp = now();
  const memory: PlatformMemoryEntry = {
    memoryId: randomUUID(),
    createdAt: timestamp,
    updatedAt: timestamp,
    status: "active",
    confidence: "operator_approved",
    ...proposal.proposedEntry
  };
  const updatedStore: PlatformMemoryStore = {
    ...store,
    entries: [memory, ...store.entries].slice(0, store.maxEntries || MAX_ENTRIES)
  };
  const updatedProposal: PlatformMemoryProposalRecord = {
    ...proposal,
    status: "approved",
    updatedAt: timestamp,
    approvedAt: timestamp,
    approvalComment: request.comment
  };
  const storeBatch = memoryStoreWriteBatch(updatedStore, storage, "memory.entry.approved", timestamp, tenant);
  try {
    await persistenceService.writeBatch([
      ...memoryProposalWriteOperations(updatedProposal, storage, "memory.proposal.approved", tenant),
      ...storeBatch.operations
    ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Approve memory proposal");
    throw error;
  }
  return { proposal: updatedProposal, memory, audit: storeBatch.audit };
}

export async function rejectMemoryProposal(
  appRoot: string,
  proposalId: string,
  request: PlatformMemoryRejectRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRejectResponse> {
  // Unlike approval (which pins content into agent-visible memory and is
  // double-gated with PLATFORM_APPROVAL_SECRET), rejection only discards a
  // draft and stays behind the admin session check at the governance route.
  await ensureStore(appRoot, storage, persistence, tenant);
  const proposal = await readMemoryProposal(appRoot, proposalId, storage, persistence, tenant);
  if (proposal.status !== "draft") {
    throw new MemoryError(`memory proposal must be draft before rejection, current status is ${proposal.status}`, 409);
  }
  const timestamp = now();
  const updated: PlatformMemoryProposalRecord = {
    ...proposal,
    status: "rejected",
    updatedAt: timestamp,
    rejectedAt: timestamp,
    rejectionReason: request.reason || "Rejected by operator."
  };
  return {
    proposal: updated,
    audit: await persistMemoryProposal(appRoot, updated, storage, persistence, "memory.proposal.rejected", tenant)
  };
}

export async function getMemorySnapshot(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySnapshot> {
  const store = await ensureStore(appRoot, storage, persistence, tenant);
  const proposals = await listAllMemoryProposalRecords(appRoot, storage, persistence, tenant);
  const skills = await listMemorySkills(appRoot, storage, persistence, tenant);
  return {
    ok: true,
    generatedAt: now(),
    store,
    frozenSnapshot: frozenSnapshot(store),
    proposals: {
      draft: proposals.filter((proposal) => proposal.status === "draft").length,
      approved: proposals.filter((proposal) => proposal.status === "approved").length,
      rejected: proposals.filter((proposal) => proposal.status === "rejected").length
    },
    skills
  };
}

export async function searchMemory(
  appRoot: string,
  query: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySearchResponse> {
  const snapshot = await getMemorySnapshot(appRoot, storage, persistence, tenant);
  const proposals = await listAllMemoryProposalRecords(appRoot, storage, persistence, tenant);
  const skills = await listMemorySkills(appRoot, storage, persistence, tenant);
  const results: PlatformMemorySearchResult[] = [
    ...snapshot.store.entries.map((entry) => ({
      kind: "pinned" as const,
      id: entry.memoryId,
      title: entry.title,
      scope: entry.scope,
      score: scoreText(query, `${entry.title} ${entry.content} ${entry.tags.join(" ")}`),
      text: entry.content,
      source: entry.source
    })),
    ...proposals.map((proposal) => ({
      kind: "proposal" as const,
      id: proposal.proposalId,
      title: proposal.proposedEntry.title,
      scope: proposal.proposedEntry.scope,
      score: scoreText(query, `${proposal.proposedEntry.title} ${proposal.proposedEntry.content} ${proposal.status}`),
      text: `${proposal.status}: ${proposal.proposedEntry.content}`,
      source: proposal.proposedEntry.source
    })),
    ...skills.map((skill) => ({
      kind: "skill" as const,
      id: skill.name,
      title: skill.title,
      score: scoreText(query, `${skill.name} ${skill.title} ${skill.summary} ${skill.tags.join(" ")}`),
      text: skill.summary
    }))
  ].filter((result) => !query || result.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, 20);
  return { ok: true, query, results };
}
