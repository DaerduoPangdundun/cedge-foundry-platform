import {
  runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle,
  type SimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycle";
import {
  buildSimulationResourceNetworkRegionalSmallTownBranches,
  buildSimulationResourceNetworkRegionalSmallTownInterventions,
  buildSimulationResourceNetworkRegionalSmallTownObjectives,
  buildSimulationResourceNetworkRegionalSmallTownPolicy,
  buildSimulationResourceNetworkRegionalSmallTownScenario,
  type SimulationResourceNetworkRegionalSmallTownCycleOptions
} from "./simulationResourceNetworkRegionalSmallTownScenario";
import {
  type SimulationResourceNetworkDemand
} from "./simulationResourceNetworkKernel";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalSmallTownPopulationGroup {
  demandProfiles: SimulationResourceNetworkRegionalSmallTownPopulationDemandProfile[];
  id: string;
  label?: string;
  population: number;
  regionId: string;
}

export interface SimulationResourceNetworkRegionalSmallTownPopulationDemandProfile {
  amountPerPerson: number;
  priority?: number;
  resourceId: string;
}

export interface SimulationResourceNetworkRegionalSmallTownPopulationDemand {
  amount: number;
  demandId: string;
  groupId: string;
  priority?: number;
  regionId: string;
  resourceId: string;
}

export function buildSimulationResourceNetworkRegionalSmallTownPopulation():
  SimulationResourceNetworkRegionalSmallTownPopulationGroup[] {
  return [
    {
      id: "households",
      label: "Households",
      population: 100,
      regionId: "town-center",
      demandProfiles: [
        {
          amountPerPerson: 0.06,
          priority: 8,
          resourceId: "food"
        },
        {
          amountPerPerson: 0.08,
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
          amountPerPerson: 0.2,
          priority: 9,
          resourceId: "medicine"
        }
      ]
    }
  ];
}

export function buildSimulationResourceNetworkRegionalSmallTownPopulationDemands(
  groups: SimulationResourceNetworkRegionalSmallTownPopulationGroup[]
): SimulationResourceNetworkRegionalSmallTownPopulationDemand[] {
  return groups.flatMap((group) =>
    group.demandProfiles.map((profile) => ({
      amount: roundDemandAmount(group.population * profile.amountPerPerson),
      demandId: `${group.id}-${profile.resourceId}`,
      groupId: group.id,
      priority: profile.priority,
      regionId: group.regionId,
      resourceId: profile.resourceId
    }))
  );
}

export function applySimulationResourceNetworkRegionalSmallTownPopulationDemands(
  scenario: SimulationResourceNetworkRegionalScenario,
  groups: SimulationResourceNetworkRegionalSmallTownPopulationGroup[]
): SimulationResourceNetworkRegionalScenario {
  const demandsByRegion = groupDemandsByRegion(buildSimulationResourceNetworkRegionalSmallTownPopulationDemands(groups));
  return {
    ...scenario,
    regions: scenario.regions.map((region) => ({
      ...region,
      demands: demandsByRegion[region.id]?.map(toRegionalDemand) ?? region.demands
    }))
  };
}

export function buildSimulationResourceNetworkRegionalSmallTownPopulationScenario():
  SimulationResourceNetworkRegionalScenario {
  return applySimulationResourceNetworkRegionalSmallTownPopulationDemands(
    stripSmallTownDefaultDemands(buildSimulationResourceNetworkRegionalSmallTownScenario()),
    buildSimulationResourceNetworkRegionalSmallTownPopulation()
  );
}

export function runSimulationResourceNetworkRegionalSmallTownPopulationCycle(
  options: SimulationResourceNetworkRegionalSmallTownCycleOptions = {}
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  return runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
    buildSimulationResourceNetworkRegionalSmallTownPopulationScenario(),
    buildSimulationResourceNetworkRegionalSmallTownPolicy(),
    buildSimulationResourceNetworkRegionalSmallTownInterventions(),
    buildSimulationResourceNetworkRegionalSmallTownBranches(),
    buildSimulationResourceNetworkRegionalSmallTownObjectives(),
    {
      maxRounds: 3,
      stopWhenObjectiveAchieved: true,
      tickCount: 1,
      ...options
    }
  );
}

function groupDemandsByRegion(
  demands: SimulationResourceNetworkRegionalSmallTownPopulationDemand[]
): Record<string, SimulationResourceNetworkRegionalSmallTownPopulationDemand[]> {
  return demands.reduce<Record<string, SimulationResourceNetworkRegionalSmallTownPopulationDemand[]>>((groups, demand) => {
    groups[demand.regionId] ??= [];
    groups[demand.regionId].push(demand);
    return groups;
  }, {});
}

function toRegionalDemand(
  demand: SimulationResourceNetworkRegionalSmallTownPopulationDemand
): SimulationResourceNetworkDemand {
  return {
    amount: demand.amount,
    id: demand.demandId,
    priority: demand.priority,
    resourceId: demand.resourceId
  };
}

function stripSmallTownDefaultDemands(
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
