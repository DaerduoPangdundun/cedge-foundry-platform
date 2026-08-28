import {
  summarizeSimulationMinimalClosedLoopControllerRun,
  timelineSimulationMinimalClosedLoopControllerRun,
  type SimulationMinimalClosedLoopControllerRun,
  type SimulationMinimalClosedLoopControllerRunStopReason,
  type SimulationMinimalClosedLoopControllerTimelineItem
} from "./simulationMinimalClosedLoopControllerExecutor";
import type {
  SimulationMinimalClosedLoopReportStage,
  SimulationMinimalClosedLoopReportStatus
} from "./simulationMinimalClosedLoopReport";
import type { SimulationMinimalClosedLoopSummary } from "./simulationMinimalClosedLoopSummary";

export interface SimulationSystemDraftPlanningClosedLoopReceipt {
  blockedStepCount: number;
  finalDecisionAction: string;
  finalReportStage: SimulationMinimalClosedLoopReportStage;
  finalReportStatus: SimulationMinimalClosedLoopReportStatus;
  kind: "simulation_system_draft_closed_loop_receipt";
  readinessStepCount: number;
  requiredSurfaces: string[];
  resultSummary?: SimulationMinimalClosedLoopSummary;
  runStepCount: number;
  status: SimulationMinimalClosedLoopControllerRunStopReason;
  stepCount: number;
  stopReason: SimulationMinimalClosedLoopControllerRunStopReason;
  timeline: SimulationMinimalClosedLoopControllerTimelineItem[];
  version: 1;
}

export interface SimulationSystemDraftPlanningClosedLoopReceiptValidationResult {
  issueCount: number;
  issues: string[];
  receipt?: SimulationSystemDraftPlanningClosedLoopReceipt;
  status: "accepted" | "rejected";
}

export type SimulationSystemDraftPlanningClosedLoopReceiptDiffSeverity =
  | "none"
  | "info"
  | "warning"
  | "critical";

export interface SimulationSystemDraftPlanningClosedLoopReceiptDiff {
  counterChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffCounterChange[];
  hasChanges: boolean;
  severity: SimulationSystemDraftPlanningClosedLoopReceiptDiffSeverity;
  statusChanged: boolean;
  stopReasonChanged: boolean;
  surfaceChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffSurfaceChange[];
  summaryChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffSummaryChange[];
  summaries: string[];
  totalChangeCount: number;
}

export interface SimulationSystemDraftPlanningClosedLoopReceiptDiffCounterChange {
  after: number;
  before: number;
  key: string;
}

export interface SimulationSystemDraftPlanningClosedLoopReceiptDiffSurfaceChange {
  kind: "added" | "removed";
  surface: string;
}

export interface SimulationSystemDraftPlanningClosedLoopReceiptDiffSummaryChange {
  after: number | string | undefined;
  before: number | string | undefined;
  key: string;
}

export function buildSimulationSystemDraftPlanningClosedLoopReceipt(
  run: SimulationMinimalClosedLoopControllerRun
): SimulationSystemDraftPlanningClosedLoopReceipt {
  const summary = summarizeSimulationMinimalClosedLoopControllerRun(run);
  const report = run.finalState.report;
  return {
    blockedStepCount: summary.blockedStepCount,
    finalDecisionAction: summary.finalDecisionAction,
    finalReportStage: report.stage,
    finalReportStatus: report.status,
    kind: "simulation_system_draft_closed_loop_receipt",
    readinessStepCount: summary.readinessStepCount,
    requiredSurfaces: report.preview.requiredSurfaces,
    resultSummary: run.finalState.workflow?.summary,
    runStepCount: summary.runStepCount,
    status: run.stopReason,
    stepCount: summary.stepCount,
    stopReason: run.stopReason,
    timeline: timelineSimulationMinimalClosedLoopControllerRun(run),
    version: 1
  };
}

export function parseSimulationSystemDraftPlanningClosedLoopReceipt(
  receiptJson: string
): SimulationSystemDraftPlanningClosedLoopReceiptValidationResult {
  try {
    return validateSimulationSystemDraftPlanningClosedLoopReceipt(JSON.parse(receiptJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["closedLoop receipt is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningClosedLoopReceipt(
  value: unknown
): SimulationSystemDraftPlanningClosedLoopReceiptValidationResult {
  const issues = closedLoopReceiptIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      receipt: value as SimulationSystemDraftPlanningClosedLoopReceipt,
      status: "accepted"
    };
}

export function diffSimulationSystemDraftPlanningClosedLoopReceipts(
  before: SimulationSystemDraftPlanningClosedLoopReceipt,
  after: SimulationSystemDraftPlanningClosedLoopReceipt
): SimulationSystemDraftPlanningClosedLoopReceiptDiff {
  const statusChanged = before.finalReportStatus !== after.finalReportStatus;
  const stopReasonChanged = before.stopReason !== after.stopReason;
  const surfaceChanges = diffSurfaces(before.requiredSurfaces, after.requiredSurfaces);
  const counterChanges = diffCounters(before, after);
  const summaryChanges = diffSummaryFields(before.resultSummary, after.resultSummary);
  const totalChangeCount = (statusChanged ? 1 : 0)
    + (stopReasonChanged ? 1 : 0)
    + surfaceChanges.length
    + counterChanges.length
    + summaryChanges.length;
  return {
    counterChanges,
    hasChanges: totalChangeCount > 0,
    severity: receiptDiffSeverity(statusChanged, stopReasonChanged, after, surfaceChanges, counterChanges, summaryChanges),
    statusChanged,
    stopReasonChanged,
    surfaceChanges,
    summaryChanges,
    summaries: receiptDiffSummaries(
      statusChanged,
      stopReasonChanged,
      before,
      after,
      surfaceChanges,
      counterChanges,
      summaryChanges
    ),
    totalChangeCount
  };
}

function closedLoopReceiptIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["closedLoop must be an object"];

  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_receipt") {
    issues.push("closedLoop.kind is invalid");
  }
  if (value.version !== 1) issues.push("closedLoop.version must be 1");
  if (!isStopReason(value.status)) issues.push("closedLoop.status is invalid");
  if (!isStopReason(value.stopReason)) issues.push("closedLoop.stopReason is invalid");
  if (isStopReason(value.status) && isStopReason(value.stopReason) && value.status !== value.stopReason) {
    issues.push("closedLoop.status must match stopReason");
  }
  if (!isNonNegativeInteger(value.blockedStepCount)) {
    issues.push("closedLoop.blockedStepCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.readinessStepCount)) {
    issues.push("closedLoop.readinessStepCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.runStepCount)) {
    issues.push("closedLoop.runStepCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.stepCount)) {
    issues.push("closedLoop.stepCount must be a non-negative integer");
  }
  if (!isString(value.finalDecisionAction)) issues.push("closedLoop.finalDecisionAction must be a string");
  if (!isString(value.finalReportStage)) issues.push("closedLoop.finalReportStage must be a string");
  if (!isString(value.finalReportStatus)) issues.push("closedLoop.finalReportStatus must be a string");
  if (!Array.isArray(value.requiredSurfaces)) issues.push("closedLoop.requiredSurfaces must be an array");
  if (!Array.isArray(value.timeline)) {
    issues.push("closedLoop.timeline must be an array");
  } else if (isNonNegativeInteger(value.stepCount) && value.timeline.length !== value.stepCount) {
    issues.push("closedLoop.timeline length must match stepCount");
  }
  if (value.resultSummary !== undefined && !isRecord(value.resultSummary)) {
    issues.push("closedLoop.resultSummary must be an object");
  }
  return issues;
}

function diffSurfaces(
  before: string[],
  after: string[]
): SimulationSystemDraftPlanningClosedLoopReceiptDiffSurfaceChange[] {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return [
    ...after.filter((surface) => !beforeSet.has(surface)).map((surface) => ({ kind: "added" as const, surface })),
    ...before.filter((surface) => !afterSet.has(surface)).map((surface) => ({ kind: "removed" as const, surface }))
  ].sort((left, right) => left.surface.localeCompare(right.surface));
}

function diffCounters(
  before: SimulationSystemDraftPlanningClosedLoopReceipt,
  after: SimulationSystemDraftPlanningClosedLoopReceipt
): SimulationSystemDraftPlanningClosedLoopReceiptDiffCounterChange[] {
  return counterKeys().flatMap((key) => {
    const beforeValue = before[key];
    const afterValue = after[key];
    return beforeValue === afterValue ? [] : [{ after: afterValue, before: beforeValue, key }];
  });
}

function counterKeys(): Array<
  "blockedStepCount" | "readinessStepCount" | "runStepCount" | "stepCount"
> {
  return ["blockedStepCount", "readinessStepCount", "runStepCount", "stepCount"];
}

function diffSummaryFields(
  before: SimulationMinimalClosedLoopSummary | undefined,
  after: SimulationMinimalClosedLoopSummary | undefined
): SimulationSystemDraftPlanningClosedLoopReceiptDiffSummaryChange[] {
  return summaryFieldKeys().flatMap((key) => {
    const beforeValue = before?.[key];
    const afterValue = after?.[key];
    return beforeValue === afterValue ? [] : [{
      after: afterValue,
      before: beforeValue,
      key: `resultSummary.${key}`
    }];
  });
}

function summaryFieldKeys(): Array<
  | "committedTickCount"
  | "lastCommittedTick"
  | "ledgerAuthority"
  | "tickAuthority"
  | "workerCallbackCommitCount"
  | "workerWriteStepCount"
> {
  return [
    "committedTickCount",
    "lastCommittedTick",
    "ledgerAuthority",
    "tickAuthority",
    "workerCallbackCommitCount",
    "workerWriteStepCount"
  ];
}

function receiptDiffSeverity(
  statusChanged: boolean,
  stopReasonChanged: boolean,
  after: SimulationSystemDraftPlanningClosedLoopReceipt,
  surfaceChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffSurfaceChange[],
  counterChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffCounterChange[],
  summaryChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffSummaryChange[]
): SimulationSystemDraftPlanningClosedLoopReceiptDiffSeverity {
  if (after.stopReason === "blocked" || after.finalReportStatus === "blocked") return "critical";
  if (statusChanged || stopReasonChanged || surfaceChanges.some((change) => change.kind === "removed")) {
    return "warning";
  }
  if (summaryChanges.some((change) => isAuthoritySummaryChange(change.key))) return "warning";
  return surfaceChanges.length > 0 || counterChanges.length > 0 || summaryChanges.length > 0 ? "info" : "none";
}

function receiptDiffSummaries(
  statusChanged: boolean,
  stopReasonChanged: boolean,
  before: SimulationSystemDraftPlanningClosedLoopReceipt,
  after: SimulationSystemDraftPlanningClosedLoopReceipt,
  surfaceChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffSurfaceChange[],
  counterChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffCounterChange[],
  summaryChanges: SimulationSystemDraftPlanningClosedLoopReceiptDiffSummaryChange[]
): string[] {
  const summaries: string[] = [];
  if (statusChanged) summaries.push(`closed-loop status changed: ${before.finalReportStatus} -> ${after.finalReportStatus}`);
  if (stopReasonChanged) summaries.push(`closed-loop stopReason changed: ${before.stopReason} -> ${after.stopReason}`);
  summaries.push(...surfaceChanges.map((change) => `surface ${change.kind}: ${change.surface}`));
  summaries.push(...counterChanges.map((change) => `${change.key} changed: ${change.before} -> ${change.after}`));
  summaries.push(...summaryChanges.map((change) => {
    return `${change.key} changed: ${formatDiffValue(change.before)} -> ${formatDiffValue(change.after)}`;
  }));
  return summaries;
}

function isAuthoritySummaryChange(key: string): boolean {
  return key === "resultSummary.ledgerAuthority" || key === "resultSummary.tickAuthority";
}

function formatDiffValue(value: number | string | undefined): string {
  return value === undefined ? "missing" : String(value);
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

function isStopReason(value: unknown): value is SimulationMinimalClosedLoopControllerRunStopReason {
  return value === "blocked" || value === "completed" || value === "max_steps";
}
