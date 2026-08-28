import type {
  PlatformAgentContextCompactionReadinessReason,
  PlatformAgentHarnessProgressMetadataExpectation,
  PlatformAgentHarnessTraceMetadataExpectation,
  PlatformAgentResourceScope,
  PlatformAgentRuntimeBudget,
  PlatformAgentHarnessResumeRecoveryExpectation,
  PlatformAgentHarnessRuntimeContinuationExpectation,
  PlatformAgentContextCompactionReadiness,
  PlatformAgentTraceEventType,
  PlatformAgentResumeRecoveryPolicy
} from "./agents_core.js";
import type {
  PlatformAgentJobContextCompaction,
  PlatformAgentJobProgress,
  PlatformAgentJobRuntimeContinuationDispatch,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentRuntimeDynamicNodeQueueHealthReason,
  PlatformAgentRuntimeDynamicNodeQueueHealthStatus,
  PlatformAgentRuntimeDynamicNodeQueueItem,
  PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority,
  PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary
} from "./agents_runtime.js";

export interface PlatformAgentHarnessContextCompactionExpectation {
  status?: PlatformAgentJobContextCompaction["status"];
  version?: number;
  usable?: boolean;
  modelRenderable?: boolean;
  storeBacked?: boolean;
  referenceOnly?: boolean;
  readinessReason?: PlatformAgentContextCompactionReadinessReason;
  consumedByAttempt?: number;
  consumedDispatchKind?: PlatformAgentJobRuntimeContinuationDispatch["kind"];
  consumedWorkItems?: PlatformAgentJobRuntimeContinuationWorkItem[];
  storeRefKind?: NonNullable<PlatformAgentJobContextCompaction["storeRef"]>["kind"];
  resumeNodeId?: string;
  retryable?: boolean;
  draftVersion?: number;
  completedNodeIds?: string[];
  pendingNodeIds?: string[];
  failedNodeIds?: string[];
  runningNodeIds?: string[];
  reusedCheckpointNodeIds?: string[];
  sourceEventCount?: number;
  retainedEventCount?: number;
  maxEvents?: number;
  maxEvidenceRefs?: number;
}

export interface PlatformAgentHarnessRuntimeDynamicSubplanExpectation {
  dynamicNodeIds?: string[];
  modelTurnNodeIds?: string[];
  toolBatchNodeIds?: string[];
  toolCallNodeIds?: string[];
  runnableNodeIds?: string[];
  readyNodeIds?: string[];
  waitingNodeIds?: string[];
  blockedNodeIds?: string[];
  runningNodeIds?: string[];
  completedNodeIds?: string[];
  failedNodeIds?: string[];
  latestMergeNodeIds?: string[];
  latestClaimNodeIds?: string[];
}

export interface PlatformAgentHarnessRuntimeDynamicNodeQueueExpectation {
  itemCount?: number;
  terminalItems?: number;
  completedItems?: number;
  failedItems?: number;
  canceledItems?: number;
  lifecycleAuthorityKind?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["kind"];
  lifecycleAuthorityItemKind?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["itemLifecycleKind"];
  lifecycleAuthorityStorage?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["storageAuthority"];
  lifecycleAuthorityQueueRows?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["queueRows"];
  lifecycleAuthorityTerminalRows?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["terminalRows"];
  lifecycleAuthorityTerminalAuthority?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["terminalAuthority"];
  lifecycleAuthorityIndependent?: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority["independentLifecycle"];
  queueItemIds?: string[];
  lifecycleKinds?: PlatformAgentRuntimeDynamicNodeQueueItem["lifecycle"]["kind"][];
  lifecycleOwnerJobIds?: string[];
  nodeIds?: string[];
  executableNodeIds?: string[];
  claimedNodeIds?: string[];
  standaloneEligibleNodeIds?: string[];
  kinds?: PlatformAgentJobRuntimeDynamicSubplanWorkItem["kind"][];
  reasons?: PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate["reason"][];
  standaloneReasons?: PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility["reason"][];
  terminalEvidenceNodeIds?: string[];
  terminalEvidenceOwnerJobIds?: string[];
  terminalEvidenceKinds?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem["kind"][];
  terminalEvidenceStatuses?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem["status"][];
  terminalEvidenceSummaryStatus?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary["status"];
  terminalEvidenceSummaryReasons?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary["reasons"];
  terminalEvidenceItems?: number;
  terminalEvidenceOwnerJobs?: number;
  terminalEvidenceCompletedItems?: number;
  terminalEvidenceFailedItems?: number;
  terminalEvidenceCanceledItems?: number;
  healthStatus?: PlatformAgentRuntimeDynamicNodeQueueHealthStatus;
  healthReasons?: PlatformAgentRuntimeDynamicNodeQueueHealthReason[];
}

export interface PlatformAgentRunnerHandoffEvidence {
  updatedAt: string;
  source: "operator" | "route" | "runner" | "harness";
  executionPacket?: Record<string, unknown>;
  auditPacket?: Record<string, unknown>;
  resultPacket?: Record<string, unknown>;
  followUpPacket?: Record<string, unknown>;
}

export interface PlatformAgentRunnerHandoffIntegrity {
  present: boolean;
  status: "missing" | "valid" | "invalid";
  source?: PlatformAgentRunnerHandoffEvidence["source"];
  packetSchemas: string[];
  errors: string[];
}

export interface PlatformAgentRunnerHandoffIntegrityOptions {
  resumeRecovery?: PlatformAgentResumeRecoveryPolicy;
}

export type PlatformAgentRunnerHandoffPlanKind = "blocked" | "http_request" | "sse_subscribe" | "route_navigation";

export type PlatformAgentRunnerHandoffAuditPlan =
  | { kind: "blocked"; reasons: string[] }
  | { kind: "http_request"; method: "GET"; targetPath: string }
  | { kind: "sse_subscribe"; cursor?: string; targetPath: string }
  | { kind: "route_navigation"; routeAnchor: string };

export interface PlatformAgentRunnerHandoffAuditPacket extends Record<string, unknown> {
  schema: "agent-studio.progress-action-runner-audit.v1";
  executionPacket: Record<string, unknown>;
  plan: PlatformAgentRunnerHandoffAuditPlan;
  runnable: boolean;
}

export type PlatformAgentRunnerHandoffResultOutcome =
  | { status: "pending"; planKind: PlatformAgentRunnerHandoffPlanKind }
  | { status: "blocked"; planKind: "blocked"; reasons: string[] }
  | { status: "completed"; planKind: Exclude<PlatformAgentRunnerHandoffPlanKind, "blocked">; eventId?: string; routeAnchor?: string; statusCode?: number }
  | { status: "failed"; planKind: PlatformAgentRunnerHandoffPlanKind; error: string; statusCode?: number };

export interface PlatformAgentRunnerHandoffResultPacket extends Record<string, unknown> {
  schema: "agent-studio.progress-action-runner-result.v1";
  auditPacket: PlatformAgentRunnerHandoffAuditPacket;
  outcome: PlatformAgentRunnerHandoffResultOutcome;
}

export interface PlatformAgentRunnerHandoffFollowUp {
  action: "inspect_result" | "retry_execution" | "refresh_snapshot" | "continue_stream" | "open_route";
  cursor?: string;
  reason: string;
  routeAnchor?: string;
  targetPath?: string;
  transport: "manual_inspection" | "http_get" | "sse_subscribe" | "route";
}

export interface PlatformAgentRunnerHandoffFollowUpPacket extends Record<string, unknown> {
  schema: "agent-studio.progress-action-runner-follow-up.v1";
  resultPacket: PlatformAgentRunnerHandoffResultPacket;
  followUp: PlatformAgentRunnerHandoffFollowUp;
}

export interface PlatformAgentRunnerHandoffAuditValidation {
  ok: boolean;
  packet?: PlatformAgentRunnerHandoffAuditPacket;
  reasons: string[];
}

export interface PlatformAgentRunnerHandoffResultValidation {
  ok: boolean;
  packet?: PlatformAgentRunnerHandoffResultPacket;
  reasons: string[];
}

export interface PlatformAgentRunnerHandoffFollowUpValidation {
  ok: boolean;
  packet?: PlatformAgentRunnerHandoffFollowUpPacket;
  reasons: string[];
}

export interface PlatformAgentRunnerHandoffRecordRequest extends PlatformAgentResourceScope {
  organizationId?: string;
  spaceId?: string;
  actor: string;
  runnerHandoff: Omit<PlatformAgentRunnerHandoffEvidence, "updatedAt"> & {
    updatedAt?: string;
  };
}

export interface PlatformAgentHarnessRunnerHandoffExpectation {
  source?: PlatformAgentRunnerHandoffEvidence["source"];
  packetSchemas?: string[];
  packetChainValid?: boolean;
  packetChainErrors?: string[];
  executionTransport?: string;
  executionTargetPath?: string;
  auditPlanKind?: string;
  auditRunnable?: boolean;
  resultStatus?: string;
  resultPlanKind?: string;
  followUpAction?: string;
  followUpTransport?: string;
  followUpTargetPath?: string;
  progressStage?: PlatformAgentJobProgress["stage"];
  planResumeNodeId?: string;
  planResumeRetryable?: boolean;
  contextCompactionStatus?: PlatformAgentJobContextCompaction["status"];
  contextCompactionUsable?: boolean;
  contextCompactionReadinessReason?: PlatformAgentContextCompactionReadinessReason;
  contextCompactionResumeNodeId?: string;
}

export interface PlatformAgentHarnessExpectation {
  answerIncludes?: string[];
  toolNames?: string[];
  traceEventTypes?: PlatformAgentTraceEventType[];
  traceMetadata?: PlatformAgentHarnessTraceMetadataExpectation[];
  progressMetadata?: PlatformAgentHarnessProgressMetadataExpectation[];
  contextCompaction?: PlatformAgentHarnessContextCompactionExpectation;
  resumeRecovery?: PlatformAgentHarnessResumeRecoveryExpectation;
  runtimeContinuation?: PlatformAgentHarnessRuntimeContinuationExpectation;
  runtimeDynamicSubplan?: PlatformAgentHarnessRuntimeDynamicSubplanExpectation;
  runtimeDynamicNodeQueue?: PlatformAgentHarnessRuntimeDynamicNodeQueueExpectation;
  runnerHandoff?: PlatformAgentHarnessRunnerHandoffExpectation;
  minToolCalls?: number;
  maxToolCalls?: number;
  maxProviderCalls?: number;
  maxTotalTokens?: number;
  maxEstimatedCostUsd?: number;
  noToolErrors?: boolean;
  proposalActionTypeId?: string;
}

export interface PlatformAgentHarnessAggregateExpectation {
  maxProviderCalls?: number;
  maxTotalTokens?: number;
  maxEstimatedCostUsd?: number;
}

export function parsePlatformAgentRunnerHandoffAuditPacket(
  value: unknown
): PlatformAgentRunnerHandoffAuditValidation {
  const payload = platformAgentRecordValue(value);
  if (!payload) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (payload.schema !== "agent-studio.progress-action-runner-audit.v1") reasons.push("invalid_schema");
  const executionPacket = platformAgentRecordValue(payload.executionPacket);
  if (!executionPacket || executionPacket.schema !== "agent-studio.progress-action-execution.v1") {
    reasons.push("invalid_execution_packet");
  }
  const plan = platformAgentRunnerHandoffAuditPlanValue(payload.plan);
  if (!plan) reasons.push("invalid_plan");
  const expectedPlan = executionPacket ? platformAgentRunnerHandoffPlanFromExecutionPacket(executionPacket) : undefined;
  if (plan && expectedPlan && !platformAgentJsonEqual(plan, expectedPlan)) reasons.push("plan_mismatch");
  if (typeof payload.runnable !== "boolean") {
    reasons.push("invalid_runnable");
  } else if (plan && payload.runnable !== (plan.kind !== "blocked")) {
    reasons.push("runnable_mismatch");
  }
  if (reasons.length || !executionPacket || !plan || typeof payload.runnable !== "boolean") {
    return { ok: false, reasons };
  }
  return {
    ok: true,
    packet: {
      schema: "agent-studio.progress-action-runner-audit.v1",
      executionPacket,
      plan,
      runnable: payload.runnable
    },
    reasons: []
  };
}

export function platformAgentRunnerHandoffPlanFromExecutionPacket(
  packet: Record<string, unknown>
): PlatformAgentRunnerHandoffAuditPlan | undefined {
  const preflight = platformAgentRecordValue(packet.preflight);
  const intent = platformAgentRecordValue(packet.intent);
  if (!preflight || !intent) return undefined;
  if (preflight.ok !== true) {
    return {
      kind: "blocked",
      reasons: platformAgentStringArrayValue(preflight.reasons)
    };
  }
  const transport = platformAgentStringValue(intent.transport);
  const targetPath = platformAgentStringValue(intent.targetPath);
  if (transport === "http_get" && targetPath) {
    return { kind: "http_request", method: "GET", targetPath };
  }
  if (transport === "sse_subscribe" && targetPath) {
    const cursor = platformAgentStringValue(intent.cursor);
    return { kind: "sse_subscribe", ...(cursor ? { cursor } : {}), targetPath };
  }
  if (transport === "route") {
    const routeAnchor = platformAgentStringValue(packet.routeAnchor) ?? targetPath;
    return routeAnchor ? { kind: "route_navigation", routeAnchor } : undefined;
  }
  return undefined;
}

export function parsePlatformAgentRunnerHandoffResultPacket(
  value: unknown
): PlatformAgentRunnerHandoffResultValidation {
  const payload = platformAgentRecordValue(value);
  if (!payload) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (payload.schema !== "agent-studio.progress-action-runner-result.v1") reasons.push("invalid_schema");
  const audit = parsePlatformAgentRunnerHandoffAuditPacket(payload.auditPacket);
  if (!audit.ok || !audit.packet) reasons.push("invalid_audit_packet");
  const outcome = audit.packet ? platformAgentRunnerHandoffResultOutcomeValue(payload.outcome, audit.packet.plan.kind) : undefined;
  if (audit.packet && !outcome) reasons.push("invalid_outcome");
  if (reasons.length || !audit.packet || !outcome) {
    return { ok: false, reasons };
  }
  return {
    ok: true,
    packet: platformAgentRunnerHandoffResultPacket(audit.packet, outcome),
    reasons: []
  };
}

export function platformAgentRunnerHandoffResultPacket(
  auditPacket: PlatformAgentRunnerHandoffAuditPacket,
  outcome: PlatformAgentRunnerHandoffResultOutcome = platformAgentRunnerHandoffDefaultResultOutcome(auditPacket)
): PlatformAgentRunnerHandoffResultPacket {
  return {
    schema: "agent-studio.progress-action-runner-result.v1",
    auditPacket,
    outcome
  };
}

export function parsePlatformAgentRunnerHandoffFollowUpPacket(
  value: unknown
): PlatformAgentRunnerHandoffFollowUpValidation {
  const payload = platformAgentRecordValue(value);
  if (!payload) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (payload.schema !== "agent-studio.progress-action-runner-follow-up.v1") reasons.push("invalid_schema");
  const result = parsePlatformAgentRunnerHandoffResultPacket(payload.resultPacket);
  if (!result.ok || !result.packet) reasons.push("invalid_result_packet");
  const followUp = platformAgentRunnerHandoffFollowUpValue(payload.followUp);
  if (!followUp) reasons.push("invalid_follow_up");
  if (reasons.length || !result.packet || !followUp) {
    return { ok: false, reasons };
  }
  const packet = platformAgentRunnerHandoffFollowUpPacket(result.packet);
  if (!platformAgentJsonEqual(followUp, packet.followUp)) reasons.push("follow_up_mismatch");
  if (reasons.length) {
    return { ok: false, reasons };
  }
  return {
    ok: true,
    packet,
    reasons: []
  };
}

export function platformAgentRunnerHandoffFollowUpPacket(
  resultPacket: PlatformAgentRunnerHandoffResultPacket
): PlatformAgentRunnerHandoffFollowUpPacket {
  const plan = resultPacket.auditPacket.plan;
  const outcome = resultPacket.outcome;
  if (outcome.status === "pending") {
    return {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket,
      followUp: {
        action: "inspect_result",
        reason: "pending_outcome",
        routeAnchor: platformAgentStringValue(resultPacket.auditPacket.executionPacket.routeAnchor),
        transport: "manual_inspection"
      }
    };
  }
  if (outcome.status === "failed") {
    return {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket,
      followUp: {
        action: "retry_execution",
        reason: "failed_outcome",
        routeAnchor: platformAgentStringValue(resultPacket.auditPacket.executionPacket.routeAnchor),
        targetPath: platformAgentRunnerHandoffPlanTargetPath(plan),
        transport: platformAgentRunnerHandoffPlanTransport(plan)
      }
    };
  }
  if (outcome.status === "blocked") {
    return {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket,
      followUp: {
        action: "inspect_result",
        reason: outcome.reasons.length ? outcome.reasons.join(",") : "blocked_outcome",
        routeAnchor: platformAgentStringValue(resultPacket.auditPacket.executionPacket.routeAnchor),
        transport: "manual_inspection"
      }
    };
  }
  if (outcome.routeAnchor || plan.kind === "route_navigation") {
    const routeAnchor = outcome.routeAnchor ?? (plan.kind === "route_navigation" ? plan.routeAnchor : undefined);
    return {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket,
      followUp: {
        action: "open_route",
        reason: "completed_route",
        routeAnchor,
        targetPath: routeAnchor,
        transport: "route"
      }
    };
  }
  if (plan.kind === "sse_subscribe") {
    const targetPath = outcome.eventId
      ? platformAgentSetQueryParam(plan.targetPath, "afterEventId", outcome.eventId)
      : plan.targetPath;
    return {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket,
      followUp: {
        action: "continue_stream",
        cursor: outcome.eventId,
        reason: "completed_stream",
        targetPath,
        transport: "sse_subscribe"
      }
    };
  }
  return {
    schema: "agent-studio.progress-action-runner-follow-up.v1",
    resultPacket,
    followUp: {
      action: "refresh_snapshot",
      reason: "completed_http_request",
      targetPath: plan.kind === "http_request" ? plan.targetPath : undefined,
      transport: "http_get"
    }
  };
}

export function platformAgentRunnerHandoffPacketSchemas(
  runnerHandoff: PlatformAgentRunnerHandoffEvidence | undefined
): string[] {
  return [
    runnerHandoff?.executionPacket,
    runnerHandoff?.auditPacket,
    runnerHandoff?.resultPacket,
    runnerHandoff?.followUpPacket
  ].flatMap((packet) => {
    const schema = platformAgentRecordValue(packet)?.schema;
    return typeof schema === "string" ? [schema] : [];
  });
}

export function platformAgentRunnerHandoffIntegrity(
  runnerHandoff: PlatformAgentRunnerHandoffEvidence | undefined,
  options: PlatformAgentRunnerHandoffIntegrityOptions = {}
): PlatformAgentRunnerHandoffIntegrity {
  if (!runnerHandoff) {
    return {
      present: false,
      status: "missing",
      packetSchemas: [],
      errors: ["missing_runner_handoff"]
    };
  }
  const errors = platformAgentRunnerHandoffValidationErrors(runnerHandoff, options);
  return {
    present: true,
    status: errors.length ? "invalid" : "valid",
    source: runnerHandoff.source,
    packetSchemas: platformAgentRunnerHandoffPacketSchemas(runnerHandoff),
    errors
  };
}

export function platformAgentRunnerHandoffValidationErrors(
  runnerHandoff: PlatformAgentRunnerHandoffEvidence | undefined,
  options: PlatformAgentRunnerHandoffIntegrityOptions = {}
): string[] {
  if (!runnerHandoff) return ["missing_runner_handoff"];
  const errors: string[] = [];
  const executionPacket = platformAgentRecordValue(runnerHandoff.executionPacket);
  const auditPacket = platformAgentRecordValue(runnerHandoff.auditPacket);
  const resultPacket = platformAgentRecordValue(runnerHandoff.resultPacket);
  const followUpPacket = platformAgentRecordValue(runnerHandoff.followUpPacket);
  if (!executionPacket || executionPacket.schema !== "agent-studio.progress-action-execution.v1") {
    errors.push("invalid_execution_packet");
  }
  if (auditPacket) {
    const audit = parsePlatformAgentRunnerHandoffAuditPacket(auditPacket);
    if (!audit.ok) errors.push("invalid_audit_packet");
    if (!platformAgentJsonEqual(auditPacket.executionPacket, runnerHandoff.executionPacket)) {
      errors.push("audit_execution_mismatch");
    }
  }
  if (resultPacket) {
    const result = parsePlatformAgentRunnerHandoffResultPacket(resultPacket);
    if (!result.ok) errors.push("invalid_result_packet");
    if (!auditPacket) {
      errors.push("missing_audit_packet");
    } else if (!platformAgentJsonEqual(resultPacket.auditPacket, runnerHandoff.auditPacket)) {
      errors.push("result_audit_mismatch");
    }
  }
  if (followUpPacket) {
    const followUp = parsePlatformAgentRunnerHandoffFollowUpPacket(followUpPacket);
    if (!followUp.ok) errors.push("invalid_follow_up_packet");
    if (!resultPacket) {
      errors.push("missing_result_packet");
    } else if (!platformAgentJsonEqual(followUpPacket.resultPacket, runnerHandoff.resultPacket)) {
      errors.push("follow_up_result_mismatch");
    }
    if (followUp.ok && followUp.packet && platformAgentRunnerHandoffFollowUpConflictsWithResumeRecovery(
      followUp.packet.followUp,
      options.resumeRecovery
    )) {
      errors.push("follow_up_resume_recovery_mismatch");
    }
  }
  return [...new Set(errors)];
}

function platformAgentRunnerHandoffFollowUpConflictsWithResumeRecovery(
  followUp: PlatformAgentRunnerHandoffFollowUp,
  resumeRecovery: PlatformAgentResumeRecoveryPolicy | undefined
): boolean {
  if (!resumeRecovery) return false;
  return (
    resumeRecovery.safety.status === "critical" ||
    resumeRecovery.recommendedAction === "inspect_payload"
  ) && followUp.action !== "inspect_result";
}

function platformAgentRunnerHandoffDefaultResultOutcome(
  auditPacket: PlatformAgentRunnerHandoffAuditPacket
): PlatformAgentRunnerHandoffResultOutcome {
  return auditPacket.plan.kind === "blocked"
    ? { status: "blocked", planKind: "blocked", reasons: auditPacket.plan.reasons }
    : { status: "pending", planKind: auditPacket.plan.kind };
}

function platformAgentRunnerHandoffAuditPlanValue(value: unknown): PlatformAgentRunnerHandoffAuditPlan | undefined {
  const plan = platformAgentRecordValue(value);
  if (!plan) return undefined;
  if (plan.kind === "blocked") return { kind: "blocked", reasons: platformAgentStringArrayValue(plan.reasons) };
  if (plan.kind === "http_request" && plan.method === "GET") {
    const targetPath = platformAgentStringValue(plan.targetPath);
    return targetPath ? { kind: "http_request", method: "GET", targetPath } : undefined;
  }
  if (plan.kind === "sse_subscribe") {
    const targetPath = platformAgentStringValue(plan.targetPath);
    const cursor = platformAgentStringValue(plan.cursor);
    return targetPath ? { kind: "sse_subscribe", ...(cursor ? { cursor } : {}), targetPath } : undefined;
  }
  if (plan.kind === "route_navigation") {
    const routeAnchor = platformAgentStringValue(plan.routeAnchor);
    return routeAnchor ? { kind: "route_navigation", routeAnchor } : undefined;
  }
  return undefined;
}

function platformAgentRunnerHandoffResultOutcomeValue(
  value: unknown,
  expectedPlanKind: PlatformAgentRunnerHandoffAuditPlan["kind"]
): PlatformAgentRunnerHandoffResultOutcome | undefined {
  const outcome = platformAgentRecordValue(value);
  if (!outcome) return undefined;
  const status = outcome.status;
  const planKind = outcome.planKind;
  if (!platformAgentRunnerHandoffResultStatus(status) || !platformAgentRunnerHandoffPlanKind(planKind) || planKind !== expectedPlanKind) {
    return undefined;
  }
  if (status === "pending") return { status, planKind };
  if (status === "blocked") {
    if (planKind !== "blocked") return undefined;
    return { status, planKind, reasons: platformAgentStringArrayValue(outcome.reasons) };
  }
  if (status === "completed") {
    if (planKind === "blocked") return undefined;
    return {
      status,
      planKind,
      eventId: platformAgentStringValue(outcome.eventId),
      routeAnchor: platformAgentStringValue(outcome.routeAnchor),
      statusCode: platformAgentNumberValue(outcome.statusCode)
    };
  }
  const error = platformAgentStringValue(outcome.error);
  return error
    ? {
        status,
        planKind,
        error,
        statusCode: platformAgentNumberValue(outcome.statusCode)
      }
    : undefined;
}

function platformAgentRunnerHandoffFollowUpValue(value: unknown): PlatformAgentRunnerHandoffFollowUp | undefined {
  const followUp = platformAgentRecordValue(value);
  if (!followUp) return undefined;
  const action = followUp.action;
  const transport = followUp.transport;
  const reason = platformAgentStringValue(followUp.reason);
  if (!platformAgentRunnerHandoffFollowUpAction(action) || !platformAgentRunnerHandoffFollowUpTransport(transport) || !reason) {
    return undefined;
  }
  return {
    action,
    cursor: platformAgentStringValue(followUp.cursor),
    reason,
    routeAnchor: platformAgentStringValue(followUp.routeAnchor),
    targetPath: platformAgentStringValue(followUp.targetPath),
    transport
  };
}

function platformAgentRunnerHandoffPlanTargetPath(plan: PlatformAgentRunnerHandoffAuditPlan): string | undefined {
  if (plan.kind === "http_request" || plan.kind === "sse_subscribe") return plan.targetPath;
  if (plan.kind === "route_navigation") return plan.routeAnchor;
  return undefined;
}

function platformAgentRunnerHandoffPlanTransport(
  plan: PlatformAgentRunnerHandoffAuditPlan
): PlatformAgentRunnerHandoffFollowUp["transport"] {
  if (plan.kind === "http_request") return "http_get";
  if (plan.kind === "sse_subscribe") return "sse_subscribe";
  if (plan.kind === "route_navigation") return "route";
  return "manual_inspection";
}

function platformAgentRecordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function platformAgentStringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function platformAgentNumberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function platformAgentStringArrayValue(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function platformAgentJsonEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function platformAgentSetQueryParam(targetPath: string, key: string, value: string): string {
  const [path, hash = ""] = targetPath.split("#", 2);
  const [base, query = ""] = path.split("?", 2);
  const params = new URLSearchParams(query);
  params.set(key, value);
  const next = params.toString();
  return `${base}${next ? `?${next}` : ""}${hash ? `#${hash}` : ""}`;
}

function platformAgentRunnerHandoffPlanKind(value: unknown): value is PlatformAgentRunnerHandoffPlanKind {
  return value === "blocked" || value === "http_request" || value === "sse_subscribe" || value === "route_navigation";
}

function platformAgentRunnerHandoffResultStatus(value: unknown): value is PlatformAgentRunnerHandoffResultOutcome["status"] {
  return value === "pending" || value === "blocked" || value === "completed" || value === "failed";
}

function platformAgentRunnerHandoffFollowUpAction(value: unknown): value is PlatformAgentRunnerHandoffFollowUp["action"] {
  return value === "inspect_result" || value === "retry_execution" || value === "refresh_snapshot" || value === "continue_stream" || value === "open_route";
}

function platformAgentRunnerHandoffFollowUpTransport(value: unknown): value is PlatformAgentRunnerHandoffFollowUp["transport"] {
  return value === "manual_inspection" || value === "http_get" || value === "sse_subscribe" || value === "route";
}
