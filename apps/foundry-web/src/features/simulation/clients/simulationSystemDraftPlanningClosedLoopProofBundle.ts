import type {
  SimulationSystemDraftPlanningClosedLoopProofRun
} from "./simulationSystemDraftPlanningClosedLoopProof";
import {
  summarizeSimulationSystemDraftPlanningClosedLoopProof,
  type SimulationSystemDraftPlanningClosedLoopProofSummary
} from "./simulationSystemDraftPlanningClosedLoopProofSummary";
import {
  validateSimulationSystemDraftPlanningReport,
  type SimulationSystemDraftPlanningReport
} from "./simulationSystemDraftPlanningReport";
import {
  validateSimulationSystemDraftPlanningReportClosedLoopGateReport,
  type SimulationSystemDraftPlanningReportClosedLoopGateReport
} from "./simulationSystemDraftPlanningReportClosedLoopGateReport";

export interface SimulationSystemDraftPlanningClosedLoopProofBundle {
  gateReport?: SimulationSystemDraftPlanningReportClosedLoopGateReport;
  generatedAt: string;
  issueCount: number;
  issues: string[];
  kind: "simulation_system_draft_closed_loop_proof_bundle";
  report?: SimulationSystemDraftPlanningReport;
  status: "accepted" | "rejected";
  summary: SimulationSystemDraftPlanningClosedLoopProofSummary;
  version: 1;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleValidationResult {
  bundle?: SimulationSystemDraftPlanningClosedLoopProofBundle;
  issueCount: number;
  issues: string[];
  status: "accepted" | "rejected";
}

export function buildSimulationSystemDraftPlanningClosedLoopProofBundle(
  proof: SimulationSystemDraftPlanningClosedLoopProofRun,
  generatedAt: string
): SimulationSystemDraftPlanningClosedLoopProofBundle {
  return {
    gateReport: proof.gateReportRun?.gateReport,
    generatedAt,
    issueCount: proof.issueCount,
    issues: proof.issues,
    kind: "simulation_system_draft_closed_loop_proof_bundle",
    report: proof.report,
    status: proof.status,
    summary: summarizeSimulationSystemDraftPlanningClosedLoopProof(proof),
    version: 1
  };
}

export function parseSimulationSystemDraftPlanningClosedLoopProofBundle(
  bundleJson: string
): SimulationSystemDraftPlanningClosedLoopProofBundleValidationResult {
  try {
    return validateSimulationSystemDraftPlanningClosedLoopProofBundle(JSON.parse(bundleJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["closed-loop proof bundle is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningClosedLoopProofBundle(
  value: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleValidationResult {
  const issues = proofBundleIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      bundle: value as SimulationSystemDraftPlanningClosedLoopProofBundle,
      issueCount: 0,
      issues,
      status: "accepted"
    };
}

function proofBundleIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["closed-loop proof bundle must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_proof_bundle") {
    issues.push("closed-loop proof bundle kind is invalid");
  }
  if (value.version !== 1) issues.push("closed-loop proof bundle version must be 1");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isProofStatus(value.status)) issues.push("status is invalid");
  if (!isNonNegativeInteger(value.issueCount)) issues.push("issueCount must be a non-negative integer");
  if (!Array.isArray(value.issues)) issues.push("issues must be an array");
  issues.push(...(isRecord(value.summary) ? summaryIssues(value.summary) : ["summary must be an object"]));
  if (value.report !== undefined) {
    issues.push(...validateSimulationSystemDraftPlanningReport(value.report).issues.map((issue) => `report: ${issue}`));
  }
  if (value.gateReport !== undefined) {
    issues.push(...validateSimulationSystemDraftPlanningReportClosedLoopGateReport(value.gateReport).issues
      .map((issue) => `gateReport: ${issue}`));
  }
  issues.push(...proofBundleConsistencyIssues(value));
  return issues;
}

function proofBundleConsistencyIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (isNonNegativeInteger(value.issueCount) && Array.isArray(value.issues) && value.issueCount !== value.issues.length) {
    issues.push("issueCount must match issues length");
  }
  if (value.status === "accepted" && !isRecord(value.report)) {
    issues.push("accepted proof bundles require a report");
  }
  if (value.status === "accepted" && !isRecord(value.gateReport)) {
    issues.push("accepted proof bundles require a gateReport");
  }
  if (isRecord(value.summary)) {
    if (typeof value.summary.hasReport === "boolean" && value.summary.hasReport !== isRecord(value.report)) {
      issues.push("summary.hasReport must match report presence");
    }
    if (typeof value.summary.hasGateReport === "boolean" && value.summary.hasGateReport !== isRecord(value.gateReport)) {
      issues.push("summary.hasGateReport must match gateReport presence");
    }
  }
  return issues;
}

function summaryIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (typeof value.allowMerge !== "boolean") issues.push("summary.allowMerge must be a boolean");
  if (!isGateStatus(value.gateStatus)) issues.push("summary.gateStatus is invalid");
  if (typeof value.hasGateReport !== "boolean") issues.push("summary.hasGateReport must be a boolean");
  if (typeof value.hasReport !== "boolean") issues.push("summary.hasReport must be a boolean");
  if (!isNonNegativeInteger(value.issueCount)) issues.push("summary.issueCount must be a non-negative integer");
  if (!Array.isArray(value.messages)) issues.push("summary.messages must be an array");
  if (!isString(value.primaryAction)) issues.push("summary.primaryAction must be a string");
  if (value.committedTickCount !== undefined && !isNonNegativeInteger(value.committedTickCount)) {
    issues.push("summary.committedTickCount must be a non-negative integer");
  }
  if (value.lastCommittedTick !== undefined && !isNonNegativeInteger(value.lastCommittedTick)) {
    issues.push("summary.lastCommittedTick must be a non-negative integer");
  }
  if (value.ledgerAuthority !== undefined && value.ledgerAuthority !== "backend_ledger") {
    issues.push("summary.ledgerAuthority is invalid");
  }
  if (value.tickAuthority !== undefined && value.tickAuthority !== "backend_ledger") {
    issues.push("summary.tickAuthority is invalid");
  }
  if (value.workerCallbackCommitCount !== undefined && !isNonNegativeInteger(value.workerCallbackCommitCount)) {
    issues.push("summary.workerCallbackCommitCount must be a non-negative integer");
  }
  if (value.workerWriteStepCount !== undefined && !isNonNegativeInteger(value.workerWriteStepCount)) {
    issues.push("summary.workerWriteStepCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.summaryChangeCount)) {
    issues.push("summary.summaryChangeCount must be a non-negative integer");
  }
  if (!isNonNegativeInteger(value.totalChangeCount)) {
    issues.push("summary.totalChangeCount must be a non-negative integer");
  }
  if (isNonNegativeInteger(value.summaryChangeCount)
    && isNonNegativeInteger(value.totalChangeCount)
    && value.summaryChangeCount > value.totalChangeCount) {
    issues.push("summary.totalChangeCount must cover summary changes");
  }
  if (value.auditStatus !== undefined && !isProofStatus(value.auditStatus)) issues.push("summary.auditStatus is invalid");
  if (value.generatedAt !== undefined && !isString(value.generatedAt)) issues.push("summary.generatedAt must be a string");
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

function isProofStatus(value: unknown): boolean {
  return value === "accepted" || value === "rejected";
}

function isGateStatus(value: unknown): boolean {
  return value === "allow" || value === "block" || value === "review";
}
