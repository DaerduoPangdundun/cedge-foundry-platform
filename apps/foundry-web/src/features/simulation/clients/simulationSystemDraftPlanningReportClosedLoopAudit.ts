import {
  auditSimulationSystemDraftPlanningClosedLoopReceipts,
  type SimulationSystemDraftPlanningClosedLoopAudit
} from "./simulationSystemDraftPlanningClosedLoopAudit";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopAudit,
  type SimulationSystemDraftPlanningClosedLoopAuditViewModel
} from "./simulationSystemDraftPlanningClosedLoopAuditViewModel";
import {
  parseSimulationSystemDraftPlanningReport,
  validateSimulationSystemDraftPlanningReport,
  type SimulationSystemDraftPlanningReport,
  type SimulationSystemDraftPlanningReportValidationResult
} from "./simulationSystemDraftPlanningReport";

export interface SimulationSystemDraftPlanningReportClosedLoopAuditInput {
  baselineReport?: unknown;
  currentReport: unknown;
}

export interface SimulationSystemDraftPlanningReportClosedLoopAuditJsonInput {
  baselineReportJson?: string;
  currentReportJson: string;
}

export interface SimulationSystemDraftPlanningReportClosedLoopAuditResult {
  audit?: SimulationSystemDraftPlanningClosedLoopAudit;
  auditViewModel?: SimulationSystemDraftPlanningClosedLoopAuditViewModel;
  issueCount: number;
  issues: string[];
  status: "accepted" | "rejected";
  summary: SimulationSystemDraftPlanningReportClosedLoopAuditSummary;
}

export interface SimulationSystemDraftPlanningReportClosedLoopAuditSummary {
  allowMerge: boolean;
  messageCount: number;
  primaryAction: string;
  severity: string;
  summaryChangeCount: number;
  totalChangeCount: number;
}

export function auditSimulationSystemDraftPlanningReportClosedLoop(
  input: SimulationSystemDraftPlanningReportClosedLoopAuditInput
): SimulationSystemDraftPlanningReportClosedLoopAuditResult {
  return auditValidatedReports({
    baseline: input.baselineReport === undefined
      ? undefined
      : validateSimulationSystemDraftPlanningReport(input.baselineReport),
    current: validateSimulationSystemDraftPlanningReport(input.currentReport)
  });
}

export function auditSimulationSystemDraftPlanningReportClosedLoopJson(
  input: SimulationSystemDraftPlanningReportClosedLoopAuditJsonInput
): SimulationSystemDraftPlanningReportClosedLoopAuditResult {
  return auditValidatedReports({
    baseline: input.baselineReportJson === undefined
      ? undefined
      : parseSimulationSystemDraftPlanningReport(input.baselineReportJson),
    current: parseSimulationSystemDraftPlanningReport(input.currentReportJson)
  });
}

function auditValidatedReports(input: {
  baseline?: SimulationSystemDraftPlanningReportValidationResult;
  current: SimulationSystemDraftPlanningReportValidationResult;
}): SimulationSystemDraftPlanningReportClosedLoopAuditResult {
  const issues = [
    ...prefixedIssues("baselineReport", input.baseline?.issues ?? []),
    ...prefixedIssues("currentReport", input.current.issues)
  ];
  if (issues.length > 0 || !input.current.report) {
    return {
      issueCount: issues.length,
      issues,
      status: "rejected",
      summary: rejectedSummary(issues)
    };
  }
  const receiptIssues = closedLoopReceiptIssues(input.baseline?.report, input.current.report);
  if (receiptIssues.length > 0) {
    return {
      issueCount: receiptIssues.length,
      issues: receiptIssues,
      status: "rejected",
      summary: rejectedSummary(receiptIssues)
    };
  }

  const audit = auditSimulationSystemDraftPlanningClosedLoopReceipts({
    baseline: input.baseline?.report?.closedLoop,
    current: input.current.report.closedLoop
  });
  const auditViewModel = viewModelForSimulationSystemDraftPlanningClosedLoopAudit(audit);
  return {
    audit,
    auditViewModel,
    issueCount: 0,
    issues: [],
    status: "accepted",
    summary: acceptedSummary(auditViewModel)
  };
}

function closedLoopReceiptIssues(
  baseline: SimulationSystemDraftPlanningReport | undefined,
  current: SimulationSystemDraftPlanningReport
): string[] {
  const issues: string[] = [];
  if (baseline && !baseline.closedLoop) issues.push("baselineReport.closedLoop is required when baseline is supplied");
  if (!current.closedLoop) issues.push("currentReport.closedLoop is required");
  return issues;
}

function prefixedIssues(prefix: string, issues: string[]): string[] {
  return issues.map((issue) => `${prefix}: ${issue}`);
}

function acceptedSummary(
  viewModel: SimulationSystemDraftPlanningClosedLoopAuditViewModel
): SimulationSystemDraftPlanningReportClosedLoopAuditSummary {
  return {
    allowMerge: viewModel.allowMerge,
    messageCount: viewModel.messages.length,
    primaryAction: viewModel.primaryAction,
    severity: viewModel.severity,
    summaryChangeCount: viewModel.summaryChangeCount,
    totalChangeCount: viewModel.totalChangeCount
  };
}

function rejectedSummary(issues: string[]): SimulationSystemDraftPlanningReportClosedLoopAuditSummary {
  return {
    allowMerge: false,
    messageCount: issues.length,
    primaryAction: "inspect_issues",
    severity: "critical",
    summaryChangeCount: 0,
    totalChangeCount: 0
  };
}
