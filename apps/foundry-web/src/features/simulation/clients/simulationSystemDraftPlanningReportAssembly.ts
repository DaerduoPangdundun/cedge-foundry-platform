import type { SimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  auditSimulationSystemDraftPlanningClosedLoopReceiptJson,
  auditSimulationSystemDraftPlanningClosedLoopReceipts,
  type SimulationSystemDraftPlanningClosedLoopAudit
} from "./simulationSystemDraftPlanningClosedLoopAudit";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopAudit,
  type SimulationSystemDraftPlanningClosedLoopAuditViewModel
} from "./simulationSystemDraftPlanningClosedLoopAuditViewModel";
import {
  buildSimulationSystemDraftPlanningReport,
  type SimulationSystemDraftPlanningReport
} from "./simulationSystemDraftPlanningReport";

export interface SimulationSystemDraftPlanningReportAssemblyInput {
  baselineClosedLoop?: SimulationSystemDraftPlanningClosedLoopReceipt;
  currentClosedLoop: SimulationSystemDraftPlanningClosedLoopReceipt;
  data: SimulationSystemDraftPlanningPanelData;
}

export interface SimulationSystemDraftPlanningReportAssemblyJsonInput {
  baselineClosedLoopJson?: string;
  currentClosedLoopJson: string;
  data: SimulationSystemDraftPlanningPanelData;
}

export interface SimulationSystemDraftPlanningReportAssemblyResult {
  audit?: SimulationSystemDraftPlanningClosedLoopAudit;
  auditViewModel?: SimulationSystemDraftPlanningClosedLoopAuditViewModel;
  issueCount: number;
  issues: string[];
  report?: SimulationSystemDraftPlanningReport;
  status: "accepted" | "rejected";
}

export function assembleSimulationSystemDraftPlanningReportWithClosedLoop(
  input: SimulationSystemDraftPlanningReportAssemblyInput
): SimulationSystemDraftPlanningReportAssemblyResult {
  return assembleReport(input.data, input.currentClosedLoop, auditSimulationSystemDraftPlanningClosedLoopReceipts({
    baseline: input.baselineClosedLoop,
    current: input.currentClosedLoop
  }));
}

export function assembleSimulationSystemDraftPlanningReportWithClosedLoopJson(
  input: SimulationSystemDraftPlanningReportAssemblyJsonInput
): SimulationSystemDraftPlanningReportAssemblyResult {
  const audit = auditSimulationSystemDraftPlanningClosedLoopReceiptJson({
    baselineJson: input.baselineClosedLoopJson,
    currentJson: input.currentClosedLoopJson
  });
  return assembleReport(input.data, audit.current, audit);
}

function assembleReport(
  data: SimulationSystemDraftPlanningPanelData,
  currentClosedLoop: SimulationSystemDraftPlanningClosedLoopReceipt | undefined,
  audit: SimulationSystemDraftPlanningClosedLoopAudit
): SimulationSystemDraftPlanningReportAssemblyResult {
  if (audit.status === "rejected" || !currentClosedLoop) {
    return {
      audit,
      issueCount: audit.issueCount,
      issues: audit.issues,
      status: "rejected"
    };
  }

  const auditViewModel = viewModelForSimulationSystemDraftPlanningClosedLoopAudit(audit);
  return {
    audit,
    auditViewModel,
    issueCount: 0,
    issues: [],
    report: buildSimulationSystemDraftPlanningReport(data, {
      closedLoop: currentClosedLoop,
      closedLoopAudit: auditViewModel
    }),
    status: "accepted"
  };
}
