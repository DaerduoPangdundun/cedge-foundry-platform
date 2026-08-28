import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  runSimulationResourceNetworkRegional,
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalShock {
  endTick: number;
  id: string;
  label?: string;
  regionActivityCapacityMultipliers?: Record<string, Record<string, number>>;
  regionDemandAmountMultipliers?: Record<string, Record<string, number>>;
  regionInventoryDeltas?: Record<string, Record<string, number>>;
  routeCapacityMultipliers?: Record<string, number>;
  startTick: number;
}

export interface SimulationResourceNetworkRegionalStressRun {
  regionalScenario: SimulationResourceNetworkRegionalScenario;
  run: SimulationResourceNetworkRegionalRun;
  shockIds: string[];
}

export interface SimulationResourceNetworkRegionalStressComparison {
  baseline: SimulationResourceNetworkRegionalRun;
  stressed: SimulationResourceNetworkRegionalStressRun;
  totalServedDelta: number;
  totalUnmetDemandDelta: number;
  worstRegionId?: string;
}

export interface SimulationResourceNetworkRegionalShockSet {
  id: string;
  label?: string;
  shocks: SimulationResourceNetworkRegionalShock[];
}

export interface SimulationResourceNetworkRegionalShockSetScore {
  comparison: SimulationResourceNetworkRegionalStressComparison;
  damageScore: number;
  id: string;
  label?: string;
  totalServedLoss: number;
  totalUnmetDemandDelta: number;
  worstRegionId?: string;
}

export function applySimulationResourceNetworkRegionalShocks(
  scenario: SimulationResourceNetworkRegionalScenario,
  shocks: SimulationResourceNetworkRegionalShock[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalScenario {
  return {
    regions: scenario.regions.map((region) => ({
      ...region,
      activities: region.activities.map((activity) => ({
        ...activity,
        capacitySchedule: shockedSchedule(
          activity.capacity,
          activity.capacitySchedule,
          shocks,
          options.tickCount,
          (shock) => shock.regionActivityCapacityMultipliers?.[region.id]?.[activity.id]
        )
      })),
      demands: (region.demands ?? []).map((demand) => ({
        ...demand,
        amountSchedule: shockedSchedule(
          demand.amount,
          demand.amountSchedule,
          shocks,
          options.tickCount,
          (shock) => shock.regionDemandAmountMultipliers?.[region.id]?.[demand.id]
        )
      })),
      initialInventory: addInventory(region.initialInventory, mergeRegionInventoryDeltas(region.id, shocks))
    })),
    routes: (scenario.routes ?? []).map((route) => ({
      ...route,
      capacitySchedule: shockedSchedule(
        route.capacity,
        route.capacitySchedule,
        shocks,
        options.tickCount,
        (shock) => shock.routeCapacityMultipliers?.[route.id]
      )
    }))
  };
}

export function runSimulationResourceNetworkRegionalStress(
  scenario: SimulationResourceNetworkRegionalScenario,
  shocks: SimulationResourceNetworkRegionalShock[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalStressRun {
  const regionalScenario = applySimulationResourceNetworkRegionalShocks(scenario, shocks, options);
  return {
    regionalScenario,
    run: runSimulationResourceNetworkRegional(regionalScenario, options),
    shockIds: shocks.map((shock) => shock.id)
  };
}

export function compareSimulationResourceNetworkRegionalStress(
  scenario: SimulationResourceNetworkRegionalScenario,
  shocks: SimulationResourceNetworkRegionalShock[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalStressComparison {
  const baseline = runSimulationResourceNetworkRegional(scenario, options);
  const stressed = runSimulationResourceNetworkRegionalStress(scenario, shocks, options);
  const worstRegion = [...stressed.run.summary.regions]
    .sort((left, right) =>
      right.unmetDemand - left.unmetDemand
      || left.averageFulfillmentRate - right.averageFulfillmentRate
      || left.id.localeCompare(right.id)
    )[0];
  return {
    baseline,
    stressed,
    totalServedDelta: stressed.run.summary.totalServed - baseline.summary.totalServed,
    totalUnmetDemandDelta: stressed.run.summary.totalUnmetDemand - baseline.summary.totalUnmetDemand,
    worstRegionId: worstRegion?.unmetDemand > 0 ? worstRegion.id : undefined
  };
}

export function rankSimulationResourceNetworkRegionalShockSets(
  scenario: SimulationResourceNetworkRegionalScenario,
  shockSets: SimulationResourceNetworkRegionalShockSet[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalShockSetScore[] {
  return shockSets
    .map((shockSet) => {
      const comparison = compareSimulationResourceNetworkRegionalStress(scenario, shockSet.shocks, options);
      const totalServedLoss = Math.max(0, -comparison.totalServedDelta);
      const totalUnmetDemandDelta = Math.max(0, comparison.totalUnmetDemandDelta);
      return {
        comparison,
        damageScore: totalUnmetDemandDelta + totalServedLoss,
        id: shockSet.id,
        label: shockSet.label,
        totalServedLoss,
        totalUnmetDemandDelta,
        worstRegionId: comparison.worstRegionId
      };
    })
    .sort((left, right) =>
      right.damageScore - left.damageScore
      || right.totalUnmetDemandDelta - left.totalUnmetDemandDelta
      || left.id.localeCompare(right.id)
    );
}

function shockedSchedule(
  baseAmount: number,
  existingSchedule: number[] | undefined,
  shocks: SimulationResourceNetworkRegionalShock[],
  tickCount: number,
  multiplierForShock: (shock: SimulationResourceNetworkRegionalShock) => number | undefined
): number[] {
  return Array.from({ length: Math.max(0, Math.floor(tickCount)) }, (_, index) => {
    const tickIndex = index + 1;
    const base = existingSchedule?.[index] ?? baseAmount;
    return shocks.reduce((amount, shock) => {
      const multiplier = multiplierForShock(shock);
      return multiplier === undefined || tickIndex < shock.startTick || tickIndex > shock.endTick
        ? amount
        : amount * multiplier;
    }, base);
  });
}

function mergeRegionInventoryDeltas(
  regionId: string,
  shocks: SimulationResourceNetworkRegionalShock[]
): Record<string, number> {
  return shocks.reduce<Record<string, number>>((deltas, shock) => {
    for (const [resourceId, amount] of Object.entries(shock.regionInventoryDeltas?.[regionId] ?? {})) {
      deltas[resourceId] = (deltas[resourceId] ?? 0) + amount;
    }
    return deltas;
  }, {});
}

function addInventory(
  inventory: Record<string, number>,
  deltas: Record<string, number>
): Record<string, number> {
  const resourceIds = new Set([...Object.keys(inventory), ...Object.keys(deltas)]);
  return Object.fromEntries(
    [...resourceIds].map((resourceId) => [resourceId, (inventory[resourceId] ?? 0) + (deltas[resourceId] ?? 0)])
  );
}
