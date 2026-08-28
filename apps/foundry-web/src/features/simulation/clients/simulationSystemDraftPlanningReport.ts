import type { SimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  validateSimulationSystemDraftPlanningBaseline,
  type SimulationSystemDraftPlanningBaselineSource
} from "./simulationSystemDraftPlanningBaseline";
import {
  validateSimulationSystemDraftPlanningClosedLoopReceipt,
  type SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import type {
  SimulationSystemDraftPlanningClosedLoopAuditViewModel
} from "./simulationSystemDraftPlanningClosedLoopAuditViewModel";
import type { SimulationSystemDraftPlanningRegressionPolicyResult } from "./simulationSystemDraftPlanningRegressionPolicy";
import type { SimulationSystemDraftPlanningSnapshot } from "./simulationSystemDraftPlanningSnapshot";
import type { SimulationSystemDraftPlanningSnapshotDiffViewModel } from "./simulationSystemDraftPlanningSnapshotDiffViewModel";

export interface SimulationSystemDraftPlanningReport {
  closedLoop?: SimulationSystemDraftPlanningClosedLoopReceipt;
  closedLoopAudit?: SimulationSystemDraftPlanningClosedLoopAuditViewModel;
  counts: SimulationSystemDraftPlanningReportCounts;
  generatedAt: string;
  kind: "simulation_system_draft_planning_report";
  readiness: SimulationSystemDraftPlanningReportReadiness;
  regression?: SimulationSystemDraftPlanningReportRegression;
  snapshot: SimulationSystemDraftPlanningSnapshot;
  status: SimulationSystemDraftPlanningPanelData["viewModel"]["status"];
  targetLevel: string;
  version: 1;
}

export interface SimulationSystemDraftPlanningReportCounts {
  actionCount: number;
  blockedSurfaceCount: number;
  fixtureCount: number;
  profileCount: number;
  readySurfaceCount: number;
}

export interface SimulationSystemDraftPlanningReportReadiness {
  blockerCount: number;
  blockedSurfaces: string[];
  readySurfaces: string[];
  requiredSurfaces: string[];
  status: string;
  warningCount: number;
}

export interface SimulationSystemDraftPlanningReportRegression {
  baselineSource?: SimulationSystemDraftPlanningBaselineSource;
  diff?: SimulationSystemDraftPlanningSnapshotDiffViewModel;
  policy?: SimulationSystemDraftPlanningRegressionPolicyResult;
  summary?: SimulationSystemDraftPlanningReportRegressionSummary;
}

export interface SimulationSystemDraftPlanningReportRegressionSummary {
  allowMerge?: boolean;
  policyStatus?: SimulationSystemDraftPlanningRegressionPolicyResult["status"];
  severity?: SimulationSystemDraftPlanningSnapshotDiffViewModel["severity"];
  targetChanged?: boolean;
  totalChangeCount?: number;
}

export interface SimulationSystemDraftPlanningReportValidationResult {
  issueCount: number;
  issues: string[];
  report?: SimulationSystemDraftPlanningReport;
  status: "accepted" | "rejected";
}

export interface SimulationSystemDraftPlanningReportOptions {
  closedLoopAudit?: SimulationSystemDraftPlanningClosedLoopAuditViewModel;
  closedLoop?: SimulationSystemDraftPlanningClosedLoopReceipt;
}

export function parseSimulationSystemDraftPlanningReport(
  reportJson: string
): SimulationSystemDraftPlanningReportValidationResult {
  try {
    return validateSimulationSystemDraftPlanningReport(JSON.parse(reportJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["simulation planning report is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningReport(
  value: unknown
): SimulationSystemDraftPlanningReportValidationResult {
  const issues = reportIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : { issueCount: 0, issues, report: value as SimulationSystemDraftPlanningReport, status: "accepted" };
}

export function buildSimulationSystemDraftPlanningReport(
  data: SimulationSystemDraftPlanningPanelData,
  options: SimulationSystemDraftPlanningReportOptions = {}
): SimulationSystemDraftPlanningReport {
  return {
    closedLoopAudit: options.closedLoopAudit,
    closedLoop: options.closedLoop,
    counts: {
      actionCount: data.viewModel.actionCount,
      blockedSurfaceCount: data.viewModel.blockedSurfaceCount,
      fixtureCount: data.viewModel.fixtureCount,
      profileCount: data.viewModel.profileCount,
      readySurfaceCount: data.viewModel.readySurfaceCount
    },
    generatedAt: data.generatedAt,
    kind: "simulation_system_draft_planning_report",
    readiness: {
      blockerCount: data.pipeline.readiness.blockers.length,
      blockedSurfaces: data.pipeline.readiness.blockedSurfaces.map((surface) => surface.surface),
      readySurfaces: data.pipeline.readiness.readySurfaces,
      requiredSurfaces: data.pipeline.readiness.requiredSurfaces,
      status: data.pipeline.readiness.status,
      warningCount: data.pipeline.readiness.gapWarnings.length
    },
    regression: regressionReport(data),
    snapshot: data.pipeline.snapshot,
    status: data.viewModel.status,
    targetLevel: data.viewModel.targetLevel,
    version: 1
  };
}

function regressionReport(
  data: SimulationSystemDraftPlanningPanelData
): SimulationSystemDraftPlanningReportRegression | undefined {
  if (!data.pipeline.diffViewModel && !data.pipeline.policy) return undefined;
  return {
    baselineSource: data.baseline?.source,
    diff: data.pipeline.diffViewModel,
    policy: data.pipeline.policy,
    summary: regressionSummary(data)
  };
}

function regressionSummary(
  data: SimulationSystemDraftPlanningPanelData
): SimulationSystemDraftPlanningReportRegressionSummary {
  return {
    allowMerge: data.pipeline.policy?.allowMerge,
    policyStatus: data.pipeline.policy?.status,
    severity: data.pipeline.diffViewModel?.severity,
    targetChanged: data.pipeline.diffViewModel?.targetChanged,
    totalChangeCount: data.pipeline.diffViewModel?.totalChangeCount
  };
}

function reportIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["simulation planning report must be an object"];

  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_planning_report") {
    issues.push("simulation planning report kind is invalid");
  }
  if (value.version !== 1) issues.push("simulation planning report version must be 1");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isString(value.status)) issues.push("status must be a string");
  if (!isString(value.targetLevel)) issues.push("targetLevel must be a string");
  const counts = value.counts;
  const readiness = value.readiness;
  issues.push(...(isRecord(counts) ? countIssues(counts) : ["counts must be an object"]));
  issues.push(...(isRecord(readiness) ? readinessIssues(readiness) : ["readiness must be an object"]));
  if (issues.length > 0) return issues;

  const snapshot = validateSimulationSystemDraftPlanningBaseline(value.snapshot);
  issues.push(...snapshot.issues.map((issue) => `snapshot: ${issue}`));
  if (value.regression !== undefined && !isRecord(value.regression)) {
    issues.push("regression must be an object");
  } else if (isRecord(value.regression)) {
    issues.push(...regressionIssues(value.regression));
  }
  if (value.closedLoop !== undefined) {
    const closedLoop = validateSimulationSystemDraftPlanningClosedLoopReceipt(value.closedLoop);
    issues.push(...closedLoop.issues);
  }
  if (value.closedLoopAudit !== undefined) {
    if (value.closedLoop === undefined) {
      issues.push("closedLoopAudit requires closedLoop receipt");
    }
    issues.push(...(isRecord(value.closedLoopAudit)
      ? closedLoopAuditIssues(value.closedLoopAudit)
      : ["closedLoopAudit must be an object"]));
  }
  return issues;
}

function countIssues(value: Record<string, unknown>): string[] {
  return [
    "actionCount",
    "blockedSurfaceCount",
    "fixtureCount",
    "profileCount",
    "readySurfaceCount"
  ].flatMap((key) => isNonNegativeInteger(value[key]) ? [] : [`counts.${key} must be a non-negative integer`]);
}

function readinessIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (!isNonNegativeInteger(value.blockerCount)) issues.push("readiness.blockerCount must be a non-negative integer");
  if (!isNonNegativeInteger(value.warningCount)) issues.push("readiness.warningCount must be a non-negative integer");
  if (!Array.isArray(value.blockedSurfaces)) issues.push("readiness.blockedSurfaces must be an array");
  if (!Array.isArray(value.readySurfaces)) issues.push("readiness.readySurfaces must be an array");
  if (!Array.isArray(value.requiredSurfaces)) issues.push("readiness.requiredSurfaces must be an array");
  if (!isString(value.status)) issues.push("readiness.status must be a string");
  return issues;
}

function regressionIssues(value: Record<string, unknown>): string[] {
  const summary = value.summary;
  if (!isRecord(summary)) return [];
  const issues: string[] = [];
  const diff = isRecord(value.diff) ? value.diff : undefined;
  const policy = isRecord(value.policy) ? value.policy : undefined;

  if (policy && summary.allowMerge !== undefined && summary.allowMerge !== policy.allowMerge) {
    issues.push("regression.summary.allowMerge must match policy.allowMerge");
  }
  if (policy && summary.policyStatus !== undefined && summary.policyStatus !== policy.status) {
    issues.push("regression.summary.policyStatus must match policy.status");
  }
  if (diff && summary.severity !== undefined && summary.severity !== diff.severity) {
    issues.push("regression.summary.severity must match diff.severity");
  }
  if (diff && summary.targetChanged !== undefined && summary.targetChanged !== diff.targetChanged) {
    issues.push("regression.summary.targetChanged must match diff.targetChanged");
  }
  if (diff && summary.totalChangeCount !== undefined && summary.totalChangeCount !== diff.totalChangeCount) {
    issues.push("regression.summary.totalChangeCount must match diff.totalChangeCount");
  }
  return issues;
}

function closedLoopAuditIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (typeof value.allowMerge !== "boolean") issues.push("closedLoopAudit.allowMerge must be a boolean");
  if (!isNonNegativeInteger(value.counterChangeCount)) {
    issues.push("closedLoopAudit.counterChangeCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.issueCount)) {
    issues.push("closedLoopAudit.issueCount must be a non-negative integer");
  }
  if (!Array.isArray(value.messages)) issues.push("closedLoopAudit.messages must be an array");
  if (!isClosedLoopAuditPrimaryAction(value.primaryAction)) {
    issues.push("closedLoopAudit.primaryAction is invalid");
  }
  if (!isClosedLoopAuditSeverity(value.severity)) issues.push("closedLoopAudit.severity is invalid");
  if (!isClosedLoopAuditStatus(value.status)) issues.push("closedLoopAudit.status is invalid");
  if (typeof value.stopReasonChanged !== "boolean") {
    issues.push("closedLoopAudit.stopReasonChanged must be a boolean");
  }
  if (!isNonNegativeInteger(value.summaryChangeCount)) {
    issues.push("closedLoopAudit.summaryChangeCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.surfaceChangeCount)) {
    issues.push("closedLoopAudit.surfaceChangeCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.totalChangeCount)) {
    issues.push("closedLoopAudit.totalChangeCount must be a non-negative integer");
  }
  if (value.policyStatus !== undefined && !isRegressionStatus(value.policyStatus)) {
    issues.push("closedLoopAudit.policyStatus is invalid");
  }
  if (isNonNegativeInteger(value.counterChangeCount)
    && isNonNegativeInteger(value.surfaceChangeCount)
    && isNonNegativeInteger(value.summaryChangeCount)
    && isNonNegativeInteger(value.totalChangeCount)
    && value.counterChangeCount + value.surfaceChangeCount + value.summaryChangeCount > value.totalChangeCount) {
    issues.push("closedLoopAudit totalChangeCount must cover surface, counter, and summary changes");
  }
  return issues;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isClosedLoopAuditPrimaryAction(value: unknown): boolean {
  return value === "inspect_issues"
    || value === "capture_baseline"
    || value === "review_receipt_changes"
    || value === "accept_receipt";
}

function isClosedLoopAuditSeverity(value: unknown): boolean {
  return value === "none" || value === "info" || value === "warning" || value === "critical";
}

function isClosedLoopAuditStatus(value: unknown): boolean {
  return value === "accepted" || value === "no_baseline" || value === "rejected";
}

function isRegressionStatus(value: unknown): boolean {
  return value === "pass" || value === "warn" || value === "fail";
}
