import type { SimulationMinimalClosedLoopReport } from "./simulationMinimalClosedLoopReport";

export type SimulationMinimalClosedLoopDecisionAction =
  | "fix_request"
  | "load_readiness"
  | "resolve_readiness"
  | "run"
  | "inspect_result";

export interface SimulationMinimalClosedLoopDecision {
  action: SimulationMinimalClosedLoopDecisionAction;
  blockers: string[];
  canProceed: boolean;
  warnings: string[];
}

export function decideSimulationMinimalClosedLoopNextAction(
  report: SimulationMinimalClosedLoopReport
): SimulationMinimalClosedLoopDecision {
  if (report.status === "completed") {
    return decision("inspect_result", true, [], report.readiness?.warnings ?? []);
  }
  if (report.preview.hasRequestIssues) {
    return decision("fix_request", false, report.preview.requestIssues, report.readiness?.warnings ?? []);
  }
  if (report.stage === "preview") {
    return decision("load_readiness", true, [], report.readiness?.warnings ?? []);
  }
  if (report.status === "blocked") {
    return decision(
      "resolve_readiness",
      false,
      report.readiness?.blockers ?? [],
      report.readiness?.warnings ?? []
    );
  }
  return decision("run", report.canMutate, [], report.readiness?.warnings ?? []);
}

function decision(
  action: SimulationMinimalClosedLoopDecisionAction,
  canProceed: boolean,
  blockers: string[],
  warnings: string[]
): SimulationMinimalClosedLoopDecision {
  return {
    action,
    blockers,
    canProceed,
    warnings
  };
}
