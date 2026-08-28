import {
  runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle,
  type SimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycle";
import {
  type SimulationResourceNetworkRegionalCampaignBranch
} from "./simulationResourceNetworkRegionalCampaignBranch";
import {
  buildSimulationResourceNetworkRegionalSmallTownObjectives,
  buildSimulationResourceNetworkRegionalSmallTownPolicy,
  buildSimulationResourceNetworkRegionalSmallTownScenario,
  type SimulationResourceNetworkRegionalSmallTownCycleOptions
} from "./simulationResourceNetworkRegionalSmallTownScenario";
import {
  type SimulationResourceNetworkDemand
} from "./simulationResourceNetworkKernel";
import {
  buildSimulationResourceNetworkRegionalSmallTownInterventions
} from "./simulationResourceNetworkRegionalSmallTownScenario";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalSmallTownDailyPopulationGroup {
  demandProfiles: SimulationResourceNetworkRegionalSmallTownDailyDemandProfile[];
  id: string;
  label?: string;
  population: number;
  regionId: string;
}

export interface SimulationResourceNetworkRegionalSmallTownDailyDemandProfile {
  amountPerPersonSchedule: number[];
  priority?: number;
  resourceId: string;
}

export interface SimulationResourceNetworkRegionalSmallTownDailyDemand {
  amount: number;
  amountSchedule: number[];
  demandId: string;
  groupId: string;
  priority?: number;
  regionId: string;
  resourceId: string;
}

export function buildSimulationResourceNetworkRegionalSmallTownDailyPopulation():
  SimulationResourceNetworkRegionalSmallTownDailyPopulationGroup[] {
  return [
    {
      id: "households",
      label: "Households",
      population: 100,
      regionId: "town-center",
      demandProfiles: [
        {
          amountPerPersonSchedule: [0.02, 0.03, 0.01],
          priority: 8,
          resourceId: "food"
        },
        {
          amountPerPersonSchedule: [0.03, 0.03, 0.02],
          priority: 10,
          resourceId: "water"
        }
      ]
    },
    {
      id: "clinic-patients",
      label: "Clinic Patients",
      population: 10,
      regionId: "town-center",
      demandProfiles: [
        {
          amountPerPersonSchedule: [0, 0.2, 0],
          priority: 9,
          resourceId: "medicine"
        }
      ]
    }
  ];
}

export function buildSimulationResourceNetworkRegionalSmallTownDailyDemands(
  groups: SimulationResourceNetworkRegionalSmallTownDailyPopulationGroup[]
): SimulationResourceNetworkRegionalSmallTownDailyDemand[] {
  return groups.flatMap((group) =>
    group.demandProfiles.map((profile) => {
      const amountSchedule = profile.amountPerPersonSchedule.map((amount) =>
        roundDemandAmount(group.population * amount)
      );
      return {
        amount: amountSchedule[0] ?? 0,
        amountSchedule,
        demandId: `${group.id}-${profile.resourceId}-daily`,
        groupId: group.id,
        priority: profile.priority,
        regionId: group.regionId,
        resourceId: profile.resourceId
      };
    })
  );
}

export function buildSimulationResourceNetworkRegionalSmallTownDailyRoutineScenario():
  SimulationResourceNetworkRegionalScenario {
  return applyDailyTownConstraints(applyDailyDemands(
    stripTownCenterDemands(buildSimulationResourceNetworkRegionalSmallTownScenario()),
    buildSimulationResourceNetworkRegionalSmallTownDailyDemands(
      buildSimulationResourceNetworkRegionalSmallTownDailyPopulation()
    )
  ));
}

export function buildSimulationResourceNetworkRegionalSmallTownDailyRoutineBranches():
  SimulationResourceNetworkRegionalCampaignBranch[] {
  return [
    {
      id: "observe-town-day",
      label: "Observe Town Day",
      options: {
        tickCount: 3,
        turns: [{ budget: 0, id: "day-shift" }]
      }
    },
    {
      id: "partial-town-day",
      label: "Partial Town Day",
      options: {
        tickCount: 3,
        turns: [{ budget: 3, id: "day-shift" }]
      }
    },
    {
      id: "stabilize-town-day",
      label: "Stabilize Town Day",
      options: {
        tickCount: 3,
        turns: [{ budget: 5, id: "day-shift" }]
      }
    }
  ];
}

export function runSimulationResourceNetworkRegionalSmallTownDailyRoutineCycle(
  options: SimulationResourceNetworkRegionalSmallTownCycleOptions = {}
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  return runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
    buildSimulationResourceNetworkRegionalSmallTownDailyRoutineScenario(),
    buildSimulationResourceNetworkRegionalSmallTownPolicy(),
    buildSimulationResourceNetworkRegionalSmallTownInterventions(),
    buildSimulationResourceNetworkRegionalSmallTownDailyRoutineBranches(),
    buildSimulationResourceNetworkRegionalSmallTownObjectives(),
    {
      maxRounds: 3,
      stopWhenObjectiveAchieved: true,
      tickCount: 3,
      ...options
    }
  );
}

function applyDailyDemands(
  scenario: SimulationResourceNetworkRegionalScenario,
  demands: SimulationResourceNetworkRegionalSmallTownDailyDemand[]
): SimulationResourceNetworkRegionalScenario {
  const demandsByRegion = demands.reduce<Record<string, SimulationResourceNetworkDemand[]>>((groups, demand) => {
    groups[demand.regionId] ??= [];
    groups[demand.regionId].push({
      amount: demand.amount,
      amountSchedule: demand.amountSchedule,
      id: demand.demandId,
      priority: demand.priority,
      resourceId: demand.resourceId
    });
    return groups;
  }, {});
  return {
    ...scenario,
    regions: scenario.regions.map((region) => ({
      ...region,
      demands: demandsByRegion[region.id] ?? region.demands
    }))
  };
}

function applyDailyTownConstraints(
  scenario: SimulationResourceNetworkRegionalScenario
): SimulationResourceNetworkRegionalScenario {
  return {
    ...scenario,
    routes: scenario.routes?.map((route) => {
      if (route.id === "farm-road") return { ...route, capacitySchedule: [1, 1, 1] };
      if (route.id === "water-main") return { ...route, capacitySchedule: [2, 2, 2] };
      if (route.id === "clinic-shuttle") return { ...route, capacitySchedule: [0, 1, 0] };
      return route;
    })
  };
}

function stripTownCenterDemands(
  scenario: SimulationResourceNetworkRegionalScenario
): SimulationResourceNetworkRegionalScenario {
  return {
    ...scenario,
    regions: scenario.regions.map((region) => ({
      ...region,
      demands: region.id === "town-center" ? [] : region.demands
    }))
  };
}

function roundDemandAmount(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}
