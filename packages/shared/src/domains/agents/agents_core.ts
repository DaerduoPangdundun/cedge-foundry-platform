import type { PlatformSecretActor } from "../../secrets.js";
import type { LogicPublicationSurface } from "../../logic.js";
import type {
  PlatformAgentJobContextCompaction,
  PlatformAgentJobProgressStage,
  PlatformAgentJobRuntimeContinuationWorkItem
} from "./agents_runtime.js";

export type PlatformAgentTypeId = "standard" | "assist";
export type PlatformAgentStatus = "draft" | "published";
export type PlatformAgentVariableKind = "string" | "objectSet";
export type PlatformAgentParameterAccessMode = "READ_ONLY" | "READ_WRITE";
export interface PlatformAgentStringParameterInput {
  type: "string";
  value: string;
}

export interface PlatformAgentObjectSetParameterInput {
  type: "objectSet";
  ontology: string;
  objectSet: Record<string, unknown>;
}

export type PlatformAgentParameterInputValue =
  | PlatformAgentStringParameterInput
  | PlatformAgentObjectSetParameterInput;
export type PlatformAgentResourceType = "runtime-agent";
export type PlatformAgentToolBindingMode = "native" | "sql" | "dsl";
export type PlatformAgentExecutionMode = "tool_loop" | "evidence_first";
export type PlatformAgentToolExecutionPhase = "evidence" | "reasoning";
export type PlatformAgentOutputFieldType = "string" | "number" | "integer" | "boolean" | "string_array";
export type PlatformAgentOutputValidationFailureMode = "incomplete" | "failed";
export const PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME = "agent.search_platform_context";
export type PlatformAgentTraceEventType =
  | "read_instructions"
  | "resume_context"
  | "conversation_compaction"
  | "task_plan"
  | "model_turn"
  | "model_tool_call"
  | "tool_execution"
  | "tool_result"
  | "evidence_pack"
  | "output_validation"
  | "model_answer"
  | "speech_output"
  | "runtime_session"
  | "incomplete_run"
  | "runtime_error";

export interface PlatformAgentProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
}

export interface PlatformAgentResourceScope extends PlatformAgentProjectBinding {
  organizationId?: string;
  spaceId?: string;
  projectBinding: PlatformAgentProjectBinding;
}

export interface PlatformAgentApplicationVariable {
  variableId: string;
  kind: PlatformAgentVariableKind;
  name: string;
  description?: string;
  defaultValue?: unknown;
  llmVisible?: boolean;
  accessMode?: PlatformAgentParameterAccessMode;
  objectTypeId?: string;
  savedObjectSetId?: string;
  objectSetTotal?: number;
  membershipVersion?: string;
  objectSetSavedAt?: string;
}

export interface PlatformAgentToolBinding {
  toolName: string;
  mode?: PlatformAgentToolBindingMode;
  phase?: PlatformAgentToolExecutionPhase;
  required?: boolean;
  description?: string;
  config?: Record<string, unknown>;
}

export interface PlatformAgentTraceEvent {
  id: string;
  type: PlatformAgentTraceEventType;
  createdAt: string;
  title: string;
  status?: "pending" | "completed" | "failed" | "skipped" | "incomplete";
  toolName?: string;
  providerToolName?: string;
  input?: unknown;
  output?: unknown;
  resultRef?: {
    resultId: string;
    path: string;
    bytes: number;
    sha256: string;
  };
  durationMs?: number;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentGovernanceSettings {
  citationsRequired: boolean;
  approvalRequiredForWrites: boolean;
  feedbackEnabled: boolean;
}

export interface PlatformAgentOutputFieldContract {
  name: string;
  type: PlatformAgentOutputFieldType;
  required?: boolean;
  /** Explicit unknown values are JSON null, rather than invented numeric defaults. */
  nullable?: boolean;
  /** An opt-in scalar invariant enforced by the server, including false and zero. */
  constValue?: string | number | boolean;
  description?: string;
  enum?: string[];
  minLength?: number;
  maxLength?: number;
  /** Literal phrases excluded from this string field, matched case-insensitively. */
  excludedPhrases?: string[];
  minItems?: number;
  maxItems?: number;
}

/**
 * Strict, provider-neutral final-answer contract. The model returns one JSON
 * object; the runtime validates it before exposing a rendered answer.
 */
export interface PlatformAgentOutputContract {
  mode: "structured";
  /** Request-scoped answer budget, counted as whitespace-delimited words. */
  maxAnswerWords?: number;
  evidenceProfile?: "cad_boq_measurement_v1";
  fields: PlatformAgentOutputFieldContract[];
  answerField: string;
  displayFields?: string[];
  maxRepairAttempts?: 0 | 1 | 2;
  failureMode?: PlatformAgentOutputValidationFailureMode;
}

export interface PlatformAgentOutputValidationResult {
  maxAnswerWords?: number;
  status: "not_configured" | "valid" | "invalid";
  attempts: number;
  repaired: boolean;
  errors: string[];
}

export interface PlatformAgentPublishFunctionSettings {
  enabled: boolean;
  ontologyId?: string;
  functionName?: string;
  apiName?: string;
  description?: string;
}

export interface PlatformAgentKnowledgeSourceBinding {
  sourceType: "notepad" | "dataset";
  sourceId: string;
  title: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  description?: string;
  content?: string;
}

export interface PlatformAgentRetrievalContextBinding {
  contextId: string;
  sourceType: "long_turn_memory" | "ontology" | "function";
  title: string;
  /** Published Functions context retrieval contract (AipAgentsContextRetrieval). */
  functionId?: string;
  /** Agent application variables explicitly made available to the retrieval Function. */
  applicationVariableIds?: string[];
  mode?: "full_text" | "relevant_chunks";
  ontologyInputMode?: "static" | "variable";
  ontologyRetrievalMode?: "fixed" | "semantic";
  objectTypeId?: string;
  inputVariableId?: string;
  propertyIds?: string[];
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  datasetId?: string;
  collectionName?: string;
  vectorNamespace?: string;
  indexId?: string;
  limit?: number;
  scoreThreshold?: number;
  maxContextChars?: number;
}

export interface PlatformAgentConversationSettings {
  inputPlaceholder?: string;
  suggestedPrompts?: string[];
}

export interface PlatformAgentPublishSettings {
  function: PlatformAgentPublishFunctionSettings;
  conversation?: PlatformAgentConversationSettings;
  knowledgeSources?: PlatformAgentKnowledgeSourceBinding[];
  retrievalContexts?: PlatformAgentRetrievalContextBinding[];
}

export interface PlatformAgentPublishedFunctionSummary {
  functionId: string;
  agentId: string;
  ontologyId: string;
  functionName: string;
  apiName: string;
  description: string;
  version: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  publicationSurfaces?: LogicPublicationSurface[];
  publishedAt: string;
  publishedBy: string;
}

export interface PlatformAgentDraftRecord {
  agentId: string;
  name: string;
  description: string;
  agentType: PlatformAgentTypeId;
  status: PlatformAgentStatus;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  locationPath: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  version: number;
  model: string;
  speechModel?: string;
  temperature: number;
  executionMode?: PlatformAgentExecutionMode;
  outputContract?: PlatformAgentOutputContract;
  instructions: string;
  variables: PlatformAgentApplicationVariable[];
  toolNames: string[];
  toolBindings?: PlatformAgentToolBinding[];
  objectSetIds: string[];
  governance: PlatformAgentGovernanceSettings;
  publishSettings?: PlatformAgentPublishSettings;
  publishedFunction?: PlatformAgentPublishedFunctionSummary;
  publishedAt?: string;
  publishedBy?: string;
}

export interface PlatformAgentCreateRequest {
  organizationId?: string;
  spaceId?: string;
  name?: string;
  description?: string;
  agentType?: PlatformAgentTypeId;
  projectId: string;
  locationPath?: string;
  model?: string;
  executionMode?: PlatformAgentExecutionMode;
  outputContract?: PlatformAgentOutputContract | null;
  speechModel?: string;
  instructions?: string;
  toolBindings?: PlatformAgentToolBinding[];
  actor?: string;
  publishSettings?: PlatformAgentPublishSettings;
}

export interface PlatformAgentDraftUpdateRequest extends PlatformAgentResourceScope {
  name?: string;
  description?: string;
  locationPath?: string;
  actor?: string;
  model?: string;
  executionMode?: PlatformAgentExecutionMode;
  outputContract?: PlatformAgentOutputContract | null;
  speechModel?: string;
  temperature?: number;
  instructions?: string;
  variables?: PlatformAgentApplicationVariable[];
  toolNames?: string[];
  toolBindings?: PlatformAgentToolBinding[];
  objectSetIds?: string[];
  governance?: Partial<PlatformAgentGovernanceSettings>;
  publishSettings?: PlatformAgentPublishSettings;
}

export interface PlatformAgentVoiceModeReadinessRequest extends PlatformAgentResourceScope {
  actor?: string;
  credentialActor?: PlatformSecretActor;
}

export interface PlatformAgentPublishRequest extends PlatformAgentResourceScope {
  actor?: string;
  publishSettings?: PlatformAgentPublishSettings;
}

export interface PlatformAgentRuntimeBudget {
  maxModelTurns?: number;
  maxProviderCalls?: number;
  maxToolCalls?: number;
  maxWallClockMs?: number;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  maxTotalTokens?: number;
  maxEstimatedCostUsd?: number;
}

export interface PlatformAgentRuntimeBudgetPolicy {
  defaultBudget?: PlatformAgentRuntimeBudget;
  maximumBudget?: PlatformAgentRuntimeBudget;
}

export interface PlatformAgentRuntimeBudgetPolicyRecord extends PlatformAgentResourceScope {
  agentId: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  policy: PlatformAgentRuntimeBudgetPolicy;
}

export interface PlatformAgentRuntimeBudgetPolicyUpsertRequest extends PlatformAgentResourceScope {
  actor?: string;
  defaultBudget?: PlatformAgentRuntimeBudget;
  maximumBudget?: PlatformAgentRuntimeBudget;
}

export interface PlatformAgentRuntimeBudgetPolicyResponse extends PlatformAgentResourceScope {
  ok: true;
  kind: "agent_runtime_budget_policy";
  generatedAt: string;
  agentId: string;
  policy: PlatformAgentRuntimeBudgetPolicy;
  record?: PlatformAgentRuntimeBudgetPolicyRecord;
}

export interface PlatformAgentLlmUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface PlatformAgentLlmCost {
  estimatedUsd: number;
  inputUsd?: number;
  outputUsd?: number;
  currency: "USD";
  pricingUnit: "per_million_tokens";
}

export interface PlatformAgentLlmAudit {
  used: boolean;
  dryRun: boolean;
  model: string;
  provider?: string;
  error?: string;
  providerCalls?: number;
  usage?: PlatformAgentLlmUsage;
  cost?: PlatformAgentLlmCost;
}

export type PlatformAgentInteractionMode = "text" | "voice";

export interface PlatformAgentConversationTurn {
  input: string;
  answer: string;
}

export interface PlatformAgentTestRunRequest extends PlatformAgentResourceScope {
  /** Explicit per-run read-tool evidence prerequisites; never inferred from prose. */
  requiredToolResults?: string[];
  input?: string;
  conversationId?: string;
  contentParts?: import("../../aip_control.js").AipChatContentPart[];
  speech?: import("../../aip_control.js").AipSpeechSynthesisRequest;
  interactionMode?: PlatformAgentInteractionMode;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  parameterInputs?: Record<string, PlatformAgentParameterInputValue>;
  /** @deprecated Use parameterInputs for the public Agent application-state contract. */
  variables?: Record<string, unknown>;
  runtimeBudget?: PlatformAgentRuntimeBudget;
  conversationHistory?: PlatformAgentConversationTurn[];
}

export interface PlatformAgentRunRequest extends PlatformAgentResourceScope {
  /** Explicit per-run read-tool evidence prerequisites; never inferred from prose. */
  requiredToolResults?: string[];
  /** Server-owned subset of automatic prerequisites that authorized same-conversation sealed evidence may satisfy. */
  reusableRequiredToolResults?: string[];
  /** Optional strict answer limit (1-10000 whitespace-delimited words). */
  maxAnswerWords?: number;
  input?: string;
  conversationId?: string;
  contentParts?: import("../../aip_control.js").AipChatContentPart[];
  speech?: import("../../aip_control.js").AipSpeechSynthesisRequest;
  interactionMode?: PlatformAgentInteractionMode;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  parameterInputs?: Record<string, PlatformAgentParameterInputValue>;
  /** @deprecated Use parameterInputs for the public Agent application-state contract. */
  variables?: Record<string, unknown>;
  dryRun?: boolean;
  runtimeBudget?: PlatformAgentRuntimeBudget;
  conversationHistory?: PlatformAgentConversationTurn[];
  sessionId?: string;
  runtimeRetrievalContexts?: PlatformAgentRetrievalContextBinding[];
  runtimeRetrievalMode?: "append" | "replace";
  runtimeInstructionMode?: "default" | "session_ephemeral";
  runtimeSessionContext?: string;
  disabledRuntimeToolNames?: string[];
  ignorePublishedKnowledgeSources?: boolean;
  ignorePublishedVariables?: boolean;
  organizationId?: string;
  spaceId?: string;
}

export type PlatformAgentSessionStatus =
  | "active"
  | "closing"
  | "expired"
  | "deleted"
  | "cleanup_failed";

export type PlatformAgentSessionKnowledgeResourceType = "runtime-agent-session";
export type PlatformAgentSessionVectorIsolation = "dataset" | "collection";

export interface PlatformAgentSessionRecord extends PlatformAgentResourceScope {
  sessionId: string;
  agentId: string;
  status: PlatformAgentSessionStatus;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  lastHeartbeatAt: string;
  expiresAt: string;
  deletedAt?: string;
  ttlSeconds: number;
  organizationId?: string;
  spaceId?: string;
  datasetId: string;
  knowledgeResourceId: string;
  knowledgeResourceType: PlatformAgentSessionKnowledgeResourceType;
  indexId: string;
  vectorIsolation: PlatformAgentSessionVectorIsolation;
  vectorCollectionName?: string;
  cleanupLeaseToken?: string;
  cleanupLeaseWorkerId?: string;
  cleanupLeaseUntil?: string;
  cleanupAttempts?: number;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentSessionCreateRequest extends PlatformAgentResourceScope {
  actor?: string;
  ttlSeconds?: number;
  organizationId?: string;
  spaceId?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentSessionHeartbeatRequest extends PlatformAgentResourceScope {
  actor?: string;
  extendTtlSeconds?: number;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformAgentSessionCloseRequest extends PlatformAgentResourceScope {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformAgentSessionGetRequest extends PlatformAgentResourceScope {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformAgentSessionResponse extends PlatformAgentResourceScope {
  ok: true;
  kind: "agent_session";
  generatedAt: string;
  agentId: string;
  session: PlatformAgentSessionRecord;
}

export interface PlatformAgentSessionCleanupRequest {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType;
  limit?: number;
}

export interface PlatformAgentSessionCleanupItem {
  agentId: string;
  sessionId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  datasetId: string;
  previousStatus: PlatformAgentSessionStatus;
  status: PlatformAgentSessionStatus;
  error?: string;
}

export interface PlatformAgentSessionCleanupResponse {
  ok: true;
  kind: "agent_session_cleanup";
  generatedAt: string;
  total: number;
  cleaned: number;
  failed: number;
  sessions: PlatformAgentSessionCleanupItem[];
}

export type PlatformAgentSessionFileStatus =
  | "queued"
  | "skipped"
  | "deleted";

export interface PlatformAgentSessionFileUploadInput {
  fileName: string;
  mimeType?: string;
  contentBase64?: string;
  text?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentSessionFileUploadRequest extends PlatformAgentResourceScope {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
  files: PlatformAgentSessionFileUploadInput[];
  chunkChars?: number;
  overlapChars?: number;
  maxChunksPerRun?: number;
  embed?: boolean;
}

export interface PlatformAgentSessionProjectFileSelection {
  resourceId: string;
  fileId: string;
}

export interface PlatformAgentSessionProjectFilesImportRequest extends PlatformAgentResourceScope {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
  files: PlatformAgentSessionProjectFileSelection[];
  chunkChars?: number;
  overlapChars?: number;
  maxChunksPerRun?: number;
  embed?: boolean;
}

export interface PlatformAgentSessionFilesListRequest extends PlatformAgentResourceScope {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformAgentSessionFileRecord extends PlatformAgentResourceScope {
  /** Native scene for the conversation UI, separate from model text. */
  cadPreview?: Record<string, unknown>;
  /**
   * Durable source identity. The access boundary remains the current session,
   * but a project reference must not be described as a temporary upload.
   */
  sourceOrigin?:
    | { kind: "project_file"; resourceId: string; fileId: string }
    | { kind: "session_upload" };
  sessionId: string;
  agentId: string;
  fileId: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  sha256: string;
  status: PlatformAgentSessionFileStatus;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  organizationId?: string;
  spaceId?: string;
  datasetId: string;
  documentId?: string;
  ingestJobId?: string;
  skippedReason?: string;
  textChars?: number;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentSessionIngestJobSummary {
  jobId: string;
  datasetId: string;
  status: string;
  requestedDocuments: number;
  completedDocuments?: number;
  chunks?: number;
  embedded?: number;
  failedEmbeddings?: number;
  error?: string;
  vectorStore?: {
    status: "not_configured" | "indexed" | "failed";
    collectionName?: string;
    upserted?: number;
    error?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface PlatformAgentSessionIngestJobResponse extends PlatformAgentResourceScope {
  ok: true;
  kind: "agent_session_ingest_job";
  generatedAt: string;
  agentId: string;
  sessionId: string;
  session: PlatformAgentSessionRecord;
  job: PlatformAgentSessionIngestJobSummary;
}

export interface PlatformAgentSessionFilesResponse extends PlatformAgentResourceScope {
  ok: true;
  kind: "agent_session_files";
  generatedAt: string;
  agentId: string;
  sessionId: string;
  session: PlatformAgentSessionRecord;
  files: PlatformAgentSessionFileRecord[];
  total: number;
  queued: number;
  skipped: number;
  job?: PlatformAgentSessionIngestJobSummary;
}

export type PlatformAgentHarnessTraceMetadataExpectation = {
  eventType: PlatformAgentTraceEventType;
  path: string;
} & ({
  equals: unknown;
  contains?: unknown;
} | {
  equals?: unknown;
  contains: unknown;
});

export type PlatformAgentHarnessProgressMetadataExpectation = {
  message?: string;
  stage?: PlatformAgentJobProgressStage;
  path: string;
} & ({
  equals: unknown;
  contains?: unknown;
} | {
  equals?: unknown;
  contains: unknown;
});

export interface PlatformAgentHarnessRuntimeContinuationExpectation {
  consumed?: boolean;
  dispatchKind?: "model_turn" | "tool_batch" | "tool_call" | "none" | "unknown";
  workItems?: PlatformAgentJobRuntimeContinuationWorkItem[];
}

export interface PlatformAgentHarnessResumeRecoveryExpectation {
  status?: PlatformAgentResumeSafetyStatus;
  recommendedAction?: PlatformAgentResumeRecoveryAction;
  reasons?: PlatformAgentResumeRecoveryReason[];
}

export type PlatformAgentContextCompactionReadinessReason =
  | "ready"
  | "missing"
  | "not_compacted"
  | "unsupported_version"
  | "missing_summary"
  | "reference_only_store";

export interface PlatformAgentContextCompactionReadiness {
  present: boolean;
  usable: boolean;
  modelRenderable: boolean;
  storeBacked: boolean;
  referenceOnly: boolean;
  reason: PlatformAgentContextCompactionReadinessReason;
}

export const SUPPORTED_PLATFORM_AGENT_CONTEXT_COMPACTION_VERSION = 1;

export function isUsablePlatformAgentContextCompaction(
  compaction: PlatformAgentJobContextCompaction | undefined | null
): compaction is PlatformAgentJobContextCompaction & {
  summary: NonNullable<PlatformAgentJobContextCompaction["summary"]>;
} {
  return Boolean(
    compaction?.status === "compacted" &&
    compaction.version === SUPPORTED_PLATFORM_AGENT_CONTEXT_COMPACTION_VERSION &&
    compaction.summary
  );
}

export function platformAgentContextCompactionReadiness(
  compaction: PlatformAgentJobContextCompaction | undefined | null
): PlatformAgentContextCompactionReadiness {
  const present = Boolean(compaction);
  const storeBacked = Boolean(compaction?.storeRef);
  const hasSummary = Boolean(compaction?.summary);
  const usable = isUsablePlatformAgentContextCompaction(compaction);
  return {
    present,
    usable,
    modelRenderable: usable,
    storeBacked,
    referenceOnly: Boolean(compaction?.status === "compacted" && storeBacked && !hasSummary),
    reason: platformAgentContextCompactionReadinessReason(compaction)
  };
}

function platformAgentContextCompactionReadinessReason(
  compaction: PlatformAgentJobContextCompaction | undefined | null
): PlatformAgentContextCompactionReadinessReason {
  if (!compaction) return "missing";
  if (compaction.status !== "compacted") return "not_compacted";
  if (compaction.version !== SUPPORTED_PLATFORM_AGENT_CONTEXT_COMPACTION_VERSION) return "unsupported_version";
  if (!compaction.summary) return compaction.storeRef ? "reference_only_store" : "missing_summary";
  return "ready";
}

export type PlatformAgentResumeRecoveryReason =
  | "missing_diagnostic_payload"
  | "snapshot_required"
  | "replay_gap"
  | "event_history_capped"
  | "after_event_missing"
  | "resume_retry_not_allowed"
  | "failed_plan_nodes"
  | "blocked_plan_nodes"
  | "compaction_missing"
  | "compaction_unusable"
  | "compaction_not_model_renderable"
  | "compaction_reference_only"
  | `compaction_${PlatformAgentContextCompactionReadinessReason}`
  | "cursor_missing";

export type PlatformAgentResumeSafetyStatus = "ok" | "warning" | "critical";

export interface PlatformAgentResumeSafety {
  status: PlatformAgentResumeSafetyStatus;
  reasons: PlatformAgentResumeRecoveryReason[];
}

export type PlatformAgentResumeRecoveryAction =
  | "continue_from_cursor"
  | "refresh_snapshot"
  | "refresh_progress"
  | "inspect_payload";

export interface PlatformAgentResumeRecoverySignals {
  diagnosticPayloadPresent: boolean;
  snapshotRequired?: boolean;
  replayGap?: boolean;
  eventHistoryCapped?: boolean;
  afterEventIdFound?: boolean;
  progressPresent?: boolean;
  cursorPresent?: boolean;
  resumeRetryable?: boolean;
  failedPlanNodeCount?: number;
  blockedPlanNodeCount?: number;
  contextCompactionReadiness?: PlatformAgentContextCompactionReadiness;
}

export interface PlatformAgentResumeRecoveryPolicy {
  safety: PlatformAgentResumeSafety;
  recommendedAction: PlatformAgentResumeRecoveryAction;
}

export function platformAgentResumeRecoveryPolicy(
  signals: PlatformAgentResumeRecoverySignals
): PlatformAgentResumeRecoveryPolicy {
  const safety = platformAgentResumeSafety(signals);
  return {
    safety,
    recommendedAction: platformAgentResumeRecoveryAction(safety)
  };
}

export function platformAgentResumeSafety(
  signals: PlatformAgentResumeRecoverySignals
): PlatformAgentResumeSafety {
  if (!signals.diagnosticPayloadPresent) {
    return { status: "warning", reasons: ["missing_diagnostic_payload"] };
  }
  const reasons: PlatformAgentResumeRecoveryReason[] = [];
  if (signals.snapshotRequired) reasons.push("snapshot_required");
  if (signals.replayGap) reasons.push("replay_gap");
  if (signals.eventHistoryCapped) reasons.push("event_history_capped");
  if (signals.afterEventIdFound === false) reasons.push("after_event_missing");
  if (signals.resumeRetryable === false) reasons.push("resume_retry_not_allowed");
  if ((signals.failedPlanNodeCount ?? 0) > 0) reasons.push("failed_plan_nodes");
  if ((signals.blockedPlanNodeCount ?? 0) > 0) reasons.push("blocked_plan_nodes");
  const compactionReadiness = signals.contextCompactionReadiness;
  if (compactionReadiness?.present === false) reasons.push("compaction_missing");
  if (compactionReadiness?.usable === false) reasons.push("compaction_unusable");
  if (compactionReadiness?.modelRenderable === false) reasons.push("compaction_not_model_renderable");
  if (compactionReadiness?.referenceOnly === true) reasons.push("compaction_reference_only");
  if (compactionReadiness?.reason && compactionReadiness.reason !== "ready") {
    reasons.push(`compaction_${compactionReadiness.reason}`);
  }
  if (!signals.cursorPresent && signals.progressPresent) reasons.push("cursor_missing");
  if (platformAgentResumeRecoveryReasonsAreCritical(reasons)) {
    return { status: "critical", reasons };
  }
  if (reasons.length) return { status: "warning", reasons };
  return { status: "ok", reasons: [] };
}

export function platformAgentResumeRecoveryAction(
  safety: PlatformAgentResumeSafety
): PlatformAgentResumeRecoveryAction {
  if (safety.reasons.includes("missing_diagnostic_payload")) return "inspect_payload";
  if (platformAgentResumeRecoveryReasonsAreCritical(safety.reasons)) {
    return "inspect_payload";
  }
  if (
    safety.reasons.includes("snapshot_required") ||
    safety.reasons.includes("replay_gap") ||
    safety.reasons.includes("after_event_missing") ||
    safety.reasons.includes("event_history_capped") ||
    safety.reasons.includes("compaction_missing") ||
    safety.reasons.includes("compaction_unusable") ||
    safety.reasons.includes("compaction_not_compacted") ||
    safety.reasons.includes("compaction_reference_only") ||
    safety.reasons.includes("compaction_reference_only_store")
  ) {
    return "refresh_snapshot";
  }
  if (safety.reasons.includes("cursor_missing") || safety.reasons.includes("blocked_plan_nodes")) {
    return "refresh_progress";
  }
  return "continue_from_cursor";
}

function platformAgentResumeRecoveryReasonsAreCritical(
  reasons: PlatformAgentResumeRecoveryReason[]
): boolean {
  return reasons.includes("resume_retry_not_allowed") ||
    reasons.includes("failed_plan_nodes") ||
    reasons.includes("compaction_unsupported_version") ||
    reasons.includes("compaction_missing_summary") ||
    (reasons.includes("compaction_not_model_renderable") &&
      !reasons.includes("compaction_reference_only_store") &&
      !reasons.includes("compaction_not_compacted") &&
      !reasons.includes("compaction_missing"));
}
