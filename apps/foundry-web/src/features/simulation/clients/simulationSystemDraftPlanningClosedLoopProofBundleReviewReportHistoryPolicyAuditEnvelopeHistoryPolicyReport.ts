import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRun
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRunner";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport {
  allowMerge: boolean;
  entryCount: number;
  failCount: number;
  generatedAt: string;
  historyStatus: "accepted" | "rejected";
  issueCount: number;
  issues: string[];
  kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_history_policy_report";
  passCount: number;
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
  reasons: string[];
  rejectedCount: number;
  version: 1;
  warnCount: number;
  worstSeverity?: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportValidationResult {
  issueCount: number;
  issues: string[];
  report?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport;
  status: "accepted" | "rejected";
}

export function buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
  run: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRun,
  generatedAt: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport {
  const history = run.historyResult.history;
  return {
    allowMerge: run.policy?.allowMerge ?? false,
    entryCount: history?.entryCount ?? 0,
    failCount: history?.failCount ?? 0,
    generatedAt,
    historyStatus: run.status,
    issueCount: run.issueCount,
    issues: run.issues,
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_history_policy_report",
    passCount: history?.passCount ?? 0,
    policyStatus: run.policy?.status,
    reasons: run.policy?.reasons ?? run.issues,
    rejectedCount: history?.rejectedCount ?? 0,
    version: 1,
    warnCount: history?.warnCount ?? 0,
    worstSeverity: history?.worstSeverity
  };
}

export function parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
  reportJson: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportValidationResult {
  try {
    return validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
      JSON.parse(reportJson)
    );
  } catch {
    return {
      issueCount: 1,
      issues: ["closed-loop proof bundle review history policy audit envelope history policy report is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
  value: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportValidationResult {
  const issues = historyPolicyReportIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      report: value as SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport,
      status: "accepted"
    };
}

function historyPolicyReportIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["closed-loop proof bundle review history policy audit envelope history policy report must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_history_policy_report") {
    issues.push("closed-loop proof bundle review history policy audit envelope history policy report kind is invalid");
  }
  if (value.version !== 1) issues.push("closed-loop proof bundle review history policy audit envelope history policy report version must be 1");
  if (typeof value.allowMerge !== "boolean") issues.push("allowMerge must be a boolean");
  if (!isNonNegativeInteger(value.entryCount)) issues.push("entryCount must be a non-negative integer");
  if (!isNonNegativeInteger(value.failCount)) issues.push("failCount must be a non-negative integer");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isHistoryStatus(value.historyStatus)) issues.push("historyStatus is invalid");
  if (!isNonNegativeInteger(value.issueCount)) issues.push("issueCount must be a non-negative integer");
  if (!Array.isArray(value.issues)) issues.push("issues must be an array");
  if (!isNonNegativeInteger(value.passCount)) issues.push("passCount must be a non-negative integer");
  if (!Array.isArray(value.reasons)) issues.push("reasons must be an array");
  if (!isNonNegativeInteger(value.rejectedCount)) issues.push("rejectedCount must be a non-negative integer");
  if (!isNonNegativeInteger(value.warnCount)) issues.push("warnCount must be a non-negative integer");
  if (value.policyStatus !== undefined && !isPolicyStatus(value.policyStatus)) issues.push("policyStatus is invalid");
  if (value.worstSeverity !== undefined && !isSeverity(value.worstSeverity)) issues.push("worstSeverity is invalid");
  issues.push(...historyPolicyReportConsistencyIssues(value));
  return issues;
}

function historyPolicyReportConsistencyIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (isNonNegativeInteger(value.issueCount) && Array.isArray(value.issues) && value.issueCount !== value.issues.length) {
    issues.push("issueCount must match issues length");
  }
  if (value.historyStatus === "accepted" && value.policyStatus === undefined) {
    issues.push("accepted audit envelope history policy reports require policyStatus");
  }
  if (value.historyStatus === "accepted" && value.worstSeverity === undefined) {
    issues.push("accepted audit envelope history policy reports require worstSeverity");
  }
  if (value.historyStatus === "rejected" && value.allowMerge !== false) {
    issues.push("rejected audit envelope history policy reports cannot allow merge");
  }
  if (isNonNegativeInteger(value.entryCount)
    && isNonNegativeInteger(value.passCount)
    && isNonNegativeInteger(value.warnCount)
    && isNonNegativeInteger(value.failCount)
    && value.passCount + value.warnCount + value.failCount > value.entryCount) {
    issues.push("entryCount must cover pass, warn, and fail counts");
  }
  return issues;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isHistoryStatus(value: unknown): boolean {
  return value === "accepted" || value === "rejected";
}

function isPolicyStatus(value: unknown): boolean {
  return value === "pass" || value === "warn" || value === "fail";
}

function isSeverity(value: unknown): boolean {
  return value === "none" || value === "info" || value === "warning" || value === "critical";
}
