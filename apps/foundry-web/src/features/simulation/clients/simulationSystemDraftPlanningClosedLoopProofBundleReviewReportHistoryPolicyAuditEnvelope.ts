import {
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope {
  allowMerge: boolean;
  generatedAt: string;
  historyPolicyReport: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport;
  kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope";
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction;
  status: "accepted" | "rejected";
  version: 1;
  viewModel: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeValidationResult {
  envelope?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope;
  issueCount: number;
  issues: string[];
  status: "accepted" | "rejected";
}

export function buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
  historyPolicyReport: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope {
  const viewModel = viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(
    historyPolicyReport
  );
  return {
    allowMerge: historyPolicyReport.allowMerge,
    generatedAt: historyPolicyReport.generatedAt,
    historyPolicyReport,
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope",
    primaryAction: viewModel.primaryAction,
    status: historyPolicyReport.historyStatus,
    version: 1,
    viewModel
  };
}

export function parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
  envelopeJson: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeValidationResult {
  try {
    return validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      JSON.parse(envelopeJson)
    );
  } catch {
    return {
      issueCount: 1,
      issues: ["closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
  value: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeValidationResult {
  const issues = auditEnvelopeIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      envelope: value as SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope,
      issueCount: 0,
      issues,
      status: "accepted"
    };
}

function auditEnvelopeIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["closed-loop proof bundle review history policy audit envelope must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope") {
    issues.push("closed-loop proof bundle review history policy audit envelope kind is invalid");
  }
  if (value.version !== 1) issues.push("closed-loop proof bundle review history policy audit envelope version must be 1");
  if (typeof value.allowMerge !== "boolean") issues.push("allowMerge must be a boolean");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isStatus(value.status)) issues.push("status is invalid");
  if (!isPrimaryAction(value.primaryAction)) issues.push("primaryAction is invalid");
  if (!isRecord(value.viewModel)) issues.push("viewModel must be an object");

  const reportValidation = validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(
    value.historyPolicyReport
  );
  issues.push(...reportValidation.issues.map((issue) => `historyPolicyReport: ${issue}`));
  if (reportValidation.report) {
    issues.push(...auditEnvelopeConsistencyIssues(value, reportValidation.report));
  }
  return issues;
}

function auditEnvelopeConsistencyIssues(
  value: Record<string, unknown>,
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
): string[] {
  const expectedViewModel = viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(
    report
  );
  const issues: string[] = [];
  if (value.allowMerge !== report.allowMerge) issues.push("allowMerge must match historyPolicyReport");
  if (value.generatedAt !== report.generatedAt) issues.push("generatedAt must match historyPolicyReport");
  if (value.status !== report.historyStatus) issues.push("status must match historyPolicyReport historyStatus");
  if (value.primaryAction !== expectedViewModel.primaryAction) {
    issues.push("primaryAction must match derived viewModel primaryAction");
  }
  if (!sameJson(value.viewModel, expectedViewModel)) issues.push("viewModel must match derived history policy report viewModel");
  return issues;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isStatus(value: unknown): boolean {
  return value === "accepted" || value === "rejected";
}

function isPrimaryAction(value: unknown): boolean {
  return value === "accept_history_policy"
    || value === "inspect_history_issues"
    || value === "review_history_warnings";
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
