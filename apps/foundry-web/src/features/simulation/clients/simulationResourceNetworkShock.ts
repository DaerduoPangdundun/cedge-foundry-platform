import {
  recommendSimulationResourceNetworkInterventions,
  runSimulationResourceNetwork,
  scoreSimulationResourceNetworkRun,
  summarizeSimulationResourceNetworkRun,
  type SimulationResourceNetworkInterventionScore,
  type SimulationResourceNetworkRun,
  type SimulationResourceNetworkRunOptions,
  type SimulationResourceNetworkScenario,
  type SimulationResourceNetworkScorecard,
  type SimulationResourceNetworkSummary
} from "./simulationResourceNetworkKernel";

export interface SimulationResourceNetworkShock {
  activityCapacityMultipliers?: Record<string, number>;
  demandAmountMultipliers?: Record<string, number>;
  endTick: number;
  id: string;
  label?: string;
  startTick: number;
}

export interface SimulationResourceNetworkStressRun {
  run: SimulationResourceNetworkRun;
  scenario: SimulationResourceNetworkScenario;
  scorecard: SimulationResourceNetworkScorecard;
  shockIds: string[];
  summary: SimulationResourceNetworkSummary;
}

export interface SimulationResourceNetworkShockComparison {
  baseline: SimulationResourceNetworkStressRun;
  stressed: SimulationResourceNetworkStressRun;
  totalBlockedActivityCapacityDelta: number;
  totalServedDelta: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceNetworkShockSet {
  id: string;
  label?: string;
  shocks: SimulationResourceNetworkShock[];
}

export interface SimulationResourceNetworkShockSetScore {
  comparison: SimulationResourceNetworkShockComparison;
  damageScore: number;
  id: string;
  label?: string;
  shockIds: string[];
  totalBlockedActivityCapacityDelta: number;
  totalServedLoss: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceNetworkStressRecoveryPlan {
  recommendations: SimulationResourceNetworkInterventionScore[];
  shockIds: string[];
  stressed: SimulationResourceNetworkStressRun;
}

export function applySimulationResourceNetworkShocks(
  scenario: SimulationResourceNetworkScenario,
  shocks: SimulationResourceNetworkShock[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkScenario {
  return {
    activities: scenario.activities.map((activity) => ({
      ...activity,
      capacitySchedule: buildShockedSchedule(
        activity.capacity,
        activity.capacitySchedule,
        options.tickCount,
        shocks.map((shock) => ({
          multiplier: shock.activityCapacityMultipliers?.[activity.id],
          shock
        }))
      )
    })),
    demands: (scenario.demands ?? []).map((demand) => ({
      ...demand,
      amountSchedule: buildShockedSchedule(
        demand.amount,
        demand.amountSchedule,
        options.tickCount,
        shocks.map((shock) => ({
          multiplier: shock.demandAmountMultipliers?.[demand.id],
          shock
        }))
      )
    })),
    initialInventory: { ...scenario.initialInventory }
  };
}

export function runSimulationResourceNetworkStress(
  scenario: SimulationResourceNetworkScenario,
  shocks: SimulationResourceNetworkShock[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkStressRun {
  const shockedScenario = applySimulationResourceNetworkShocks(scenario, shocks, options);
  const run = runSimulationResourceNetwork(shockedScenario, options);
  return {
    run,
    scenario: shockedScenario,
    scorecard: scoreSimulationResourceNetworkRun(run),
    shockIds: shocks.map((shock) => shock.id),
    summary: summarizeSimulationResourceNetworkRun(run)
  };
}

export function compareSimulationResourceNetworkStress(
  scenario: SimulationResourceNetworkScenario,
  shocks: SimulationResourceNetworkShock[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkShockComparison {
  const baseline = runSimulationResourceNetworkStress(scenario, [], options);
  const stressed = runSimulationResourceNetworkStress(scenario, shocks, options);
  return {
    baseline,
    stressed,
    totalBlockedActivityCapacityDelta:
      stressed.summary.totalBlockedActivityCapacity - baseline.summary.totalBlockedActivityCapacity,
    totalServedDelta: stressed.summary.totalServed - baseline.summary.totalServed,
    totalUnmetDemandDelta: stressed.summary.totalUnmetDemand - baseline.summary.totalUnmetDemand
  };
}

export function rankSimulationResourceNetworkShockSets(
  scenario: SimulationResourceNetworkScenario,
  shockSets: SimulationResourceNetworkShockSet[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkShockSetScore[] {
  return shockSets
    .map((shockSet) => {
      const comparison = compareSimulationResourceNetworkStress(scenario, shockSet.shocks, options);
      const totalServedLoss = Math.max(0, -comparison.totalServedDelta);
      const totalUnmetDemandDelta = Math.max(0, comparison.totalUnmetDemandDelta);
      const totalBlockedActivityCapacityDelta = Math.max(0, comparison.totalBlockedActivityCapacityDelta);
      return {
        comparison,
        damageScore: totalUnmetDemandDelta + totalBlockedActivityCapacityDelta + totalServedLoss,
        id: shockSet.id,
        label: shockSet.label,
        shockIds: shockSet.shocks.map((shock) => shock.id),
        totalBlockedActivityCapacityDelta,
        totalServedLoss,
        totalUnmetDemandDelta
      };
    })
    .sort((left, right) => right.damageScore - left.damageScore || left.id.localeCompare(right.id));
}

export function recommendSimulationResourceNetworkStressRecovery(
  scenario: SimulationResourceNetworkScenario,
  shocks: SimulationResourceNetworkShock[],
  options: SimulationResourceNetworkRunOptions & { maxRecommendations?: number }
): SimulationResourceNetworkStressRecoveryPlan {
  const stressed = runSimulationResourceNetworkStress(scenario, shocks, options);
  return {
    recommendations: recommendSimulationResourceNetworkInterventions(stressed.scenario, options),
    shockIds: stressed.shockIds,
    stressed
  };
}

function buildShockedSchedule(
  baseAmount: number,
  existingSchedule: number[] | undefined,
  tickCount: number,
  shockMultipliers: Array<{ multiplier: number | undefined; shock: SimulationResourceNetworkShock }>
): number[] {
  return Array.from({ length: Math.max(0, Math.floor(tickCount)) }, (_, index) => {
    const tickIndex = index + 1;
    const base = existingSchedule?.[index] ?? baseAmount;
    return shockMultipliers.reduce((amount, item) => {
      if (item.multiplier === undefined || !isTickInShock(tickIndex, item.shock)) return amount;
      return amount * item.multiplier;
    }, base);
  });
}

function isTickInShock(tickIndex: number, shock: SimulationResourceNetworkShock): boolean {
  return tickIndex >= shock.startTick && tickIndex <= shock.endTick;
}
