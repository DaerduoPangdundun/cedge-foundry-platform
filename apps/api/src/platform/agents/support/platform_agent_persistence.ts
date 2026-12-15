import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobRecord,
  PlatformAgentJobContextCompaction,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentJobListCursor,
  PlatformAgentJobStatus,
  PlatformAgentListCursor,
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentRuntimeBudgetPolicyRecord,
  PlatformAgentRuntimeDynamicNodeQueueItem,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem,
  PlatformAgentRuntimeDynamicNodeQueueSummary,
  PlatformAgentRunRecord,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionRecord,
  PlatformAgentResourceType
} from "#shared/agents";
import type {
  PlatformAgentJobClaimFilters,
  PlatformAgentSessionFileTextExtraction,
  PlatformAgentProjectResourceFilters
} from "../platform_agent_contract.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export type PlatformAgentPersistenceFilters = PlatformAgentProjectResourceFilters & PlatformTenantScope & {
  excludeDeleted?: boolean;
  conversationId?: string;
};

export interface PlatformAgentRuntimeSessionFileRecord extends PlatformAgentSessionFileRecord {
  contentBlobRef?: string;
  textPreview?: string;
  extraction?: PlatformAgentSessionFileTextExtraction;
}

export interface PlatformAgentJobClaimOptions extends PlatformAgentJobClaimFilters, PlatformTenantScope {
  workerId: string;
  leaseMs: number;
}

export interface PlatformAgentRuntimeDynamicNodeClaimOptions extends PlatformAgentPersistenceFilters {
  jobId: string;
  workerId: string;
  leaseMs: number;
  workItems?: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  maxWorkItems?: number;
}

export interface PlatformAgentJobPageOptions extends PlatformAgentPersistenceFilters {
  limit?: number;
  jobCursor?: PlatformAgentJobListCursor;
  status?: PlatformAgentJobStatus;
}

export interface PlatformAgentJobPage {
  jobs: PlatformAgentJobRecord[];
  nextCursor?: PlatformAgentJobListCursor;
}

export interface PlatformAgentNextRuntimeDynamicNodeClaimOptions extends PlatformAgentJobClaimFilters, PlatformTenantScope {
  workerId: string;
  leaseMs: number;
  maxWorkItems?: number;
}

export interface PlatformAgentRuntimeDynamicNodeClaimResult {
  job: PlatformAgentJobRecord;
  claimedWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  lease?: {
    workerId: string;
    leaseToken: string;
    leaseUntil: string;
    claimedAt: string;
  };
}

export interface PlatformAgentContextCompactionSaveRecord extends PlatformTenantScope {
  namespace: string;
  jobId: string;
  compaction: PlatformAgentJobContextCompaction;
  updatedAt: string;
}

export interface PlatformAgentContextCompactionStorePointer {
  kind: NonNullable<PlatformAgentJobContextCompaction["storeRef"]>["kind"];
  key: string;
  updatedAt: string;
}

export interface PlatformAgentJobSchedulerFairnessStateRecord extends PlatformTenantScope {
  namespace: string;
  key: string;
  recentProjectIds: string[];
  updatedAt: string;
}

export interface PlatformAgentJobSchedulerFairnessState {
  recentProjectIds: string[];
  updatedAt?: string;
}

export interface PlatformAgentProviderUsageWindowEvent {
  at: number;
  value: number;
}

export interface PlatformAgentProviderUsageState {
  requestWindow?: PlatformAgentProviderUsageWindowEvent[];
  tokenWindow?: PlatformAgentProviderUsageWindowEvent[];
  costWindow?: PlatformAgentProviderUsageWindowEvent[];
  costDayWindow?: PlatformAgentProviderUsageWindowEvent[];
  costMonthWindow?: PlatformAgentProviderUsageWindowEvent[];
  activeWindow?: PlatformAgentProviderUsageWindowEvent[];
  alertWindow?: Record<string, string>;
}

export interface PlatformAgentProviderUsageStateMutation<T> {
  state: PlatformAgentProviderUsageState;
  result: T;
}

export interface PlatformAgentHarnessSuiteScheduleClaimOptions extends PlatformAgentPersistenceFilters {
  workerId: string;
  now: string;
  leaseMs: number;
  limit?: number;
}

export interface PlatformAgentDraftUpsertOperation extends PlatformTenantScope {
  kind: "agent-draft.upsert";
  namespace: string;
  draft: PlatformAgentDraftRecord;
}

export interface PlatformAgentDraftDeleteOperation extends PlatformTenantScope {
  kind: "agent-draft.delete";
  namespace: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  expectedVersion?: number;
  /** Permanently removes all mutable runtime state owned by this exact Agent binding. */
  cascadeLifecycle?: boolean;
}

export type PlatformAgentDraftPageCursor = PlatformAgentListCursor;

export interface PlatformAgentDraftPageOptions extends PlatformAgentPersistenceFilters {
  limit?: number;
  cursor?: PlatformAgentDraftPageCursor;
  status?: PlatformAgentDraftRecord["status"];
}

export interface PlatformAgentDraftPage {
  drafts: PlatformAgentDraftRecord[];
  nextCursor?: PlatformAgentDraftPageCursor;
}

export interface PlatformAgentRunUpsertOperation extends PlatformTenantScope {
  kind: "agent-run.upsert";
  namespace: string;
  run: PlatformAgentRunRecord;
  updatedAt?: string;
}

export interface PlatformAgentHarnessRunUpsertOperation extends PlatformTenantScope {
  kind: "agent-harness-run.upsert";
  namespace: string;
  run: PlatformAgentHarnessRunRecord;
  updatedAt?: string;
}

export interface PlatformAgentHarnessSuiteUpsertOperation extends PlatformTenantScope {
  kind: "agent-harness-suite.upsert";
  namespace: string;
  suite: PlatformAgentHarnessSuiteRecord;
  updatedAt?: string;
}

export interface PlatformAgentJobUpsertOperation extends PlatformTenantScope {
  kind: "agent-job.upsert";
  namespace: string;
  job: PlatformAgentJobRecord;
  updatedAt?: string;
}

export interface PlatformAgentRuntimeBudgetPolicyUpsertOperation extends PlatformTenantScope {
  kind: "agent-runtime-budget-policy.upsert";
  namespace: string;
  policy: PlatformAgentRuntimeBudgetPolicyRecord;
  updatedAt?: string;
}

export interface PlatformAgentProviderUsageAlertUpsertOperation extends PlatformTenantScope {
  kind: "agent-provider-usage-alert.upsert";
  namespace: string;
  alert: PlatformAgentProviderUsageAlertRecord;
  updatedAt?: string;
}

export interface PlatformAgentRuntimeSessionUpsertOperation extends PlatformTenantScope {
  kind: "agent-runtime-session.upsert";
  namespace: string;
  session: PlatformAgentSessionRecord;
}

export interface PlatformAgentRuntimeSessionFilesUpsertOperation extends PlatformTenantScope {
  kind: "agent-runtime-session-files.upsert";
  namespace: string;
  files: PlatformAgentRuntimeSessionFileRecord[];
}

export interface PlatformAgentPersistence {
  upsertAgentRuntimeSession?(
    namespace: string,
    session: PlatformAgentSessionRecord
  ): Promise<void>;
  getAgentRuntimeSession?(
    namespace: string,
    agentId: string,
    sessionId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentSessionRecord | null>;
  listAgentRuntimeSessions?(
    namespace: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentSessionRecord[]>;
  listAgentRuntimeSessionCleanupCandidates?(
    namespace: string,
    now: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentSessionRecord[]>;
  upsertAgentRuntimeSessionFiles?(
    namespace: string,
    files: PlatformAgentRuntimeSessionFileRecord[]
  ): Promise<void>;
  listAgentRuntimeSessionFiles?(
    namespace: string,
    agentId: string,
    sessionId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentRuntimeSessionFileRecord[]>;
  getAgentDraft(
    namespace: string,
    agentId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentDraftRecord | null>;
  getAgentDraftByPublishedFunctionId(
    namespace: string,
    functionId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentDraftRecord | null>;
  listAgentDrafts(
    namespace: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentDraftRecord[]>;
  listAgentDraftsPage(
    namespace: string,
    options?: PlatformAgentDraftPageOptions
  ): Promise<PlatformAgentDraftPage>;
  getAgentRun(
    namespace: string,
    runId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentRunRecord | null>;
  listAgentRuns(
    namespace: string,
    agentId: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentRunRecord[]>;
  getAgentHarnessRun(
    namespace: string,
    harnessRunId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentHarnessRunRecord | null>;
  listAgentHarnessRuns(
    namespace: string,
    agentId: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentHarnessRunRecord[]>;
  getAgentHarnessSuite(
    namespace: string,
    suiteId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentHarnessSuiteRecord | null>;
  listAgentHarnessSuites(
    namespace: string,
    agentId: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentHarnessSuiteRecord[]>;
  claimDueAgentHarnessSuites(
    namespace: string,
    options: PlatformAgentHarnessSuiteScheduleClaimOptions
  ): Promise<PlatformAgentHarnessSuiteRecord[]>;
  getAgentJob(
    namespace: string,
    jobId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentJobRecord | null>;
  listAgentJobs(
    namespace: string,
    agentId: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters & { status?: PlatformAgentJobStatus }
  ): Promise<PlatformAgentJobRecord[]>;
  listAgentJobsPage?(
    namespace: string,
    agentId: string,
    options?: PlatformAgentJobPageOptions
  ): Promise<PlatformAgentJobPage>;
  listAgentRuntimeDynamicNodeQueueItems?(
    namespace: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentRuntimeDynamicNodeQueueItem[]>;
  summarizeAgentRuntimeDynamicNodeQueue?(
    namespace: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentRuntimeDynamicNodeQueueSummary>;
  listAgentRuntimeDynamicNodeTerminalEvidence?(
    namespace: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem[]>;
  claimNextAgentJob(
    namespace: string,
    options: PlatformAgentJobClaimOptions
  ): Promise<PlatformAgentJobRecord | null>;
  claimAgentJobRuntimeDynamicNodes?(
    namespace: string,
    options: PlatformAgentRuntimeDynamicNodeClaimOptions
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResult | null>;
  claimNextAgentJobRuntimeDynamicNodes?(
    namespace: string,
    options: PlatformAgentNextRuntimeDynamicNodeClaimOptions
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResult | null>;
  getAgentRuntimeBudgetPolicy(
    namespace: string,
    agentId: string,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentRuntimeBudgetPolicyRecord | null>;
  listAgentProviderUsageAlerts(
    namespace: string,
    agentId: string,
    limit?: number,
    filters?: PlatformAgentPersistenceFilters
  ): Promise<PlatformAgentProviderUsageAlertRecord[]>;
  saveAgentContextCompaction?(
    record: PlatformAgentContextCompactionSaveRecord
  ): Promise<PlatformAgentContextCompactionStorePointer | void>;
  loadAgentContextCompaction?(
    namespace: string,
    jobId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentJobContextCompaction | null>;
  loadAgentJobSchedulerFairnessState?(
    namespace: string,
    key: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentJobSchedulerFairnessState | null>;
  saveAgentJobSchedulerFairnessState?(
    record: PlatformAgentJobSchedulerFairnessStateRecord,
    /** Apply a tick to the latest committed window while holding its write lock. */
    mergeRecentProjectIds?: (current: readonly string[]) => string[]
  ): Promise<void>;
  loadAgentProviderUsageState?(
    namespace: string,
    key: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentProviderUsageState | null>;
  withAgentProviderUsageState?<T>(
    namespace: string,
    key: string,
    task: (state: PlatformAgentProviderUsageState | null) => Promise<PlatformAgentProviderUsageStateMutation<T>>,
    tenant?: PlatformTenantScope
  ): Promise<T>;
}
