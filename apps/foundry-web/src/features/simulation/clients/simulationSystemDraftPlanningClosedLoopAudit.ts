import {
  diffSimulationSystemDraftPlanningClosedLoopReceipts,
  parseSimulationSystemDraftPlanningClosedLoopReceipt,
  validateSimulationSystemDraftPlanningClosedLoopReceipt,
  type SimulationSystemDraftPlanningClosedLoopReceipt,
  type SimulationSystemDraftPlanningClosedLoopReceiptDiff,
  type SimulationSystemDraftPlanningClosedLoopReceiptValidationResult
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopPolicy,
  type SimulationSystemDraftPlanningClosedLoopPolicyResult
} from "./simulationSystemDraftPlanningClosedLoopPolicy";

export type SimulationSystemDraftPlanningClosedLoopAuditStatus =
  | "accepted"
  | "no_baseline"
  | "rejected";

export interface SimulationSystemDraftPlanningClosedLoopAudit {
  baseline?: SimulationSystemDraftPlanningClosedLoopReceipt;
  current?: SimulationSystemDraftPlanningClosedLoopReceipt;
  diff?: SimulationSystemDraftPlanningClosedLoopReceiptDiff;
  issueCount: number;
  issues: string[];
  policy?: SimulationSystemDraftPlanningClosedLoopPolicyResult;
  status: SimulationSystemDraftPlanningClosedLoopAuditStatus;
}

export interface SimulationSystemDraftPlanningClosedLoopAuditInput {
  baseline?: unknown;
  current: unknown;
}

export interface SimulationSystemDraftPlanningClosedLoopAuditJsonInput {
  baselineJson?: string;
  currentJson: string;
}

export function auditSimulationSystemDraftPlanningClosedLoopReceipts(
  input: SimulationSystemDraftPlanningClosedLoopAuditInput
): SimulationSystemDraftPlanningClosedLoopAudit {
  return auditValidatedReceipts({
    baseline: input.baseline === undefined
      ? undefined
      : validateSimulationSystemDraftPlanningClosedLoopReceipt(input.baseline),
    current: validateSimulationSystemDraftPlanningClosedLoopReceipt(input.current)
  });
}

export function auditSimulationSystemDraftPlanningClosedLoopReceiptJson(
  input: SimulationSystemDraftPlanningClosedLoopAuditJsonInput
): SimulationSystemDraftPlanningClosedLoopAudit {
  return auditValidatedReceipts({
    baseline: input.baselineJson === undefined
      ? undefined
      : parseSimulationSystemDraftPlanningClosedLoopReceipt(input.baselineJson),
    current: parseSimulationSystemDraftPlanningClosedLoopReceipt(input.currentJson)
  });
}

function auditValidatedReceipts(input: {
  baseline?: SimulationSystemDraftPlanningClosedLoopReceiptValidationResult;
  current: SimulationSystemDraftPlanningClosedLoopReceiptValidationResult;
}): SimulationSystemDraftPlanningClosedLoopAudit {
  const issues = [
    ...prefixedIssues("baseline", input.baseline?.issues ?? []),
    ...prefixedIssues("current", input.current.issues)
  ];
  if (issues.length > 0 || !input.current.receipt) {
    return {
      issueCount: issues.length,
      issues,
      status: "rejected"
    };
  }
  if (!input.baseline?.receipt) {
    return {
      current: input.current.receipt,
      issueCount: 0,
      issues: [],
      policy: {
        allowMerge: true,
        reasons: ["simulation closed-loop baseline not supplied"],
        status: "pass"
      },
      status: "no_baseline"
    };
  }

  const diff = diffSimulationSystemDraftPlanningClosedLoopReceipts(input.baseline.receipt, input.current.receipt);
  return {
    baseline: input.baseline.receipt,
    current: input.current.receipt,
    diff,
    issueCount: 0,
    issues: [],
    policy: evaluateSimulationSystemDraftPlanningClosedLoopPolicy(diff),
    status: "accepted"
  };
}

function prefixedIssues(prefix: string, issues: string[]): string[] {
  return issues.map((issue) => `${prefix}: ${issue}`);
}
