import type {
  SimulationSystemDraftPlanningReportClosedLoopAuditResult
} from "./simulationSystemDraftPlanningReportClosedLoopAudit";

export type SimulationSystemDraftPlanningReportClosedLoopGateStatus =
  | "allow"
  | "block"
  | "review";

export interface SimulationSystemDraftPlanningReportClosedLoopGate {
  allowMerge: boolean;
  reasons: string[];
  status: SimulationSystemDraftPlanningReportClosedLoopGateStatus;
  suggestedAction: string;
}

export function gateSimulationSystemDraftPlanningReportClosedLoopAudit(
  result: SimulationSystemDraftPlanningReportClosedLoopAuditResult
): SimulationSystemDraftPlanningReportClosedLoopGate {
  if (result.status === "rejected") {
    return {
      allowMerge: false,
      reasons: result.issues,
      status: "block",
      suggestedAction: "inspect_issues"
    };
  }
  if (!result.summary.allowMerge || result.summary.severity === "critical") {
    return {
      allowMerge: false,
      reasons: gateReasons(result),
      status: "block",
      suggestedAction: result.summary.primaryAction
    };
  }
  if (result.summary.totalChangeCount > 0 || result.summary.primaryAction === "review_receipt_changes") {
    return {
      allowMerge: true,
      reasons: gateReasons(result),
      status: "review",
      suggestedAction: result.summary.primaryAction
    };
  }
  return {
    allowMerge: true,
    reasons: gateReasons(result),
    status: "allow",
    suggestedAction: result.summary.primaryAction
  };
}

function gateReasons(result: SimulationSystemDraftPlanningReportClosedLoopAuditResult): string[] {
  const messages = result.auditViewModel?.messages ?? result.issues;
  return messages.length > 0 ? messages : [`closed-loop report audit ${result.status}`];
}
