import {
  buildSimulationSystemDraftPlanningReportClosedLoopGateReport,
  type SimulationSystemDraftPlanningReportClosedLoopGateReport
} from "./simulationSystemDraftPlanningReportClosedLoopGateReport";
import {
  runSimulationSystemDraftPlanningReportClosedLoopGate,
  runSimulationSystemDraftPlanningReportClosedLoopGateJson,
  type SimulationSystemDraftPlanningReportClosedLoopGateRun
} from "./simulationSystemDraftPlanningReportClosedLoopGateRunner";
import type {
  SimulationSystemDraftPlanningReportClosedLoopAuditInput,
  SimulationSystemDraftPlanningReportClosedLoopAuditJsonInput
} from "./simulationSystemDraftPlanningReportClosedLoopAudit";

export interface SimulationSystemDraftPlanningReportClosedLoopGateReportRun {
  gateReport: SimulationSystemDraftPlanningReportClosedLoopGateReport;
  gateRun: SimulationSystemDraftPlanningReportClosedLoopGateRun;
}

export interface SimulationSystemDraftPlanningReportClosedLoopGateReportRunOptions {
  generatedAt: string;
}

export function runSimulationSystemDraftPlanningReportClosedLoopGateReport(
  input: SimulationSystemDraftPlanningReportClosedLoopAuditInput,
  options: SimulationSystemDraftPlanningReportClosedLoopGateReportRunOptions
): SimulationSystemDraftPlanningReportClosedLoopGateReportRun {
  return gateReportRunFromGateRun(runSimulationSystemDraftPlanningReportClosedLoopGate(input), options);
}

export function runSimulationSystemDraftPlanningReportClosedLoopGateReportJson(
  input: SimulationSystemDraftPlanningReportClosedLoopAuditJsonInput,
  options: SimulationSystemDraftPlanningReportClosedLoopGateReportRunOptions
): SimulationSystemDraftPlanningReportClosedLoopGateReportRun {
  return gateReportRunFromGateRun(runSimulationSystemDraftPlanningReportClosedLoopGateJson(input), options);
}

function gateReportRunFromGateRun(
  gateRun: SimulationSystemDraftPlanningReportClosedLoopGateRun,
  options: SimulationSystemDraftPlanningReportClosedLoopGateReportRunOptions
): SimulationSystemDraftPlanningReportClosedLoopGateReportRun {
  return {
    gateReport: buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun, options),
    gateRun
  };
}
