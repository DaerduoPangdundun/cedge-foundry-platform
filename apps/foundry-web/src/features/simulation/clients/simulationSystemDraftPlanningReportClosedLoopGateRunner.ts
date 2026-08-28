import {
  auditSimulationSystemDraftPlanningReportClosedLoop,
  auditSimulationSystemDraftPlanningReportClosedLoopJson,
  type SimulationSystemDraftPlanningReportClosedLoopAuditInput,
  type SimulationSystemDraftPlanningReportClosedLoopAuditJsonInput,
  type SimulationSystemDraftPlanningReportClosedLoopAuditResult
} from "./simulationSystemDraftPlanningReportClosedLoopAudit";
import {
  gateSimulationSystemDraftPlanningReportClosedLoopAudit,
  type SimulationSystemDraftPlanningReportClosedLoopGate
} from "./simulationSystemDraftPlanningReportClosedLoopGate";

export interface SimulationSystemDraftPlanningReportClosedLoopGateRun {
  auditResult: SimulationSystemDraftPlanningReportClosedLoopAuditResult;
  gate: SimulationSystemDraftPlanningReportClosedLoopGate;
}

export function runSimulationSystemDraftPlanningReportClosedLoopGate(
  input: SimulationSystemDraftPlanningReportClosedLoopAuditInput
): SimulationSystemDraftPlanningReportClosedLoopGateRun {
  return gateRunFromAuditResult(auditSimulationSystemDraftPlanningReportClosedLoop(input));
}

export function runSimulationSystemDraftPlanningReportClosedLoopGateJson(
  input: SimulationSystemDraftPlanningReportClosedLoopAuditJsonInput
): SimulationSystemDraftPlanningReportClosedLoopGateRun {
  return gateRunFromAuditResult(auditSimulationSystemDraftPlanningReportClosedLoopJson(input));
}

function gateRunFromAuditResult(
  auditResult: SimulationSystemDraftPlanningReportClosedLoopAuditResult
): SimulationSystemDraftPlanningReportClosedLoopGateRun {
  return {
    auditResult,
    gate: gateSimulationSystemDraftPlanningReportClosedLoopAudit(auditResult)
  };
}
