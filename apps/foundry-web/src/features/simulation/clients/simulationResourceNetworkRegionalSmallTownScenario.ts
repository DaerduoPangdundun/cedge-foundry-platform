import {
  runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle,
  type SimulationResourceNetworkRegionalCampaignObjectiveActionCycle,
  type SimulationResourceNetworkRegionalCampaignObjectiveActionCycleOptions
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycle";
import {
  type SimulationResourceNetworkRegionalCampaignBranch
} from "./simulationResourceNetworkRegionalCampaignBranch";
import {
  type SimulationResourceNetworkRegionalCampaignObjective
} from "./simulationResourceNetworkRegionalCampaignObjective";
import {
  type SimulationResourceNetworkBudgetedRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  type SimulationResourceNetworkRegionalPolicy
} from "./simulationResourceNetworkRegionalPolicy";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export type SimulationResourceNetworkRegionalSmallTownCycleOptions =
  Partial<SimulationResourceNetworkRegionalCampaignObjectiveActionCycleOptions>;

export function buildSimulationResourceNetworkRegionalSmallTownScenario(): SimulationResourceNetworkRegionalScenario {
  return {
    regions: [
      {
        activities: [],
        demands: [
          {
            amount: 6,
            id: "groceries",
            priority: 8,
            resourceId: "food"
          },
          {
            amount: 8,
            id: "household-water",
            priority: 10,
            resourceId: "water"
          },
          {
            amount: 2,
            id: "clinic-visits",
            priority: 9,
            resourceId: "medicine"
          }
        ],
        id: "town-center",
        initialInventory: { food: 0, medicine: 0, water: 0 },
        label: "Town Center"
      },
      {
        activities: [],
        id: "farm-belt",
        initialInventory: { food: 8 },
        label: "Farm Belt"
      },
      {
        activities: [],
        id: "reservoir",
        initialInventory: { water: 10 },
        label: "Reservoir"
      },
      {
        activities: [],
        id: "clinic",
        initialInventory: { medicine: 2 },
        label: "Clinic"
      }
    ],
    routes: [
      {
        capacity: 4,
        fromRegionId: "farm-belt",
        id: "farm-road",
        resourceId: "food",
        toRegionId: "town-center"
      },
      {
        capacity: 5,
        fromRegionId: "reservoir",
        id: "water-main",
        resourceId: "water",
        toRegionId: "town-center"
      },
      {
        capacity: 1,
        fromRegionId: "clinic",
        id: "clinic-shuttle",
        resourceId: "medicine",
        toRegionId: "town-center"
      }
    ]
  };
}

export function buildSimulationResourceNetworkRegionalSmallTownPolicy(): SimulationResourceNetworkRegionalPolicy {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { "town-center": 0 },
    minFulfillmentRateByRegion: { "town-center": 1 }
  };
}

export function buildSimulationResourceNetworkRegionalSmallTownInterventions():
  SimulationResourceNetworkBudgetedRegionalIntervention[] {
  return [
    {
      id: "repair-farm-road",
      cost: 2,
      label: "Repair Farm Road",
      routeCapacityDeltas: { "farm-road": 2 }
    },
    {
      id: "restore-water-main",
      cost: 2,
      label: "Restore Water Main",
      routeCapacityDeltas: { "water-main": 3 }
    },
    {
      id: "mobile-clinic-van",
      cost: 1,
      label: "Mobile Clinic Van",
      routeCapacityDeltas: { "clinic-shuttle": 1 }
    }
  ];
}

export function buildSimulationResourceNetworkRegionalSmallTownBranches():
  SimulationResourceNetworkRegionalCampaignBranch[] {
  return [
    {
      id: "observe-only",
      label: "Observe Only",
      options: {
        tickCount: 1,
        turns: [{ budget: 0, id: "morning" }]
      }
    },
    {
      id: "partial-repair",
      label: "Partial Repair",
      options: {
        tickCount: 1,
        turns: [{ budget: 3, id: "morning" }]
      }
    },
    {
      id: "stabilize-town",
      label: "Stabilize Town",
      options: {
        tickCount: 1,
        turns: [{ budget: 5, id: "morning" }]
      }
    }
  ];
}

export function buildSimulationResourceNetworkRegionalSmallTownObjectives():
  SimulationResourceNetworkRegionalCampaignObjective[] {
  return [
    {
      id: "meet-town-center-demand",
      maxShortageEvents: 0,
      maxTotalUnmetDemand: 0,
      minGovernanceScore: 100
    },
    {
      id: "coordinate-response",
      minSelectedInterventionCount: 3
    }
  ];
}

export function runSimulationResourceNetworkRegionalSmallTownCycle(
  options: SimulationResourceNetworkRegionalSmallTownCycleOptions = {}
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  return runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
    buildSimulationResourceNetworkRegionalSmallTownScenario(),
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
