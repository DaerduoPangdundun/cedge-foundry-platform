import type { SimulationSystemDraftFixtureMaturityLevel } from "./simulationSystemDraftFixtureMaturity";
import {
  classifySimulationSystemDraftFixtureMaturities,
  type SimulationSystemDraftFixtureMaturitySet
} from "./simulationSystemDraftFixtureMaturity";
import {
  evaluateSimulationSystemDraftFixturePreviews,
  type SimulationSystemDraftFixtureEvaluationSet,
  type SimulationSystemDraftFixturePreviewEvaluation
} from "./simulationSystemDraftFixtureEvaluation";
import type { SimulationSystemDraftFixtureKey } from "./simulationSystemDraftFixtures";
import {
  analyzeSimulationSystemDraftProfileGaps,
  type SimulationSystemDraftProfileGapAnalysis
} from "./simulationSystemDraftProfileGapAnalysis";
import {
  buildSimulationSystemDraftProfileCapabilityMatrix,
  type SimulationSystemDraftProfileCapabilityMatrix
} from "./simulationSystemDraftProfileMatrix";
import {
  buildSimulationSystemDraftProfileUpgradePlan,
  type SimulationSystemDraftProfileUpgradePlan
} from "./simulationSystemDraftProfileUpgradePlan";
import {
  viewModelForSimulationSystemDraftProfileUpgradePlan,
  type SimulationSystemDraftProfileUpgradePlanViewModel
} from "./simulationSystemDraftProfileUpgradePlanViewModel";

export interface SimulationSystemDraftPlanningOptions {
  fixtureKeys?: SimulationSystemDraftFixtureKey[];
  targetLevel?: SimulationSystemDraftFixtureMaturityLevel;
}

export interface SimulationSystemDraftPlanningResult {
  evaluation: SimulationSystemDraftFixtureEvaluationSet<SimulationSystemDraftFixturePreviewEvaluation>;
  gaps: SimulationSystemDraftProfileGapAnalysis;
  matrix: SimulationSystemDraftProfileCapabilityMatrix;
  maturity: SimulationSystemDraftFixtureMaturitySet;
  plan: SimulationSystemDraftProfileUpgradePlan;
  viewModel: SimulationSystemDraftProfileUpgradePlanViewModel;
}

export function planSimulationSystemDraftProfiles(
  options: SimulationSystemDraftPlanningOptions = {}
): SimulationSystemDraftPlanningResult {
  const evaluation = evaluateSimulationSystemDraftFixturePreviews(options.fixtureKeys);
  const maturity = classifySimulationSystemDraftFixtureMaturities(evaluation);
  const matrix = buildSimulationSystemDraftProfileCapabilityMatrix(evaluation);
  const gaps = analyzeSimulationSystemDraftProfileGaps(matrix, options.targetLevel);
  const plan = buildSimulationSystemDraftProfileUpgradePlan(gaps);
  return {
    evaluation,
    gaps,
    matrix,
    maturity,
    plan,
    viewModel: viewModelForSimulationSystemDraftProfileUpgradePlan(plan)
  };
}
