import type {
  SimulationSystemDraftPlanningClosedLoopAudit,
  SimulationSystemDraftPlanningClosedLoopAuditStatus
} from "./simulationSystemDraftPlanningClosedLoopAudit";
import type {
  SimulationSystemDraftPlanningClosedLoopReceiptDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export type SimulationSystemDraftPlanningClosedLoopAuditPrimaryAction =
  | "inspect_issues"
  | "capture_baseline"
  | "review_receipt_changes"
  | "accept_receipt";

export interface SimulationSystemDraftPlanningClosedLoopAuditViewModel {
  allowMerge: boolean;
  counterChangeCount: number;
  issueCount: number;
  messages: string[];
  primaryAction: SimulationSystemDraftPlanningClosedLoopAuditPrimaryAction;
  severity: SimulationSystemDraftPlanningClosedLoopReceiptDiffSeverity;
  status: SimulationSystemDraftPlanningClosedLoopAuditStatus;
  stopReasonChanged: boolean;
  summaryChangeCount: number;
  surfaceChangeCount: number;
  totalChangeCount: number;
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
}

export function viewModelForSimulationSystemDraftPlanningClosedLoopAudit(
  audit: SimulationSystemDraftPlanningClosedLoopAudit
): SimulationSystemDraftPlanningClosedLoopAuditViewModel {
  return {
    allowMerge: audit.policy?.allowMerge ?? false,
    counterChangeCount: audit.diff?.counterChanges.length ?? 0,
    issueCount: audit.issueCount,
    messages: auditMessages(audit),
    policyStatus: audit.policy?.status,
    primaryAction: primaryActionForAudit(audit),
    severity: audit.diff?.severity ?? "none",
    status: audit.status,
    stopReasonChanged: audit.diff?.stopReasonChanged ?? false,
    summaryChangeCount: audit.diff?.summaryChanges.length ?? 0,
    surfaceChangeCount: audit.diff?.surfaceChanges.length ?? 0,
    totalChangeCount: audit.diff?.totalChangeCount ?? 0
  };
}

function primaryActionForAudit(
  audit: SimulationSystemDraftPlanningClosedLoopAudit
): SimulationSystemDraftPlanningClosedLoopAuditPrimaryAction {
  if (audit.status === "rejected") return "inspect_issues";
  if (audit.status === "no_baseline") return "capture_baseline";
  if (audit.policy?.status === "warn" || audit.policy?.status === "fail") return "review_receipt_changes";
  return "accept_receipt";
}

function auditMessages(audit: SimulationSystemDraftPlanningClosedLoopAudit): string[] {
  const messages = [
    ...audit.issues,
    ...(audit.policy?.reasons ?? []),
    ...(audit.diff?.summaries ?? [])
  ];
  if (messages.length > 0) return [...new Set(messages)];
  return [`simulation closed-loop audit is ${audit.status}`];
}
