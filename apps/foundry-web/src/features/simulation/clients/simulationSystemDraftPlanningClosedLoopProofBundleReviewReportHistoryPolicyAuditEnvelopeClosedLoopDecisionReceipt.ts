import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionRun
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionRunner";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt {
  action: string;
  allowMerge: boolean;
  canProceed: boolean;
  entryCount: number;
  failCount: number;
  generatedAt: string;
  historyStatus: "accepted" | "rejected";
  issueCount: number;
  kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_closed_loop_decision_receipt";
  messages: string[];
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
  rejectedCount: number;
  sourceStatus: "accepted" | "rejected";
  version: 1;
  warnCount: number;
  worstSeverity: string;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptValidationResult {
  issueCount: number;
  issues: string[];
  receipt?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt;
  status: "accepted" | "rejected";
}

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffSeverity =
  | "none"
  | "info"
  | "warning"
  | "critical";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff {
  counterChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffCounterChange[];
  hasChanges: boolean;
  messageChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffMessageChange[];
  severity: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffSeverity;
  stateChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffStateChange[];
  summaries: string[];
  totalChangeCount: number;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffCounterChange {
  after: number;
  before: number;
  key: string;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffMessageChange {
  kind: "added" | "removed";
  message: string;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffStateChange {
  after: string | boolean | undefined;
  before: string | boolean | undefined;
  key: string;
}

export function buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
  run: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionRun
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt {
  const viewModel = run.closedLoopRun.auditHistoryRun.viewModel;
  const report = run.closedLoopRun.auditHistoryRun.historyPolicyReport;
  return {
    action: run.decision.action,
    allowMerge: run.decision.allowMerge,
    canProceed: run.decision.canProceed,
    entryCount: viewModel.entryCount,
    failCount: viewModel.failCount,
    generatedAt: report.generatedAt,
    historyStatus: viewModel.historyStatus,
    issueCount: viewModel.issueCount,
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_closed_loop_decision_receipt",
    messages: run.decision.messages,
    policyStatus: viewModel.policyStatus,
    rejectedCount: viewModel.rejectedCount,
    sourceStatus: run.closedLoopRun.auditEnvelopeRun.auditEnvelope.status,
    version: 1,
    warnCount: viewModel.warnCount,
    worstSeverity: viewModel.worstSeverity
  };
}

export function parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
  receiptJson: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptValidationResult {
  try {
    return validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      JSON.parse(receiptJson)
    );
  } catch {
    return {
      issueCount: 1,
      issues: ["audit envelope closed-loop decision receipt is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
  value: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptValidationResult {
  const issues = receiptIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      receipt: value as SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
      status: "accepted"
    };
}

export function diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts(
  before: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  after: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff {
  const stateChanges = diffStates(before, after);
  const counterChanges = diffCounters(before, after);
  const messageChanges = diffMessages(before.messages, after.messages);
  const totalChangeCount = stateChanges.length + counterChanges.length + messageChanges.length;
  return {
    counterChanges,
    hasChanges: totalChangeCount > 0,
    messageChanges,
    severity: diffSeverity(after, stateChanges, counterChanges, messageChanges),
    stateChanges,
    summaries: diffSummaries(stateChanges, counterChanges, messageChanges),
    totalChangeCount
  };
}

function receiptIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["audit envelope closed-loop decision receipt must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_closed_loop_decision_receipt") {
    issues.push("audit envelope closed-loop decision receipt kind is invalid");
  }
  if (value.version !== 1) issues.push("audit envelope closed-loop decision receipt version must be 1");
  if (!isString(value.action)) issues.push("action must be a string");
  if (typeof value.allowMerge !== "boolean") issues.push("allowMerge must be a boolean");
  if (typeof value.canProceed !== "boolean") issues.push("canProceed must be a boolean");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isStatus(value.historyStatus)) issues.push("historyStatus is invalid");
  if (!isStatus(value.sourceStatus)) issues.push("sourceStatus is invalid");
  if (value.policyStatus !== undefined && !isPolicyStatus(value.policyStatus)) issues.push("policyStatus is invalid");
  if (!Array.isArray(value.messages)) issues.push("messages must be an array");
  for (const key of ["entryCount", "failCount", "issueCount", "rejectedCount", "warnCount"]) {
    if (!isNonNegativeInteger(value[key])) issues.push(`${key} must be a non-negative integer`);
  }
  if (!isString(value.worstSeverity)) issues.push("worstSeverity must be a string");
  return issues;
}

function diffStates(
  before: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  after: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffStateChange[] {
  return stateKeys().flatMap((key) => {
    const beforeValue = before[key];
    const afterValue = after[key];
    return beforeValue === afterValue ? [] : [{ after: afterValue, before: beforeValue, key }];
  });
}

function diffCounters(
  before: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  after: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffCounterChange[] {
  return counterKeys().flatMap((key) => {
    const beforeValue = before[key];
    const afterValue = after[key];
    return beforeValue === afterValue ? [] : [{ after: afterValue, before: beforeValue, key }];
  });
}

function diffMessages(
  before: string[],
  after: string[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffMessageChange[] {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return [
    ...after.filter((message) => !beforeSet.has(message)).map((message) => ({ kind: "added" as const, message })),
    ...before.filter((message) => !afterSet.has(message)).map((message) => ({ kind: "removed" as const, message }))
  ].sort((left, right) => left.message.localeCompare(right.message));
}

function stateKeys(): Array<
  "action" | "allowMerge" | "canProceed" | "historyStatus" | "policyStatus" | "sourceStatus" | "worstSeverity"
> {
  return ["action", "allowMerge", "canProceed", "historyStatus", "policyStatus", "sourceStatus", "worstSeverity"];
}

function counterKeys(): Array<"entryCount" | "failCount" | "issueCount" | "rejectedCount" | "warnCount"> {
  return ["entryCount", "failCount", "issueCount", "rejectedCount", "warnCount"];
}

function diffSeverity(
  after: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  stateChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffStateChange[],
  counterChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffCounterChange[],
  messageChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffMessageChange[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffSeverity {
  if (!after.allowMerge || after.sourceStatus === "rejected" || after.historyStatus === "rejected") return "critical";
  if (after.policyStatus === "fail" || after.worstSeverity === "critical") return "critical";
  if (after.policyStatus === "warn" || after.warnCount > 0 || after.rejectedCount > 0) return "warning";
  return stateChanges.length > 0 || counterChanges.length > 0 || messageChanges.length > 0 ? "info" : "none";
}

function diffSummaries(
  stateChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffStateChange[],
  counterChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffCounterChange[],
  messageChanges: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffMessageChange[]
): string[] {
  return [
    ...stateChanges.map((change) => `${change.key} changed: ${String(change.before)} -> ${String(change.after)}`),
    ...counterChanges.map((change) => `${change.key} changed: ${change.before} -> ${change.after}`),
    ...messageChanges.map((change) => `message ${change.kind}: ${change.message}`)
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isStatus(value: unknown): value is "accepted" | "rejected" {
  return value === "accepted" || value === "rejected";
}

function isPolicyStatus(value: unknown): value is SimulationSystemDraftPlanningRegressionStatus {
  return value === "pass" || value === "warn" || value === "fail";
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
