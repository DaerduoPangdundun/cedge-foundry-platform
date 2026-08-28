import type {
  SimulationSystemDraftPlanningClosedLoopProofRun
} from "./simulationSystemDraftPlanningClosedLoopProof";
import type {
  SimulationMinimalClosedLoopSummary
} from "./simulationMinimalClosedLoopSummary";
import type {
  SimulationSystemDraftPlanningReportClosedLoopGateStatus
} from "./simulationSystemDraftPlanningReportClosedLoopGate";

export interface SimulationSystemDraftPlanningClosedLoopProofSummary {
  allowMerge: boolean;
  auditStatus?: "accepted" | "rejected";
  generatedAt?: string;
  gateStatus: SimulationSystemDraftPlanningReportClosedLoopGateStatus;
  hasGateReport: boolean;
  hasReport: boolean;
  issueCount: number;
  committedTickCount?: number;
  lastCommittedTick?: number;
  ledgerAuthority?: SimulationMinimalClosedLoopSummary["ledgerAuthority"];
  messages: string[];
  primaryAction: string;
  summaryChangeCount: number;
  tickAuthority?: SimulationMinimalClosedLoopSummary["tickAuthority"];
  totalChangeCount: number;
  workerCallbackCommitCount?: number;
  workerWriteStepCount?: number;
}

export function summarizeSimulationSystemDraftPlanningClosedLoopProof(
  proof: SimulationSystemDraftPlanningClosedLoopProofRun
): SimulationSystemDraftPlanningClosedLoopProofSummary {
  const gateReport = proof.gateReportRun?.gateReport;
  const evidenceSummary = proofEvidenceSummary(proof);
  if (!gateReport) {
    return {
      allowMerge: false,
      gateStatus: "block",
      hasGateReport: false,
      hasReport: Boolean(proof.report),
      issueCount: proof.issueCount,
      ...evidenceSummary,
      messages: proof.issues,
      primaryAction: "inspect_issues",
      summaryChangeCount: 0,
      totalChangeCount: 0
    };
  }

  return {
    allowMerge: gateReport.gate.allowMerge,
    auditStatus: gateReport.auditStatus,
    generatedAt: gateReport.generatedAt,
    gateStatus: gateReport.gate.status,
    hasGateReport: true,
    hasReport: Boolean(proof.report),
    issueCount: gateReport.issueCount,
    ...evidenceSummary,
    messages: gateReport.gate.reasons.length > 0 ? gateReport.gate.reasons : gateReport.issues,
    primaryAction: gateReport.gate.suggestedAction,
    summaryChangeCount: gateReport.auditSummary.summaryChangeCount,
    totalChangeCount: gateReport.auditSummary.totalChangeCount
  };
}

function proofEvidenceSummary(
  proof: SimulationSystemDraftPlanningClosedLoopProofRun
): Partial<Pick<
  SimulationSystemDraftPlanningClosedLoopProofSummary,
  | "committedTickCount"
  | "lastCommittedTick"
  | "ledgerAuthority"
  | "tickAuthority"
  | "workerCallbackCommitCount"
  | "workerWriteStepCount"
>> {
  const summary = proof.assembly.audit?.current?.resultSummary;
  if (!summary) return {};
  return {
    ...(summary.committedTickCount !== undefined ? { committedTickCount: summary.committedTickCount } : {}),
    ...(summary.lastCommittedTick !== undefined ? { lastCommittedTick: summary.lastCommittedTick } : {}),
    ...(summary.ledgerAuthority ? { ledgerAuthority: summary.ledgerAuthority } : {}),
    ...(summary.tickAuthority ? { tickAuthority: summary.tickAuthority } : {}),
    workerCallbackCommitCount: summary.workerCallbackCommitCount,
    workerWriteStepCount: summary.workerWriteStepCount
  };
}
