import type { SimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  assembleSimulationSystemDraftPlanningReportWithClosedLoop,
  assembleSimulationSystemDraftPlanningReportWithClosedLoopJson,
  type SimulationSystemDraftPlanningReportAssemblyResult
} from "./simulationSystemDraftPlanningReportAssembly";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import {
  buildSimulationSystemDraftPlanningReport,
  type SimulationSystemDraftPlanningReport
} from "./simulationSystemDraftPlanningReport";
import {
  runSimulationSystemDraftPlanningReportClosedLoopGateReport,
  type SimulationSystemDraftPlanningReportClosedLoopGateReportRun
} from "./simulationSystemDraftPlanningReportClosedLoopGateReportRunner";
import {
  validateSimulationSystemDraftPlanningReportClosedLoopGateReport
} from "./simulationSystemDraftPlanningReportClosedLoopGateReport";

export interface SimulationSystemDraftPlanningClosedLoopProofInput {
  baselineClosedLoop?: SimulationSystemDraftPlanningClosedLoopReceipt;
  currentClosedLoop: SimulationSystemDraftPlanningClosedLoopReceipt;
  data: SimulationSystemDraftPlanningPanelData;
}

export interface SimulationSystemDraftPlanningClosedLoopProofJsonInput {
  baselineClosedLoopJson?: string;
  currentClosedLoopJson: string;
  data: SimulationSystemDraftPlanningPanelData;
}

export interface SimulationSystemDraftPlanningClosedLoopProofOptions {
  generatedAt: string;
}

export interface SimulationSystemDraftPlanningClosedLoopProofRun {
  assembly: SimulationSystemDraftPlanningReportAssemblyResult;
  gateReportRun?: SimulationSystemDraftPlanningReportClosedLoopGateReportRun;
  issueCount: number;
  issues: string[];
  report?: SimulationSystemDraftPlanningReport;
  status: "accepted" | "rejected";
}

export function runSimulationSystemDraftPlanningClosedLoopProof(
  input: SimulationSystemDraftPlanningClosedLoopProofInput,
  options: SimulationSystemDraftPlanningClosedLoopProofOptions
): SimulationSystemDraftPlanningClosedLoopProofRun {
  return proofRunFromAssembly(input.data, assembleSimulationSystemDraftPlanningReportWithClosedLoop(input), options);
}

export function runSimulationSystemDraftPlanningClosedLoopProofJson(
  input: SimulationSystemDraftPlanningClosedLoopProofJsonInput,
  options: SimulationSystemDraftPlanningClosedLoopProofOptions
): SimulationSystemDraftPlanningClosedLoopProofRun {
  return proofRunFromAssembly(input.data, assembleSimulationSystemDraftPlanningReportWithClosedLoopJson(input), options);
}

function proofRunFromAssembly(
  data: SimulationSystemDraftPlanningPanelData,
  assembly: SimulationSystemDraftPlanningReportAssemblyResult,
  options: SimulationSystemDraftPlanningClosedLoopProofOptions
): SimulationSystemDraftPlanningClosedLoopProofRun {
  if (assembly.status === "rejected" || !assembly.report) {
    return {
      assembly,
      issueCount: assembly.issueCount,
      issues: assembly.issues,
      status: "rejected"
    };
  }

  const gateReportRun = runSimulationSystemDraftPlanningReportClosedLoopGateReport({
    baselineReport: assembly.audit?.baseline
      ? buildSimulationSystemDraftPlanningReport(data, { closedLoop: assembly.audit.baseline })
      : undefined,
    currentReport: assembly.report
  }, options);
  const gateReportValidation = validateSimulationSystemDraftPlanningReportClosedLoopGateReport(gateReportRun.gateReport);
  if (gateReportValidation.status === "rejected") {
    return {
      assembly,
      gateReportRun,
      issueCount: gateReportValidation.issueCount,
      issues: gateReportValidation.issues,
      report: assembly.report,
      status: "rejected"
    };
  }

  return {
    assembly,
    gateReportRun,
    issueCount: gateReportRun.gateReport.issueCount,
    issues: gateReportRun.gateReport.issues,
    report: assembly.report,
    status: gateReportRun.gateReport.auditStatus
  };
}
