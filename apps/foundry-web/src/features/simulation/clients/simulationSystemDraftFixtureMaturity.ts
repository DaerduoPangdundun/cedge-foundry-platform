import type {
  SimulationSystemDraftFixtureClosedLoopEvaluation,
  SimulationSystemDraftFixtureEvaluationSet,
  SimulationSystemDraftFixturePreviewEvaluation
} from "./simulationSystemDraftFixtureEvaluation";

export type SimulationSystemDraftFixtureMaturityLevel =
  | "blocked"
  | "basic_ready"
  | "derived_ready"
  | "async_ready";

export interface SimulationSystemDraftFixtureMaturity {
  blockers: string[];
  key: SimulationSystemDraftFixturePreviewEvaluation["key"];
  level: SimulationSystemDraftFixtureMaturityLevel;
  profile: string;
  requiredCapability: SimulationSystemDraftFixtureMaturityLevel;
  surfaceCount: number;
}

export interface SimulationSystemDraftFixtureMaturitySet {
  items: SimulationSystemDraftFixtureMaturity[];
  totals: SimulationSystemDraftFixtureMaturityTotals;
}

export interface SimulationSystemDraftFixtureMaturityTotals {
  asyncReadyCount: number;
  basicReadyCount: number;
  blockedCount: number;
  derivedReadyCount: number;
  fixtureCount: number;
}

export function classifySimulationSystemDraftFixtureMaturity(
  evaluation: SimulationSystemDraftFixturePreviewEvaluation | SimulationSystemDraftFixtureClosedLoopEvaluation
): SimulationSystemDraftFixtureMaturity {
  const blockers = maturityBlockers(evaluation);
  const requiredCapability = requiredCapabilityForEvaluation(evaluation);
  return {
    blockers,
    key: evaluation.key,
    level: blockers.length > 0 ? "blocked" : requiredCapability,
    profile: evaluation.profile,
    requiredCapability,
    surfaceCount: evaluation.requiredSurfaces.length
  };
}

export function classifySimulationSystemDraftFixtureMaturities(
  evaluationSet: SimulationSystemDraftFixtureEvaluationSet<
    SimulationSystemDraftFixturePreviewEvaluation | SimulationSystemDraftFixtureClosedLoopEvaluation
  >
): SimulationSystemDraftFixtureMaturitySet {
  const items = evaluationSet.items.map(classifySimulationSystemDraftFixtureMaturity);
  return {
    items,
    totals: {
      asyncReadyCount: countLevel(items, "async_ready"),
      basicReadyCount: countLevel(items, "basic_ready"),
      blockedCount: countLevel(items, "blocked"),
      derivedReadyCount: countLevel(items, "derived_ready"),
      fixtureCount: items.length
    }
  };
}

function maturityBlockers(
  evaluation: SimulationSystemDraftFixturePreviewEvaluation | SimulationSystemDraftFixtureClosedLoopEvaluation
): string[] {
  const blockers = [
    ...evaluation.adapterIssues,
    ...countBlockers("simulation request issue", evaluation.requestIssueCount)
  ];
  if (evaluation.status === "blocked") blockers.push("simulation preview is blocked");
  if ("closedLoopStopReason" in evaluation && evaluation.closedLoopStopReason !== "completed") {
    blockers.push(`simulation closed loop stopped as ${evaluation.closedLoopStopReason}`);
  }
  if ("finalDecisionAction" in evaluation && evaluation.finalDecisionAction !== "inspect_result") {
    blockers.push(`simulation final decision is ${evaluation.finalDecisionAction}`);
  }
  return blockers;
}

function requiredCapabilityForEvaluation(
  evaluation: SimulationSystemDraftFixturePreviewEvaluation
): SimulationSystemDraftFixtureMaturityLevel {
  if (evaluation.hasAsyncEvidenceReads || evaluation.workerWriteStepCount > 0) return "async_ready";
  if (evaluation.hasDerivedEvidenceReads) return "derived_ready";
  return "basic_ready";
}

function countBlockers(label: string, count: number): string[] {
  return count > 0 ? [`${label} count is ${count}`] : [];
}

function countLevel(
  items: SimulationSystemDraftFixtureMaturity[],
  level: SimulationSystemDraftFixtureMaturityLevel
): number {
  return items.filter((item) => item.level === level).length;
}
