import type {
  SimulationSystemDraftPlanningReportClosedLoopAuditSummary
} from "./simulationSystemDraftPlanningReportClosedLoopAudit";
import type {
  SimulationSystemDraftPlanningReportClosedLoopGate
} from "./simulationSystemDraftPlanningReportClosedLoopGate";
import type {
  SimulationSystemDraftPlanningReportClosedLoopGateRun
} from "./simulationSystemDraftPlanningReportClosedLoopGateRunner";

export interface SimulationSystemDraftPlanningReportClosedLoopGateReport {
  auditStatus: "accepted" | "rejected";
  auditSummary: SimulationSystemDraftPlanningReportClosedLoopAuditSummary;
  gate: SimulationSystemDraftPlanningReportClosedLoopGate;
  generatedAt: string;
  issueCount: number;
  issues: string[];
  kind: "simulation_system_draft_closed_loop_gate_report";
  version: 1;
}

export interface SimulationSystemDraftPlanningReportClosedLoopGateReportOptions {
  generatedAt: string;
}

export interface SimulationSystemDraftPlanningReportClosedLoopGateReportValidationResult {
  issueCount: number;
  issues: string[];
  report?: SimulationSystemDraftPlanningReportClosedLoopGateReport;
  status: "accepted" | "rejected";
}

export function buildSimulationSystemDraftPlanningReportClosedLoopGateReport(
  run: SimulationSystemDraftPlanningReportClosedLoopGateRun,
  options: SimulationSystemDraftPlanningReportClosedLoopGateReportOptions
): SimulationSystemDraftPlanningReportClosedLoopGateReport {
  return {
    auditStatus: run.auditResult.status,
    auditSummary: run.auditResult.summary,
    gate: run.gate,
    generatedAt: options.generatedAt,
    issueCount: run.auditResult.issueCount,
    issues: run.auditResult.issues,
    kind: "simulation_system_draft_closed_loop_gate_report",
    version: 1
  };
}

export function parseSimulationSystemDraftPlanningReportClosedLoopGateReport(
  reportJson: string
): SimulationSystemDraftPlanningReportClosedLoopGateReportValidationResult {
  try {
    return validateSimulationSystemDraftPlanningReportClosedLoopGateReport(JSON.parse(reportJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["closed-loop gate report is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningReportClosedLoopGateReport(
  value: unknown
): SimulationSystemDraftPlanningReportClosedLoopGateReportValidationResult {
  const issues = gateReportIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      report: value as SimulationSystemDraftPlanningReportClosedLoopGateReport,
      status: "accepted"
    };
}

function gateReportIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["closed-loop gate report must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_gate_report") {
    issues.push("closed-loop gate report kind is invalid");
  }
  if (value.version !== 1) issues.push("closed-loop gate report version must be 1");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isAuditStatus(value.auditStatus)) issues.push("auditStatus is invalid");
  if (!isNonNegativeInteger(value.issueCount)) issues.push("issueCount must be a non-negative integer");
  if (!Array.isArray(value.issues)) issues.push("issues must be an array");
  issues.push(...(isRecord(value.auditSummary) ? auditSummaryIssues(value.auditSummary) : ["auditSummary must be an object"]));
  issues.push(...(isRecord(value.gate) ? gateIssues(value.gate) : ["gate must be an object"]));
  issues.push(...gateReportConsistencyIssues(value));
  return issues;
}

function gateReportConsistencyIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (isNonNegativeInteger(value.issueCount) && Array.isArray(value.issues) && value.issueCount !== value.issues.length) {
    issues.push("issueCount must match issues length");
  }
  if (isAuditStatus(value.auditStatus) && isRecord(value.gate)) {
    if (value.auditStatus === "rejected" && value.gate.status !== "block") {
      issues.push("rejected gate reports must block");
    }
  }
  if (isRecord(value.auditSummary) && isRecord(value.gate)) {
    if (typeof value.auditSummary.allowMerge === "boolean" && typeof value.gate.allowMerge === "boolean"
      && value.auditSummary.allowMerge !== value.gate.allowMerge) {
      issues.push("gate.allowMerge must match auditSummary.allowMerge");
    }
  }
  return issues;
}

function auditSummaryIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (typeof value.allowMerge !== "boolean") issues.push("auditSummary.allowMerge must be a boolean");
  if (!isNonNegativeInteger(value.messageCount)) {
    issues.push("auditSummary.messageCount must be a non-negative integer");
  }
  if (!isString(value.primaryAction)) issues.push("auditSummary.primaryAction must be a string");
  if (!isString(value.severity)) issues.push("auditSummary.severity must be a string");
  if (!isNonNegativeInteger(value.summaryChangeCount)) {
    issues.push("auditSummary.summaryChangeCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.totalChangeCount)) {
    issues.push("auditSummary.totalChangeCount must be a non-negative integer");
  }
  if (isNonNegativeInteger(value.summaryChangeCount)
    && isNonNegativeInteger(value.totalChangeCount)
    && value.summaryChangeCount > value.totalChangeCount) {
    issues.push("auditSummary.totalChangeCount must cover summary changes");
  }
  return issues;
}

function gateIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (typeof value.allowMerge !== "boolean") issues.push("gate.allowMerge must be a boolean");
  if (!Array.isArray(value.reasons)) issues.push("gate.reasons must be an array");
  if (!isGateStatus(value.status)) issues.push("gate.status is invalid");
  if (!isString(value.suggestedAction)) issues.push("gate.suggestedAction must be a string");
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

function isAuditStatus(value: unknown): boolean {
  return value === "accepted" || value === "rejected";
}

function isGateStatus(value: unknown): boolean {
  return value === "allow" || value === "block" || value === "review";
}
