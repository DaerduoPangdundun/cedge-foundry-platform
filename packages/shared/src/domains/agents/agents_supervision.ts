import type {AgentSituationImpactAnalysis,AgentSituationImpactEvidence} from "./agents_situation_analysis.js";
/** User mode is independent of the runtime profile used by each execution. */
export type PlatformAgentMode = "simple" | "supervised";
export type AgentGoalStatus = "draft" | "active" | "reviewing" | "waiting_for_user" | "pausing" | "paused" | "blocked" | "budget_exhausted" | "stopping" | "stopped" | "completed";
export type AgentGoalCommand = "pause" | "resume" | "stop";
export interface AgentGoalScope { organizationId: string; spaceId: string; projectId: string; resourceId: string; agentId: string; actor: string }
export interface AgentGoalCriterion { id: string; text: string; inferred: boolean; status: "pending" | "passed" | "failed"; evidence: string[] }
export interface AgentGoalBudget { maxProviderCalls: number; maxTotalTokens: number; maxEstimatedCostUsd?: number; maxWorkers: number; maxDurationMs?: number }
/** Explicit delegation manifest. Execution uses the server-resolved, sealed publication. */
export interface AgentGoalSpecialist {
  id: string; agentId: string; resourceId: string;
  publication: { version: number; digest: string };
  capabilities: string[]; description: string; toolNames: string[];
  budget?: { maxProviderCalls: number; maxTotalTokens: number };
}
export interface AgentGoalSpecialistCandidate {
  agentId: string; resourceId: string; name: string; description: string;
  publication: AgentGoalSpecialist["publication"]; allowedToolNames: string[]; compatible: boolean; reason?: string;
}
/** A published business application's declared ObjectSet, never an arbitrary query or URL. */
export interface AgentGoalBusinessSource {
  applicationId: string; applicationVersion: number; objectSetId: string; bindingId?: string; intervalMs?: number;
  /** Exact published application resource, distinct from the coordinating Agent resource. */
  applicationResourceId?: string; applicationResourceType?: string;
}
export interface AgentGoalEventRule {
  id: string; eventType: "session.files.updated" | "approval.completed" | "business.situation.changed";
  effect: "context" | "followup"; enabled: boolean; source?: AgentGoalBusinessSource;
}
export interface AgentGoalBusinessMonitor {
  ruleId: string; status: "pending" | "healthy" | "partial" | "unavailable";
  checkedAt?: string; lastSuccessfulAt?: string; nextCheckAt: string;
  observedObjects: number; occurrence: number;
}
export function isAgentGoalEventRule(value: unknown): value is AgentGoalEventRule {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rule = value as AgentGoalEventRule;
  const identifier = (id: unknown) => typeof id === "string" && !!id && id.trim() === id && id.length <= 200 && !id.includes("\0");
  if (!identifier(rule.id) || !["session.files.updated", "approval.completed", "business.situation.changed"].includes(rule.eventType)
    || !["context", "followup"].includes(rule.effect) || typeof rule.enabled !== "boolean") return false;
  if (rule.eventType !== "business.situation.changed") return rule.source === undefined;
  const source = rule.source;
  return !!source && identifier(source.applicationId) && identifier(source.objectSetId)
    && (source.bindingId === undefined || identifier(source.bindingId))
    && (source.applicationResourceId === undefined && source.applicationResourceType === undefined
      || identifier(source.applicationResourceId) && identifier(source.applicationResourceType))
    && Number.isSafeInteger(source.applicationVersion) && source.applicationVersion > 0
    && (source.intervalMs === undefined || Number.isSafeInteger(source.intervalMs) && source.intervalMs >= 15_000 && source.intervalMs <= 3_600_000);
}
export interface AgentGoalUsage { costKnown?: boolean; unknownCostCalls?: number; providerCalls: number; totalTokens: number; estimatedCostUsd: number; reservedCalls: number; reservedTokens: number; reservedCostUsd: number }
export interface AgentGoal extends AgentGoalScope {
  goalId: string; conversationId: string; sessionId?: string; objective: string; originalInput: string;
  revision: number; version: number; status: AgentGoalStatus; mode: PlatformAgentMode;
  createdAt: string; updatedAt: string; criteria: AgentGoalCriterion[]; budget: AgentGoalBudget; usage: AgentGoalUsage;
  inputSeq: number; plannedThrough: number; result?: string; attention?: string; pendingObjective?: string;
  proactiveMode: "off" | "observe" | "auto";
  proactiveRules: AgentGoalEventRule[]; policyVersion: number;
  businessMonitors?: AgentGoalBusinessMonitor[];
  specialists?: AgentGoalSpecialist[];
  progressFingerprint?: string; stalledCycles?: number;
}
export type AgentWorkReportProtocol = "business_work_report_v1";
/** A bounded draft from a published response specialist; it cannot approve or execute an Action. */
export interface AgentResponseCandidate {
  version: 1; actionTypeId: string; actionTypeVersion: string; definitionSha256: string;
  subject: {objectTypeId: string; objectId: string}; parameters: Record<string, unknown>; savedObjectSetId?: string;
  rationale: string; expectedEffect: string; evidence: string[];
}
/** Independent read-only judgement against the original business criteria. */
export interface AgentBusinessVerificationReport {
  version:1;proposalId:string;outboxId:string;receiptDigest:string;
  criteria:Array<{id:string;status:"passed"|"failed"|"unknown";reason:string;evidence:string[]}>;
}
export type AgentWorkReportStatus = "ready" | "waiting" | "needs_human" | "hand_back" | "failed";
/** Model claims with host-sealed Run/tool provenance; claims are not business-outcome verification. */
export interface AgentWorkReport {
  version: 1; status: AgentWorkReportStatus; summary: string;
  facts: Array<{text: string; evidence: string[]}>;
  hypotheses: Array<{text: string; evidence: string[]}>; unknowns: string[]; evidence: string[];
  handledInputIds: string[]; handBackInputIds: string[];
  waitingFor?: {kind: "input" | "case_observation"; reason: string};
  question?: string; handoff?: {reason: string; capability: string};
  responseCandidate?: AgentResponseCandidate;
  businessVerification?:AgentBusinessVerificationReport;
  impactAnalysis?:AgentSituationImpactAnalysis;
}
export interface AgentWorkReportRecord extends AgentWorkReport {
  assignmentId: string; runId: string; generation: number; inputSeq: number; waitingEvidenceSeq?: number;
  originalStatus?: AgentWorkReportStatus; intervention?: "write_effects_require_review" | "incomplete_run";
  /** Host-sealed source observation delivered to this exact worker assignment. */
  verificationEvidenceSeq?:number;
  impactEvidence?:AgentSituationImpactEvidence;
}
export interface AgentGoalReassignment {
  seq: number; fromAssignmentId: string; fromRunId: string; routerAssignmentId: string; specialistId: string; reason: string;
}
export interface AgentGoalTicket {
  id: string; revision: number; title: string; instruction: string; dependencies: string[];
  status: "pending" | "running" | "ready" | "failed" | "superseded";
  result?: string; runId?: string; evidence: string[];
  resources?: Array<{ resourceId: string; resourceType: string; mode: "read" | "write"; expectedVersion?: string }>;
  criterionIds?: string[]; conversationId?: string;
  specialistId?: string;
  report?: AgentWorkReportRecord; reportHistory?: AgentWorkReportRecord[];
  reassignments?: AgentGoalReassignment[];
}
export interface AgentGoalInput {
  id: string; seq: number; text: string; source: "user" | "event"; eventKey?: string; ticketId?: string; contextOnly: boolean; status: "pending" | "delivered" | "consumed" | "superseded"; checkpoint?: string;
  deliveries?: Array<{ assignmentId: string; generation: number; status: "delivered" | "consumed"; checkpoint?: string; runId?: string }>;
  targetTicketIds?: string[];
  policyVersion?: number;
  caseObservation?: {monitorId: string; caseId: string; evidenceSeq: number};
  handedBackBy?: {ticketId: string; assignmentId: string; runId: string};
}
export interface AgentGoalAssignment {
  /** Host-frozen work-order lifetime; null explicitly means no Goal time limit. */
  executionDeadline?: {version:1;notAfter:string|null};
  id: string; role: "planner" | "worker" | "reviewer"; ticketId?: string; revision: number; inputSeq: number;
  status: "pending" | "launching" | "running" | "completed" | "failed" | "canceled";
  prompt: string; jobId?: string; runId?: string; error?: string; generation: number;
  leaseToken?: string; leaseUntil?: string; attempts: number; reservedCalls: number; reservedTokens: number;
  reservedCostUsd: number; restartRequested?: boolean;
  inputIds?: string[]; usageState?: "reserved" | "settled" | "unknown";
  usage?: { providerCalls: number; totalTokens: number; estimatedCostUsd?: number; costKnown?: boolean };
  settledAt?: string; resultFingerprint?: string; unknownReason?: string;
  purpose?: "plan" | "route" | "work" | "review"; modelKey?: string;
  policyVersion?: number;
  /** Host-selected specialist; only a frozen manifest can resolve it to an Agent. */
  specialistId?: string;
  /** Frozen execution context, including after a lateral handoff to another registered specialist. */
  conversationId?: string; delegationSeq?: number; reportStatus?: AgentWorkReportStatus;
  handoffRefs?: Array<{ticketId: string; assignmentId: string; runId: string}>;
}
export interface AgentGoalEffect {
  id: string; kind: "launch" | "cancel" | "notify"; businessKey: string; assignmentId?: string; generation: number;
  status: "pending" | "running" | "completed" | "failed"; leaseToken?: string; leaseUntil?: string;
  attempts: number; nextAttemptAt?: string; error?: string;
}
export interface AgentGoalEvent { seq: number; type: string; at: string; revision: number; message: string }
export interface AgentGoalView { redacted?: boolean; goal: AgentGoal; tickets: AgentGoalTicket[]; assignments: Array<Omit<AgentGoalAssignment, "prompt" | "leaseToken">>; inputs: AgentGoalInput[]; events: AgentGoalEvent[] }
export type AgentGoalResponse = { ok: true; kind: "agent_goal"; view: AgentGoalView; inputId?: string; accepted?: true };
export const AGENT_GOAL_RECORD_KINDS = ["ticket", "input", "assignment", "event", "effect"] as const;
export type AgentGoalRecordKind = typeof AGENT_GOAL_RECORD_KINDS[number];
/** Enforced before persistence, on aggregate loads, and on transactional mutations. */
export const AGENT_GOAL_PERSISTENCE_LIMITS = {
  goalBytes: 1_048_576, authorityBytes: 4_194_304, childBytes: 1_048_576, aggregateBytes: 8_388_608,
  tickets: 256, inputs: 1_000, assignments: 1_000, effects: 4_000, events: 10_000
} as const;
export type AgentGoalCommandParse = { kind: "simple" } | { kind: "empty_goal" } | { kind: "goal"; objective: string };
/** Only a command at the start of the user's own message changes modes. */
export function parseAgentGoalCommand(input: string): AgentGoalCommandParse {
  if (input === "/goal" || /^\/goal[\t ]+$/.test(input)) return { kind: "empty_goal" };
  const match = /^\/goal[\t ]+([\s\S]*)$/.exec(input);
  return match ? (match[1]!.trim() ? { kind: "goal", objective: match[1]!.trim() } : { kind: "empty_goal" }) : { kind: "simple" };
}
export const agentGoalTerminal = (status: AgentGoalStatus): boolean => status === "completed" || status === "stopped";
