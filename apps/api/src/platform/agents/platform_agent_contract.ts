import type { ChatCompletionOptions, ChatMessage, ChatCompletionUsage } from "#agent";
import type { AipRegisteredModelPricing, AipRegisteredModelRateLimits } from "#shared";
import type {
  PlatformAgentCreateRequest,
  PlatformAgentConversationDeleteResponse,
  PlatformAgentDraftRecord,
  PlatformAgentDraftResponse,
  PlatformAgentDeleteResponse,
  PlatformAgentDraftUpdateRequest,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessRunRequest,
  PlatformAgentHarnessRunResponse,
  PlatformAgentHarnessRunsResponse,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentHarnessSuiteResponse,
  PlatformAgentHarnessSuiteScheduleRunResponse,
  PlatformAgentHarnessSuitesResponse,
  PlatformAgentHarnessSuiteUpsertRequest,
  PlatformAgentJobCancelRequest,
  PlatformAgentJobEnqueueRequest,
  PlatformAgentJobExecutionResponse,
  PlatformAgentJobProgress,
  PlatformAgentJobProgressEvent,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentJobResponse,
  PlatformAgentJobsResponse,
  PlatformAgentListResponse,
  PlatformAgentListCursor,
  PlatformAgentJobListCursor,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentProviderUsageWindowSnapshot,
  PlatformAgentPublishedAppResponse,
  PlatformAgentPublishedAppsResponse,
  PlatformAgentPublishRequest,
  PlatformAgentRuntimeBudgetPolicy,
  PlatformAgentRuntimeBudgetPolicyResponse,
  PlatformAgentRuntimeBudgetPolicyUpsertRequest,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentRuntimeSessionResponse,
  PlatformAgentRunFeedbackRequest,
  PlatformAgentRunFeedbackResponse,
  PlatformAgentRunnerHandoffRecordRequest,
  PlatformAgentRunJobEnqueueRequest,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentRunsResponse,
  PlatformAgentSessionLogEvent,
  PlatformAgentSessionCleanupRequest,
  PlatformAgentSessionCleanupResponse,
  PlatformAgentSessionCloseRequest,
  PlatformAgentSessionCreateRequest,
  PlatformAgentSessionFilesListRequest,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionFileUploadRequest,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionHeartbeatRequest,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionProjectFilesImportRequest,
  PlatformAgentSessionResponse,
  PlatformAgentLlmCost,
  PlatformAgentLlmUsage,
  PlatformAgentToolBinding,
  PlatformAgentTestRunRequest,
  PlatformAgentTestRunResponse,
  PlatformAgentVoiceModeReadinessRequest,
  PlatformAgentVoiceModeReadinessResponse
} from "#shared/agents";
import type {
  LogicFunctionDefinition,
  LogicFunctionId,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicPublicationSurface,
  LogicRegistryResponse
} from "#shared/logic";

export type { PlatformAgentProviderUsageWindowSnapshot } from "#shared/agents";
export { PlatformAgentError } from "./models/platform_agent_error.js";
export {
  agentJobPublishedSnapshot,
  agentPublicationDigest,
  agentPublicationPin,
  assertAgentPublicationPin
} from "./registry/platform_agent_publication.js";

/** Server-side binary upload input; never serialized into the public JSON contract. */
export interface PlatformAgentSessionFileBufferUploadInput {
  fileName: string;
  mimeType?: string;
  content: Buffer;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentSessionFileBufferUploadRequest
  extends Omit<PlatformAgentSessionFileUploadRequest, "files"> {
  files: PlatformAgentSessionFileBufferUploadInput[];
}

import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal,
  PlatformObjectService,
  PlatformProjectService,
  PlatformToolService,
  PlatformActionService,
  PlatformLogicService,
  PlatformMemoryService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type {
  PlatformAgentContextCompactionPolicy,
  PlatformAgentContextCompactionStore
} from "./context/platform_agent_context_compaction.js";
import type { PlatformAgentAwarenessProvider } from "./awareness/platform_agent_awareness_context.js";
import type { PlatformAgentRuntimeHooks } from "./runtime/platform_agent_runtime_types.js";
import type {
  PlatformAgentRuntimeProfileFactory,
  PlatformAgentRuntimeProfileRegistry
} from "./runtime/platform_agent_runtime_profile.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformModelResourceRegistryService } from "../model-resources/platform_model_resource_registry.js";
import type { PlatformProjectAccessOptions } from "../projects/platform_project_contract.js";

export interface PlatformAgentProjectResourceFilters extends PlatformTenantScope {
  conversationId?: string;
  jobStatus?: import("#shared/agents").PlatformAgentJobStatus;
  actor?: string;
  actorGroups?: string[];
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  cursor?: PlatformAgentListCursor;
  jobCursor?: PlatformAgentJobListCursor;
  unrestricted?: boolean;
  elevation?: PlatformProjectAccessOptions["elevation"];
}

export interface PlatformAgentJobClaimFilters extends PlatformAgentProjectResourceFilters {
  /** Internal exact assignment claim; cannot consume another queued job. */
  jobId?: string;
  excludeProjectIds?: string[];
  preferRuntimeContinuations?: boolean;
  preferRuntimeDynamicSubplans?: boolean;
}

export interface PlatformAgentOperationContext {
  /** Server-owned role of a durable goal assignment; never read from public run JSON. */
  supervisionRole?: "planner" | "worker" | "reviewer";
  supervisionOwner?: PlatformAgentJobRecord["supervisionOwner"];
  /** Internal fixed-version guard; never accepted from a public run body. */
  expectedPublishedVersion?: number;
  /** Trusted persisted publication only; never accepted from public run input. */
  publishedSnapshot?: PlatformAgentDraftRecord;
  expectedPublishedDigest?: string;
  objects?: PlatformObjectService;
  tools?: PlatformToolService;
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  /** Complete server-verified run principal; never accepted from Agent input. */
  principal?: PlatformObjectSetPrincipal;
  /** Native job admission ceiling; null marks a legacy job without trustworthy model admission. */
  modelPrincipal?: PlatformObjectSetPrincipal | null;
  /** Live transport credential resolver. Never persisted into a job or accepted as public JSON. */
  modelAccess?: import("../../aip_control/aip_control.js").AipModelAccessContext;
  /** Tenant/project access produced from the same authenticated session. */
  objectAccess?: PlatformObjectSetAccessRequest;
  /** Project authority produced by a verified route or a registered background boundary. */
  projectAccess?: PlatformProjectAccessOptions;
}

export type PlatformAgentObjectSecurityPrincipalResolver = (
  actor: string,
  tenant: PlatformTenantScope
) => Promise<PlatformObjectSetPrincipal | null>;

export type PlatformAgentProviderUsageDecisionReason =
  | "user_scope_required"
  | "team_scope_required"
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

export interface PlatformAgentProviderUsageDecision {
  allowed: boolean;
  reason?: PlatformAgentProviderUsageDecisionReason;
  used?: number;
  limit?: number;
  windowSeconds?: number;
  usageRatio?: number;
  resetAt?: string;
  resetInSeconds?: number;
}

export interface PlatformAgentProviderUsageScope {
  namespace: string;
  projectId: string;
  resourceId: string;
  resourceType: string;
  organizationId?: string;
  spaceId?: string;
  userId?: string;
  teamId?: string;
  agentId: string;
  runId?: string;
  provider: string;
  model: string;
  rateLimits?: AipRegisteredModelRateLimits;
}

export interface PlatformAgentProviderUsageLedger {
  reserveProviderCall(scope: PlatformAgentProviderUsageScope): Promise<PlatformAgentProviderUsageDecision>;
  recordProviderUsage(
    scope: PlatformAgentProviderUsageScope & {
      usage?: PlatformAgentLlmUsage;
      cost?: PlatformAgentLlmCost;
    }
  ): Promise<PlatformAgentProviderUsageDecision>;
  releaseProviderCall?(scope: PlatformAgentProviderUsageScope): Promise<void>;
  getProviderUsageSnapshot?(scope: PlatformAgentProviderUsageScope): Promise<{
    generatedAt: string;
    windows: PlatformAgentProviderUsageWindowSnapshot[];
  }>;
}

export interface PlatformAgentProviderUsageAlert {
  generatedAt: string;
  reason: PlatformAgentProviderUsageWindowSnapshot["reason"];
  used: number;
  limit: number;
  usageRatio: number;
  windowSeconds?: number;
  resetAt?: string;
  scope: Pick<
    PlatformAgentProviderUsageScope,
    | "namespace"
    | "projectId"
    | "resourceId"
    | "resourceType"
    | "organizationId"
    | "spaceId"
    | "userId"
    | "teamId"
    | "agentId"
    | "runId"
    | "provider"
    | "model"
  >;
}

export interface PlatformAgentProviderUsageAlertPublisher {
  publish(alert: PlatformAgentProviderUsageAlert): Promise<void> | void;
}

export interface PlatformAgentJobProgressPublication {
  job: PlatformAgentJobRecord;
  progress: PlatformAgentJobProgress;
  latestEvent?: PlatformAgentJobProgressEvent;
  terminal: boolean;
}

export interface PlatformAgentJobProgressSubscriptionFilters extends PlatformAgentProjectResourceFilters {
  agentId?: string;
  jobId?: string;
}

export interface PlatformAgentJobProgressFanoutMetrics {
  publishCalls: number;
  handlerDeliveries: number;
  handlerFailures: number;
  jobSubscribers: number;
  scopeSubscribers: number;
  totalSubscribers: number;
  lastPublishedAt?: string;
  lastPublishedJobId?: string;
  lastHandlerFailureAt?: string;
}

export interface PlatformAgentJobProgressPublisher {
  publish(publication: PlatformAgentJobProgressPublication): Promise<void> | void;
}

export interface PlatformAgentJobProgressSubscription {
  unsubscribe(): void;
}

export type PlatformAgentJobProgressHandler = (
  publication: PlatformAgentJobProgressPublication
) => Promise<void> | void;

export interface PlatformAgentJobProgressSubscriber {
  subscribe(
    jobId: string,
    handler: PlatformAgentJobProgressHandler,
    filters?: PlatformAgentJobProgressSubscriptionFilters
  ): PlatformAgentJobProgressSubscription;
  subscribeScope?(
    filters: PlatformAgentJobProgressSubscriptionFilters,
    handler: PlatformAgentJobProgressHandler
  ): PlatformAgentJobProgressSubscription;
}

export interface PlatformAgentRuntimeDynamicNodeClaimResponse {
  job: PlatformAgentJobRecord;
  claimedWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  lease?: {
    workerId: string;
    leaseToken: string;
    leaseUntil: string;
    claimedAt: string;
  };
}

export interface PlatformAgentSessionFileTextExtraction {
  cadPreview?: Record<string, unknown>;
  format: "docx" | "odt" | "pdf" | "pptx" | "rtf" | "xlsx" | "dwg" | "dxf";
  textPreview: string;
  previewBytes: number;
  truncated: boolean;
  quality?: "readable" | "limited" | "unreadable";
  parser?: string;
  pages?: number;
  itemCount?: number;
  tableCount?: number;
  tableRowCount?: number;
  derivedTableCount?: number;
  derivedColumnCount?: number;
  notes?: string[];
}

export interface PlatformAgentSessionFileTextExtractionInput {
  fileName: string;
  mimeType?: string;
  content: Buffer;
  maxBytes: number;
}

export type PlatformAgentSessionFileTextExtractor = (
  input: PlatformAgentSessionFileTextExtractionInput
) => Promise<PlatformAgentSessionFileTextExtraction | undefined> | PlatformAgentSessionFileTextExtraction | undefined;

export interface PlatformAgentStudioService {
  supervision?: import("../agent-supervision/platform_agent_supervision.js").AgentSupervisionService;
  /** Attaches the authoritative identity resolver before background workers start. */
  attachObjectSecurityPrincipalResolver?(resolver: PlatformAgentObjectSecurityPrincipalResolver): void;
  list(limit: number, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentListResponse>;
  listPublishedApps(
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentPublishedAppsResponse>;
  getPublishedApp(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentPublishedAppResponse>;
  listPublishedFunctions?(limit: number, filters?: PlatformAgentProjectResourceFilters): Promise<LogicRegistryResponse>;
  getPublishedFunction?(
    functionId: LogicFunctionId,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<LogicFunctionDefinition | null>;
  updatePublishedFunctionPublicationSurfaces?(
    functionId: LogicFunctionId,
    surfaces: LogicPublicationSurface[],
    options?: { actor?: string; filters?: PlatformAgentProjectResourceFilters }
  ): Promise<LogicFunctionDefinition>;
  runPublishedFunction?(
    functionId: LogicFunctionId,
    request: LogicFunctionRunRequest,
    context?: PlatformAgentOperationContext
  ): Promise<LogicFunctionRunResponse>;
  createSession?(agentId: string, request: PlatformAgentSessionCreateRequest): Promise<PlatformAgentSessionResponse>;
  getSession?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionGetRequest
  ): Promise<PlatformAgentSessionResponse>;
  heartbeatSession?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionHeartbeatRequest
  ): Promise<PlatformAgentSessionResponse>;
  closeSession?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionCloseRequest
  ): Promise<PlatformAgentSessionResponse>;
  cleanupSessions?(request: PlatformAgentSessionCleanupRequest): Promise<PlatformAgentSessionCleanupResponse>;
  uploadSessionFiles?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionFileUploadRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  uploadSessionFilesBinary?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionFileBufferUploadRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  importSessionProjectFiles?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionProjectFilesImportRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  listSessionFiles?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionFilesListRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  previewSessionCad?(
    agentId: string, sessionId: string, fileId: string,
    request: PlatformAgentSessionGetRequest,
    tools?: PlatformToolService, signal?: AbortSignal
  ): Promise<import("#shared").ToolRunResponse>;
  getSessionIngestJob?(
    agentId: string,
    sessionId: string,
    jobId: string,
    request: PlatformAgentSessionGetRequest
  ): Promise<PlatformAgentSessionIngestJobResponse>;
  runSession?(
    agentId: string,
    sessionId: string,
    request: PlatformAgentRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: { runtime?: PlatformAgentRuntimeHooks }
  ): Promise<PlatformAgentRunResponse | PlatformAgentTestRunResponse>;
  listRuns(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentRunsResponse>;
  getRun?(
    agentId: string,
    runId: string,
    filters?: PlatformAgentProjectResourceFilters,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentRunsResponse["runs"][number] | null>;
  getRuntimeSession?(
    agentId: string,
    runId: string,
    filters?: PlatformAgentProjectResourceFilters,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentRuntimeSessionResponse>;
  deleteTestRun?(
    agentId: string,
    runId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<{
    ok: true;
    kind: "agent_test_run_deleted";
    generatedAt: string;
    agentId: string;
    runId: string;
  }>;
  deleteConversation?(
    agentId: string,
    conversationId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentConversationDeleteResponse>;
  listSessionLogEvents?(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters,
    options?: { sessionRid?: string },
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentSessionLogEvent[]>;
  listHarnessRuns(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessRunsResponse>;
  getHarnessRun(
    agentId: string,
    harnessRunId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessRunRecord | null>;
  listHarnessSuites(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessSuitesResponse>;
  getHarnessSuite(
    agentId: string,
    suiteId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessSuiteRecord | null>;
  upsertHarnessSuite(
    agentId: string,
    request: PlatformAgentHarnessSuiteUpsertRequest
  ): Promise<PlatformAgentHarnessSuiteResponse>;
  runHarnessSuite(
    agentId: string,
    suiteId: string,
    request: Omit<PlatformAgentHarnessRunRequest, "cases">,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentHarnessRunResponse>;
  enqueueHarnessSuiteJob(
    agentId: string,
    suiteId: string,
    request: PlatformAgentJobEnqueueRequest
  ): Promise<PlatformAgentJobResponse>;
  enqueueRunJob(agentId: string, request: PlatformAgentRunJobEnqueueRequest, context?: PlatformAgentOperationContext): Promise<PlatformAgentJobResponse>;
  readJobResult?(agentId: string, jobId: string, filters: PlatformAgentProjectResourceFilters, context: PlatformAgentOperationContext): Promise<{runId: string; status: string; answer: string; structuredOutput?: unknown}>;
  recoverFailedRunJob?(agentId: string, jobId: string, request: PlatformAgentRunJobEnqueueRequest & {
    expectedUpdatedAt: string; totalAttemptLimit: number;
  },context?:PlatformAgentOperationContext): Promise<PlatformAgentJobResponse>;
  enqueueDueHarnessSuiteJobs?(
    limit: number,
    now?: string,
    filters?: PlatformAgentProjectResourceFilters,
    options?: { workerId?: string; leaseMs?: number }
  ): Promise<PlatformAgentHarnessSuiteScheduleRunResponse>;
  listJobs(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentJobsResponse>;
  listRuntimeDynamicNodeQueueItems?(
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRuntimeDynamicNodeQueueResponse>;
  getJobByEnqueueKey?(
    agentId: string, key: string, filters?: PlatformAgentProjectResourceFilters, publication?: import("#shared/agents").PlatformAgentPublicationPin,context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentJobRecord | null>;
  getJob(
    agentId: string,
    jobId: string,
    filters?: PlatformAgentProjectResourceFilters,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentJobRecord | null>;
  getProviderUsageSnapshot?(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters,
    actor?: { userId?: string; organizationId?: string; teamId?: string }
  ): Promise<PlatformAgentProviderUsageSnapshotResponse>;
  listProviderUsageAlerts?(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentProviderUsageAlertsResponse>;
  getRuntimeBudgetPolicy?(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRuntimeBudgetPolicyResponse>;
  upsertRuntimeBudgetPolicy?(
    agentId: string,
    request: PlatformAgentRuntimeBudgetPolicyUpsertRequest
  ): Promise<PlatformAgentRuntimeBudgetPolicyResponse>;
  subscribeJobProgress?(
    agentId: string,
    jobId: string,
    filters: PlatformAgentProjectResourceFilters | undefined,
    handler: PlatformAgentJobProgressHandler,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentJobProgressSubscription | null>;
  subscribeJobProgressScope?(
    filters: PlatformAgentJobProgressSubscriptionFilters,
    handler: PlatformAgentJobProgressHandler,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentJobProgressSubscription | null>;
  getProgressFanoutMetrics?(): PlatformAgentJobProgressFanoutMetrics;
  recordJobRunnerHandoff?(
    agentId: string,
    jobId: string,
    request: PlatformAgentRunnerHandoffRecordRequest,
    context?:PlatformAgentOperationContext
  ): Promise<PlatformAgentJobResponse>;
  cancelJob(agentId: string, jobId: string, request: PlatformAgentJobCancelRequest,context?:PlatformAgentOperationContext): Promise<PlatformAgentJobResponse>;
  executeNextJob(
    workerId: string,
    leaseMs: number,
    filters?: PlatformAgentJobClaimFilters,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentJobExecutionResponse>;
  claimNextRuntimeDynamicNodes?(
    workerId: string,
    leaseMs: number,
    filters?: PlatformAgentJobClaimFilters
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResponse | null>;
  create(
    request: PlatformAgentCreateRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentDraftResponse>;
  get(agentId: string, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentDraftRecord | null>;
  getVoiceModeReadiness?(
    agentId: string,
    request: PlatformAgentVoiceModeReadinessRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentVoiceModeReadinessResponse>;
  update(
    agentId: string,
    request: PlatformAgentDraftUpdateRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentDraftResponse>;
  deleteAgent?(
    agentId: string,
    request: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDeleteResponse>;
  publish(
    agentId: string,
    request: PlatformAgentPublishRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentDraftResponse>;
  testRun(
    agentId: string,
    request: PlatformAgentTestRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: { runtime?: PlatformAgentRuntimeHooks }
  ): Promise<PlatformAgentTestRunResponse>;
  runHarness(
    agentId: string,
    request: PlatformAgentHarnessRunRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentHarnessRunResponse>;
  run(
    agentId: string,
    request: PlatformAgentRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: { runtime?: PlatformAgentRuntimeHooks }
  ): Promise<PlatformAgentRunResponse>;
  submitRunFeedback(
    agentId: string,
    runId: string,
    request: PlatformAgentRunFeedbackRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentRunFeedbackResponse>;
}

export interface PlatformAgentStudioServiceOptions {
  /** Disable explicit Goal supervision without enabling legacy queued-job dispatch. */
  supervisionEnabled?: boolean;
  readBusinessSituation?: import("../agent-supervision/platform_agent_supervision.js").AgentBusinessSituationReader;
  cadSituationSource?: ReturnType<typeof import("../cad/cad_situation_source.js").createCadSituationSource>;
  situationEvidenceSources?: import("../agent-supervision/platform_agent_supervision.js").SituationEvidenceSources;
  resolveModelAuthorityCredential?: import("./jobs/platform_agent_job_model_authority.js").AgentModelCredentialResolver;
  /** Host-only proposal preparation; carries no approval or execution capability. */
  situationResponsePreparation?: import("../../actions/proposals/action_response_preparation_contract.js").ActionResponsePreparationPort;
  situationImpactReader?:import("../agent-supervision/platform_agent_supervision.js").SituationImpactReadPort;
  runtimeId: string;
  appRoot?: string;
  chatFactory?: (config: Record<string, unknown> & { temperature?: number }) => {
    complete?(messages: ChatMessage[]): Promise<string>;
    completeWithTools(
      messages: ChatMessage[],
      options?: ChatCompletionOptions
    ): Promise<{
      content: string;
      finishReason?: string;
      usage?: ChatCompletionUsage;
      toolCalls: Array<{
        id: string;
        name: string;
        arguments: Record<string, unknown>;
        rawArguments?: string;
      }>;
    }>;
  };
  defaultProjectId?: string;
  defaultModel?: string;
  modelPricing?: Record<string, AipRegisteredModelPricing>;
  modelRateLimits?: Record<string, AipRegisteredModelRateLimits>;
  contextCompactionStore?: PlatformAgentContextCompactionStore;
  contextCompactionPolicy?: Partial<PlatformAgentContextCompactionPolicy>;
  contextCompactionInlineMaxBytes?: number;
  providerUsageLedger?: PlatformAgentProviderUsageLedger;
  providerUsageAlertPublisher?: PlatformAgentProviderUsageAlertPublisher;
  providerUsageAlertThresholdRatio?: number;
  awareness?: PlatformAgentAwarenessProvider;
  runtimeBudgetPolicy?: PlatformAgentRuntimeBudgetPolicy;
  runtimeProfile?: PlatformAgentRuntimeProfileFactory;
  runtimeProfileRegistry?: PlatformAgentRuntimeProfileRegistry;
  jobProgressPublisher?: PlatformAgentJobProgressPublisher;
  jobProgressSubscriber?: PlatformAgentJobProgressSubscriber;
  agentPlanMaxParallelNodes?: number;
  sessionNow?: () => Date;
  sessionBlobStore?: PlatformBlobStore;
  sessionFileTextExtractor?: PlatformAgentSessionFileTextExtractor;
  resolveDefaultModel?: (tenant?: PlatformTenantScope) => Promise<string | null>;
  toolNames?: string[];
  toolBindings?: PlatformAgentToolBinding[];
  objects?: PlatformObjectService;
  tools?: PlatformToolService;
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  memory?: PlatformMemoryService;
  modelResources?: PlatformModelResourceRegistryService;
  projects?: PlatformProjectService;
  resolveObjectSecurityPrincipal?: PlatformAgentObjectSecurityPrincipalResolver;
  dataConnectionStreamKernel?: import("../../data_connection/streaming/stream_kernel.js").DataConnectionStreamKernel;
}
