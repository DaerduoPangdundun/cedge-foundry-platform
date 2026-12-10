import type {
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeContinuationDispatch,
  PlatformAgentJobRuntimeContinuationWorkItem
} from "./agents_job_runtime.js";
import type { PlatformSecretActor } from "../../secrets.js";
import type { PageEnvelope } from "../../pagination.js";
import type { PlatformAgentRuntimeSessionSnapshot } from "./agents_session_logs.js";
import type {
  PlatformDatasetKernelReadModel,
  PlatformExecutionHistoryDatasetKernelReadDiagnostic
} from "../../platform_dataset_kernel.js";
import type {
  PlatformAgentResourceScope,
  PlatformAgentProjectBinding,
  PlatformAgentResourceType,
  PlatformAgentRuntimeBudget,
  PlatformAgentRunRequest,
  PlatformAgentContextCompactionReadiness,
  PlatformAgentResumeRecoveryPolicy,
  PlatformAgentLlmAudit,
  PlatformAgentLlmCost,
  PlatformAgentLlmUsage,
  PlatformAgentTraceEvent,
  PlatformAgentDraftRecord,
  PlatformAgentTypeId,
  PlatformAgentStatus,
  PlatformAgentApplicationVariable,
  PlatformAgentToolBinding,
  PlatformAgentPublishSettings,
  PlatformAgentPublishedFunctionSummary,
  PlatformAgentOutputValidationResult
} from "./agents_core.js";
import type {
  PlatformAgentHarnessAggregateExpectation,
  PlatformAgentHarnessExpectation,
  PlatformAgentRunnerHandoffEvidence,
  PlatformAgentRunnerHandoffIntegrity
} from "./agents_handoff.js";
import type { PlatformAgentSessionLogEvent } from "./agents_session_logs.js";

export interface PlatformAgentHarnessCase {
  caseId: string;
  title?: string;
  input: string;
  variables?: Record<string, unknown>;
  runtimeBudget?: PlatformAgentRuntimeBudget;
  expect?: PlatformAgentHarnessExpectation;
}

export interface PlatformAgentHarnessRunRequest extends PlatformAgentResourceScope {
  organizationId?: string;
  spaceId?: string;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  runtimeBudget?: PlatformAgentRuntimeBudget;
  aggregateExpect?: PlatformAgentHarnessAggregateExpectation;
  cases: PlatformAgentHarnessCase[];
}

export interface PlatformAgentHarnessSuiteUpsertRequest extends PlatformAgentResourceScope {
  organizationId?: string;
  spaceId?: string;
  suiteId?: string;
  name: string;
  description?: string;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  aggregateExpect?: PlatformAgentHarnessAggregateExpectation;
  cases: PlatformAgentHarnessCase[];
  schedule?: PlatformAgentHarnessSuiteScheduleUpsert;
}

export interface PlatformAgentRunJobEnqueueRequest extends PlatformAgentRunRequest {
  expectedPublication?: import("./agents_job_runtime.js").PlatformAgentPublicationPin;
  idempotencyKey?: string;
  priority?: number;
  maxAttempts?: number;
}

export type PlatformAgentJobType = "harness_suite_run" | "agent_run";
export type PlatformAgentJobStatus = "queued" | "running" | "cancel_requested" | "completed" | "failed" | "canceled";
export type PlatformAgentJobTrigger = "manual" | "scheduled";
export type PlatformAgentJobProgressStage =
  | "queued"
  | "claimed"
  | "running"
  | "case_running"
  | "case_completed"
  | "completed"
  | "failed"
  | "requeued"
  | "canceled";
export type PlatformAgentJobProgressStepStatus = "pending" | "running" | "completed" | "failed" | "canceled";

export interface PlatformAgentJobProgressStep {
  stepId: string;
  kind: "harness_case" | "agent_run" | "agent_run_validation" | "agent_run_runtime" | "agent_run_persist";
  status: PlatformAgentJobProgressStepStatus;
  label: string;
  caseId?: string;
  index: number;
  total: number;
  startedAt?: string;
  completedAt?: string;
  message?: string;
}

export interface PlatformAgentJobProgressEvent {
  eventId: string;
  createdAt: string;
  stage: PlatformAgentJobProgressStage;
  message: string;
  stepId?: string;
  stepStatus?: PlatformAgentJobProgressStepStatus;
  metadata?: Record<string, unknown>;
}

export type PlatformAgentJobPlanNodeKind =
  | "validation"
  | "runtime_aggregation"
  | "schema_context"
  | "memory_retrieval"
  | "model_turn"
  | "tool_execution"
  | "post_query_command"
  | "final_answer"
  | "context_compaction"
  | "persistence";

export interface PlatformAgentJobPlanNode {
  nodeId: string;
  kind: PlatformAgentJobPlanNodeKind;
  status: PlatformAgentJobProgressStepStatus;
  label: string;
  stepId?: string;
  startedAt?: string;
  completedAt?: string;
  message?: string;
  failure?: {
    message: string;
    retryable: boolean;
    attempt: number;
    maxAttempts: number;
    failedAt: string;
  };
  resumeCheckpoint?: {
    status: "reused";
    consumedAt: string;
    consumedByAttempt: number;
  };
  lease?: {
    workerId: string;
    leaseToken: string;
    leaseUntil: string;
    claimedAt: string;
  };
}

export interface PlatformAgentJobPlanEdge {
  fromNodeId: string;
  toNodeId: string;
  label?: string;
}

export interface PlatformAgentJobPlanReadiness {
  readyNodeIds: string[];
  waitingNodeIds: string[];
  blockedNodeIds: string[];
  runningNodeIds: string[];
  completedNodeIds: string[];
  failedNodeIds: string[];
  canceledNodeIds: string[];
}

export interface PlatformAgentJobPlanScheduling {
  runnableNodeIds: string[];
  deferredReadyNodeIds: string[];
  runningNodeIds: string[];
  availableSlots: number;
  concurrencySaturated: boolean;
  maxParallelNodes?: number;
}

export interface PlatformAgentJobPlan {
  planId: string;
  version: number;
  updatedAt: string;
  currentNodeId?: string;
  resumeHint?: {
    nodeId: string;
    retryable: boolean;
    reason: string;
    attempt: number;
    maxAttempts: number;
    updatedAt: string;
  };
  nodes: PlatformAgentJobPlanNode[];
  edges: PlatformAgentJobPlanEdge[];
  readiness?: PlatformAgentJobPlanReadiness;
  scheduling?: PlatformAgentJobPlanScheduling;
}

export interface PlatformAgentJobContextCompaction {
  version: number;
  status: "not_required" | "compacted" | "consumed";
  updatedAt: string;
  consumedAt?: string;
  consumedByAttempt?: number;
  consumedDispatch?: PlatformAgentJobRuntimeContinuationDispatch;
  consumedWorkItems?: PlatformAgentJobRuntimeContinuationWorkItem[];
  storeRef?: {
    kind: "persistence_value" | "external";
    key: string;
    updatedAt: string;
  };
  reason?: string;
  sourceEventCount: number;
  retainedEventCount: number;
  budget: {
    maxEvents: number;
    maxEvidenceRefs: number;
  };
  summary?: {
    objective?: string;
    completedNodeIds: string[];
    pendingNodeIds: string[];
    failedNodeIds: string[];
    runningNodeIds: string[];
    resumeNodeId?: string;
    retryable?: boolean;
    draftVersion?: number;
    validation?: PlatformAgentValidationResult;
    schemaContext?: Array<{
      objectTypeId: string;
      fields: Array<{
        name: string;
        type: string;
        sample?: unknown;
      }>;
    }>;
    longTurnMemoryToolCalls?: PlatformAgentTestRunResponse["toolCalls"];
    modelToolCallCheckpoints?: Array<{
      turn: number;
      content?: string;
      finishReason?: string;
      toolCalls: Array<{
        id: string;
        name: string;
        arguments: Record<string, unknown>;
      }>;
    }>;
    readToolCheckpoints?: Array<{
      toolName: string;
      inputHash: string;
      scope: {
        projectId: string;
        resourceId: string;
        resourceType: string;
      };
      call: PlatformAgentTestRunResponse["toolCalls"][number];
    }>;
  };
  humanSummary?: {
    kind: "deterministic_render" | "llm_assisted";
    generatedAt: string;
    source: "deterministic_compaction_summary";
    text: string;
    model?: string;
    promptVersion?: string;
  };
  evidenceRefs?: Array<{
    kind: "progress_event" | "plan_node" | "attempt";
    id: string;
    label?: string;
    status?: string;
  }>;
}

export interface PlatformAgentJobProgress {
  stage: PlatformAgentJobProgressStage;
  message: string;
  updatedAt: string;
  totalSteps: number;
  completedSteps: number;
  failedSteps: number;
  currentStepId?: string;
  steps: PlatformAgentJobProgressStep[];
  events?: PlatformAgentJobProgressEvent[];
  plan?: PlatformAgentJobPlan;
  contextCompaction?: PlatformAgentJobContextCompaction;
  runnerHandoff?: PlatformAgentRunnerHandoffEvidence;
}

export interface PlatformAgentJobAttemptHistoryItem {
  attempt: number;
  workerId: string;
  status: "running" | "completed" | "failed" | "requeued" | "canceled";
  startedAt: string;
  leaseUntil?: string;
  completedAt?: string;
  durationMs?: number;
  error?: string;
  result?: {
    harnessRunId?: string;
    runId?: string;
  };
}

export interface PlatformAgentHarnessSuiteScheduleUpsert {
  enabled?: boolean;
  intervalSeconds?: number;
  nextRunAt?: string;
  priority?: number;
  maxAttempts?: number;
  variables?: Record<string, unknown>;
  runtimeBudget?: PlatformAgentRuntimeBudget;
}

export interface PlatformAgentJobEnqueueRequest extends PlatformAgentResourceScope {
  actor?: string;
  credentialActor?: PlatformSecretActor;
  organizationId?: string;
  spaceId?: string;
  variables?: Record<string, unknown>;
  runtimeBudget?: PlatformAgentRuntimeBudget;
  priority?: number;
  maxAttempts?: number;
}

export interface PlatformAgentJobCancelRequest extends PlatformAgentResourceScope {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
  reason?: string;
}

export type PlatformAgentRunFeedbackRating = "helpful" | "unhelpful";

export interface PlatformAgentRunFeedback {
  rating: PlatformAgentRunFeedbackRating;
  comment?: string;
  actor: string;
  createdAt: string;
}

export interface PlatformAgentRunFeedbackRequest extends PlatformAgentResourceScope {
  rating: PlatformAgentRunFeedbackRating;
  comment?: string;
  actor?: string;
  organizationId?: string;
  spaceId?: string;
}

export type PlatformAgentValidationSeverity = "error" | "warning";
export type PlatformAgentValidationField =
  "variables" | "savedObjectSet" | "toolBindings" | "executionMode" | "outputContract";

export interface PlatformAgentValidationIssue {
  severity: PlatformAgentValidationSeverity;
  field: PlatformAgentValidationField;
  id?: string;
  message: string;
}

export interface PlatformAgentValidationResult {
  ok: boolean;
  generatedAt: string;
  summary: {
    variables: number;
    objectSetVariables: number;
    savedObjectSets: number;
    errors: number;
    warnings: number;
  };
  issues: PlatformAgentValidationIssue[];
}

export interface PlatformAgentListCursor {
  updatedAt: string;
  agentId: string;
}

export interface PlatformAgentListResponse extends PageEnvelope<PlatformAgentDraftRecord, PlatformAgentListCursor> {
  ok: true;
  kind: "agent_registry";
  generatedAt: string;
  /** Number of records in this bounded page, not a whole-project count. */
  total: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType;
}

export interface PlatformAgentDraftResponse {
  ok: true;
  kind: "agent_draft";
  generatedAt: string;
  draft: PlatformAgentDraftRecord;
  validation?: PlatformAgentValidationResult;
}

export interface PlatformAgentVoiceModeReadinessCheck {
  ready: boolean;
  modelId: string | null;
  modelKind: import("../../aip_control.js").AipRegisteredModelKind | null;
  displayName: string | null;
  capabilities: import("../../aip_control.js").AipModelCapability[];
  reasonCode?: string;
  message?: string;
}

export interface PlatformAgentVoiceModeReadinessResponse {
  ok: true;
  kind: "agent_voice_mode_readiness";
  generatedAt: string;
  agentId: string;
  ready: boolean;
  checks: {
    omni: PlatformAgentVoiceModeReadinessCheck;
    tts: PlatformAgentVoiceModeReadinessCheck;
  };
}

export type PlatformAgentParameterValueUpdate =
  { type: "string"; value: string } | { type: "objectSet"; value: string };

export interface PlatformAgentTestRunResponse {
  inputImageUrls?: string[];
  ok: true;
  kind: "agent_test_run";
  generatedAt: string;
  runId: string;
  conversationId?: string;
  runMode?: "published" | "test";
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  status: "completed" | "failed" | "incomplete";
  input: string;
  answer: string;
  structuredOutput?: Record<string, unknown>;
  outputValidation?: PlatformAgentOutputValidationResult;
  parameterUpdates?: Record<string, PlatformAgentParameterValueUpdate>;
  mediaOutputs?: import("../../aip_control.js").AipMediaArtifact[];
  toolCalls: Array<{
    name: string;
    permission: "read" | "write";
    ok?: boolean;
    resultSummary: string;
    resultRef?: {
      resultId: string;
      path: string;
      bytes: number;
      sha256: string;
    };
    resultPreview?: unknown;
    error?: string;
  }>;
  trace: PlatformAgentTraceEvent[];
  validation: PlatformAgentValidationResult;
  llm?: PlatformAgentLlmAudit;
  audit: {
    actor: string;
    persisted: boolean;
    variables: number;
    objectSets: number;
  };
}

export type PlatformAgentProviderUsageWindowReason =
  | "requests_per_minute"
  | "tokens_per_minute"
  | "concurrent_requests"
  | "estimated_cost_per_hour"
  | "estimated_cost_per_day"
  | "estimated_cost_per_month"
  | "user_estimated_cost_per_day"
  | "user_estimated_cost_per_month"
  | "team_estimated_cost_per_day"
  | "team_estimated_cost_per_month"
  | "organization_estimated_cost_per_day"
  | "organization_estimated_cost_per_month";

export interface PlatformAgentProviderUsageWindowSnapshot {
  reason: PlatformAgentProviderUsageWindowReason;
  used: number;
  limit: number;
  usageRatio: number;
  windowSeconds: number;
  resetAt?: string;
  resetInSeconds?: number;
}

export interface PlatformAgentProviderUsagePressure {
  status: "idle" | "ok" | "warning" | "critical";
  reasons: PlatformAgentProviderUsageWindowReason[];
  windowCount: number;
  maxUsageRatio: number;
  warningWindows: number;
  criticalWindows: number;
  overLimitWindows: number;
  limitingReason?: PlatformAgentProviderUsageWindowReason;
  limitingResetAt?: string;
  limitingResetInSeconds?: number;
}

export interface PlatformAgentProviderUsageSnapshotResponse {
  ok: true;
  kind: "agent_provider_usage_snapshot";
  generatedAt: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  model: string;
  provider: string;
  windows: PlatformAgentProviderUsageWindowSnapshot[];
  pressure?: PlatformAgentProviderUsagePressure;
}

export interface PlatformAgentProviderUsageAlertRecord {
  alertId: string;
  generatedAt: string;
  reason: PlatformAgentProviderUsageWindowReason;
  used: number;
  limit: number;
  usageRatio: number;
  windowSeconds?: number;
  resetAt?: string;
  namespace: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  organizationId?: string;
  spaceId?: string;
  userId?: string;
  teamId?: string;
  agentId: string;
  runId?: string;
  provider: string;
  model: string;
}

export interface PlatformAgentProviderUsageAlertSummary {
  status: "idle" | "warning" | "critical";
  reasons: PlatformAgentProviderUsageWindowReason[];
  alertCount: number;
  maxUsageRatio: number;
  warningAlerts: number;
  criticalAlerts: number;
  overLimitAlerts: number;
  limitingReason?: PlatformAgentProviderUsageWindowReason;
  limitingResetAt?: string;
  limitingAlertId?: string;
}

export interface PlatformAgentProviderUsageAlertsResponse {
  ok: true;
  kind: "agent_provider_usage_alerts";
  generatedAt: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  total: number;
  summary?: PlatformAgentProviderUsageAlertSummary;
  alerts: PlatformAgentProviderUsageAlertRecord[];
}

export interface PlatformAgentRunResponse {
  inputImageUrls?: string[];
  ok: true;
  kind: "agent_run";
  generatedAt: string;
  runId: string;
  conversationId?: string;
  runMode?: "published" | "test";
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  status: "completed" | "failed" | "incomplete";
  input: string;
  answer: string;
  structuredOutput?: Record<string, unknown>;
  outputValidation?: PlatformAgentOutputValidationResult;
  parameterUpdates?: Record<string, PlatformAgentParameterValueUpdate>;
  mediaOutputs?: import("../../aip_control.js").AipMediaArtifact[];
  toolCalls: PlatformAgentTestRunResponse["toolCalls"];
  trace: PlatformAgentTraceEvent[];
  validation: PlatformAgentValidationResult;
  llm: PlatformAgentLlmAudit;
  feedback?: PlatformAgentRunFeedback;
  sessionLogEvents?: PlatformAgentSessionLogEvent[];
  audit: {
    /** Server-captured publication used by a published run. */
    publishedVersion?: number;
    publishedDigest?: string;
    actor: string;
    persisted: boolean;
    variables: number;
    objectSets: number;
    toolCalls: number;
    resultRefs: string[];
    situationScope?: PlatformAgentSituationScopeAuditEvidence;
  };
  kernel?: PlatformDatasetKernelReadModel;
}

export interface PlatformAgentSituationScopeAuditEvidence {
  schemaVersion: "platform.agent-situation-scope-audit/v1";
  kind: "situation_scope";
  scopeHash: string;
  applicationId: string;
  applicationVersion: number;
  ontologyVersion: string;
  projectId: string;
  actor: string;
  organizationId?: string;
  spaceId?: string;
  membershipDigest: string;
  membershipCount: number;
  membershipsTruncated: boolean;
  memberships: Array<{
    objectSetId: string;
    bindingId?: string;
    membershipVersion: string;
  }>;
  evidenceDigest: string;
  projection: {
    objects: number;
    edges: number;
    propertiesIncluded: number;
    propertiesOmitted: number;
    propertyValuesTruncated: number;
    serializedBytes: number;
    truncated: boolean;
  };
  coverage: {
    requestedAnchors: number;
    acceptedAnchors: number;
    rejectedAnchors: number;
    objects: number;
    edges: number;
  };
  tools: {
    mode: "all_disabled";
    configured: number;
    disabled: number;
  };
  knowledgeSources: {
    mode: "ignored";
  };
  retrievalContexts: {
    mode: "replaced_empty";
  };
  variables: {
    mode: "ignored";
  };
}

export interface PlatformAgentRunRecord extends PlatformAgentRunResponse {
  /** Server-owned execution lineage. Public projections must omit this field. */
  supervisionOwner?: import("./agents_job_runtime.js").PlatformAgentJobRecord["supervisionOwner"];
  createdAt: string;
  historyStatus?: "active" | "deleted";
  historyDeletedAt?: string;
  runtimeSession?: PlatformAgentRuntimeSessionSnapshot;
}

export interface PlatformAgentDeleteResponse {
  ok: true;
  kind: "agent_deleted";
  generatedAt: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  deletedSessions: number;
}

export interface PlatformAgentHarnessAssertionResult {
  id: string;
  passed: boolean;
  message: string;
  expected?: unknown;
  actual?: unknown;
}

export interface PlatformAgentHarnessCaseResult {
  caseId: string;
  title?: string;
  input: string;
  passed: boolean;
  runtimeBudget: {
    source: "case" | "run" | "default";
    budget?: PlatformAgentRuntimeBudget;
  };
  assertions: PlatformAgentHarnessAssertionResult[];
  run: PlatformAgentTestRunResponse;
}

export interface PlatformAgentHarnessRunResponse {
  ok: true;
  kind: "agent_harness_run";
  generatedAt: string;
  harnessRunId: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  status: "passed" | "failed";
  total: number;
  passed: number;
  failed: number;
  assertions?: PlatformAgentHarnessAssertionResult[];
  aggregate?: {
    providerCalls: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  cases: PlatformAgentHarnessCaseResult[];
}

export interface PlatformAgentHarnessRunRecord extends PlatformAgentHarnessRunResponse {
  organizationId?: string;
  spaceId?: string;
  createdAt: string;
  actor: string;
}

export interface PlatformAgentHarnessRunsResponse {
  ok: true;
  kind: "agent_harness_runs";
  generatedAt: string;
  agentId: string;
  total: number;
  runs: PlatformAgentHarnessRunRecord[];
}

export interface PlatformAgentHarnessSuiteRecord {
  organizationId?: string;
  spaceId?: string;
  suiteId: string;
  agentId: string;
  name: string;
  description: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  status: "active" | "archived";
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  version: number;
  aggregateExpect?: PlatformAgentHarnessAggregateExpectation;
  cases: PlatformAgentHarnessCase[];
  schedule?: PlatformAgentHarnessSuiteScheduleRecord;
}

export interface PlatformAgentHarnessSuiteScheduleRecord {
  enabled: boolean;
  intervalSeconds: number;
  nextRunAt: string;
  actor: string;
  priority: number;
  maxAttempts: number;
  variables?: Record<string, unknown>;
  runtimeBudget?: PlatformAgentRuntimeBudget;
  updatedAt: string;
  updatedBy: string;
  lastQueuedAt?: string;
  lastJobId?: string;
  lastResult?: PlatformAgentHarnessSuiteScheduleResult;
  leaseUntil?: string;
  leaseToken?: string;
  leaseWorkerId?: string;
}

export interface PlatformAgentHarnessSuiteScheduleResult {
  jobId: string;
  jobStatus: PlatformAgentJobStatus;
  completedAt: string;
  harnessRunId?: string;
  harnessStatus?: PlatformAgentHarnessRunResponse["status"];
  total?: number;
  passed?: number;
  failed?: number;
  error?: string;
}

export interface PlatformAgentHarnessSuiteScheduleRunResponse {
  ok: true;
  kind: "agent_harness_suite_schedule_run";
  generatedAt: string;
  total: number;
  jobs: PlatformAgentJobRecord[];
}

export interface PlatformAgentHarnessSuiteResponse {
  ok: true;
  kind: "agent_harness_suite";
  generatedAt: string;
  suite: PlatformAgentHarnessSuiteRecord;
}

export interface PlatformAgentHarnessSuitesResponse {
  ok: true;
  kind: "agent_harness_suites";
  generatedAt: string;
  agentId: string;
  total: number;
  suites: PlatformAgentHarnessSuiteRecord[];
}

export interface PlatformAgentRunsResponse {
  ok: true;
  kind: "agent_runs";
  generatedAt: string;
  agentId: string;
  total: number;
  runs: PlatformAgentRunRecord[];
  kernel?: PlatformDatasetKernelReadModel;
  kernelRead?: PlatformExecutionHistoryDatasetKernelReadDiagnostic;
}

export interface PlatformAgentConversationDeleteResponse {
  ok: true;
  kind: "agent_conversation_deleted";
  generatedAt: string;
  agentId: string;
  conversationId: string;
  deletedRunIds: string[];
}

export interface PlatformAgentRunFeedbackResponse {
  ok: true;
  kind: "agent_run_feedback";
  generatedAt: string;
  agentId: string;
  runId: string;
  feedback: PlatformAgentRunFeedback;
  run: PlatformAgentRunRecord;
}

export * from "./agents_job_runtime.js";

/** Run records are authoritative; this store does not publish a second DatasetKernel history. */
export const PLATFORM_AGENT_RUN_HISTORY_STORAGE_CAPABILITIES = {
  storage: "agent_run_record_only",
  datasetKernelHistoryRead: "unavailable"
} as const;
export type PlatformAgentRunHistoryStorageCapabilities = typeof PLATFORM_AGENT_RUN_HISTORY_STORAGE_CAPABILITIES;
