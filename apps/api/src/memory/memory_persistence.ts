import type {
  PlatformMemoryEntry,
  PlatformMemoryStore,
  PlatformMemoryProposalRecord,
  PlatformMemorySkillRecord,
  PlatformLongTurnMemoryIngestJobStatus
} from "#shared/memory";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformPersistenceEvent,
  PlatformPersistenceRecordWriteExpectation
} from "../core/persistence/platform_persistence_primitives.js";

export interface PlatformMemorySettingsRecord {
  version: PlatformMemoryStore["version"];
  updatedAt: string;
  frozenSnapshotCharLimit: number;
  maxEntries: number;
}

export interface PlatformMemoryEntryUpsertOperation extends PlatformTenantScope {
  kind: "memory-entry.upsert";
  namespace: string;
  entry: PlatformMemoryEntry;
}

export interface PlatformMemorySettingsUpsertOperation extends PlatformTenantScope {
  kind: "memory-settings.upsert";
  namespace: string;
  settings: PlatformMemorySettingsRecord;
}

export interface PlatformMemoryProposalUpsertOperation extends PlatformTenantScope {
  kind: "memory-proposal.upsert";
  namespace: string;
  proposal: PlatformMemoryProposalRecord;
}

export interface PlatformMemorySkillUpsertOperation extends PlatformTenantScope {
  kind: "memory-skill.upsert";
  namespace: string;
  skill: PlatformMemorySkillRecord;
}

export interface PlatformMemorySkillCursor {
  name: string;
}

export interface PlatformMemorySkillPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformMemorySkillCursor;
}

export interface PlatformMemorySkillPage {
  skills: PlatformMemorySkillRecord[];
  nextCursor?: PlatformMemorySkillCursor;
}

export interface PlatformMemoryProposalCursor {
  createdAt: string;
  proposalId: string;
}

export interface PlatformMemoryProposalPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformMemoryProposalCursor;
}

export interface PlatformMemoryProposalPage {
  proposals: PlatformMemoryProposalRecord[];
  nextCursor?: PlatformMemoryProposalCursor;
}

export interface PlatformMemoryLongTurnIngestJobRecord<TJob = unknown> extends PlatformTenantScope {
  namespace: string;
  jobId: string;
  job: TJob;
  status: PlatformLongTurnMemoryIngestJobStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformMemoryLongTurnIngestJobQueuePointer<TPointer = unknown> extends PlatformTenantScope {
  namespace: string;
  jobId: string;
  pointer: TPointer;
  status: PlatformLongTurnMemoryIngestJobStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformMemoryLongTurnIngestJobCursor {
  updatedAt: string;
  jobId: string;
}

export interface PlatformMemoryLongTurnIngestJobPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformMemoryLongTurnIngestJobCursor;
}

export interface PlatformMemoryLongTurnIngestJobPage<TJob = unknown> {
  jobs: TJob[];
  nextCursor?: PlatformMemoryLongTurnIngestJobCursor;
}

export interface PlatformMemoryLongTurnIngestJobQueuePointerPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformMemoryLongTurnIngestJobCursor;
}

export interface PlatformMemoryLongTurnIngestJobQueuePointerPage<TPointer = unknown> {
  pointers: TPointer[];
  nextCursor?: PlatformMemoryLongTurnIngestJobCursor;
}

export interface PlatformMemoryPersistence {
  getSettings(namespace: string, tenant?: PlatformTenantScope): Promise<PlatformMemorySettingsRecord | null>;
  listEntries(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformMemoryEntry[]>;
  getProposal(namespace: string, proposalId: string, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalRecord | null>;
  listProposals(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalRecord[]>;
  listProposalsPage(namespace: string, options?: PlatformMemoryProposalPageOptions): Promise<PlatformMemoryProposalPage>;
  getSkill(namespace: string, name: string, tenant?: PlatformTenantScope): Promise<PlatformMemorySkillRecord | null>;
  listSkills(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformMemorySkillRecord[]>;
  listSkillsPage(namespace: string, options?: PlatformMemorySkillPageOptions): Promise<PlatformMemorySkillPage>;
  upsertLongTurnIngestJob<TJob, TPointer>(
    job: PlatformMemoryLongTurnIngestJobRecord<TJob>,
    queuePointer: PlatformMemoryLongTurnIngestJobQueuePointer<TPointer>,
    event: PlatformPersistenceEvent,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void>;
  getLongTurnIngestJob<TJob>(
    namespace: string,
    jobId: string,
    tenant: PlatformTenantScope
  ): Promise<TJob | null>;
  listLongTurnIngestJobs<TJob>(
    namespace: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<TJob[]>;
  listLongTurnIngestJobsPage<TJob>(
    namespace: string,
    options?: PlatformMemoryLongTurnIngestJobPageOptions
  ): Promise<PlatformMemoryLongTurnIngestJobPage<TJob>>;
  listLongTurnIngestJobQueuePointers<TPointer>(
    namespace: string,
    limit: number
  ): Promise<TPointer[]>;
  listLongTurnIngestJobQueuePointersPage<TPointer>(
    namespace: string,
    options?: PlatformMemoryLongTurnIngestJobQueuePointerPageOptions
  ): Promise<PlatformMemoryLongTurnIngestJobQueuePointerPage<TPointer>>;
}
