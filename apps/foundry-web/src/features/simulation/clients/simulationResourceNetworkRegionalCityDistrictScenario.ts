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

export type SimulationResourceNetworkRegionalCityDistrictCycleOptions =
  Partial<SimulationResourceNetworkRegionalCampaignObjectiveActionCycleOptions>;

export function buildSimulationResourceNetworkRegionalCityDistrictScenario():
  SimulationResourceNetworkRegionalScenario {
  return {
    regions: [
      {
        activities: [],
        demands: [
          {
            amount: 8,
            id: "downtown-food",
            priority: 8,
            resourceId: "food"
          },
          {
            amount: 8,
            id: "downtown-water",
            priority: 10,
            resourceId: "water"
          },
          {
            amount: 6,
            id: "downtown-power",
            priority: 9,
            resourceId: "power"
          }
        ],
        id: "downtown",
        initialInventory: { food: 0, power: 0, water: 0 },
        label: "Downtown"
      },
      {
        activities: [],
        demands: [
          {
            amount: 4,
            id: "hospital-medicine",
            priority: 10,
            resourceId: "medicine"
          },
          {
            amount: 3,
            id: "hospital-water",
            priority: 9,
            resourceId: "water"
          },
          {
            amount: 2,
            id: "hospital-power",
            priority: 10,
            resourceId: "power"
          }
        ],
        id: "hospital-district",
        initialInventory: { medicine: 0, power: 0, water: 0 },
        label: "Hospital District"
      },
      {
        activities: [],
        id: "food-depot",
        initialInventory: { food: 8 },
        label: "Food Depot"
      },
      {
        activities: [],
        id: "waterworks",
        initialInventory: { water: 11 },
        label: "Waterworks"
      },
      {
        activities: [],
        id: "medical-campus",
        initialInventory: { medicine: 4 },
        label: "Medical Campus"
      },
      {
        activities: [],
        id: "substation",
        initialInventory: { power: 8 },
        label: "Substation"
      }
    ],
    routes: [
      {
        capacity: 5,
        fromRegionId: "food-depot",
        id: "food-corridor",
        resourceId: "food",
        toRegionId: "downtown"
      },
      {
        capacity: 6,
        fromRegionId: "waterworks",
        id: "downtown-water-trunk",
        resourceId: "water",
        toRegionId: "downtown"
      },
      {
        capacity: 2,
        fromRegionId: "waterworks",
        id: "hospital-water-trunk",
        resourceId: "water",
        toRegionId: "hospital-district"
      },
      {
        capacity: 2,
        fromRegionId: "medical-campus",
        id: "medical-supply-route",
        resourceId: "medicine",
        toRegionId: "hospital-district"
      },
      {
        capacity: 4,
        fromRegionId: "substation",
        id: "downtown-power-feeder",
        resourceId: "power",
        toRegionId: "downtown"
      },
      {
        capacity: 1,
        fromRegionId: "substation",
        id: "hospital-power-feeder",
        resourceId: "power",
        toRegionId: "hospital-district"
      }
    ]
  };
}

export function buildSimulationResourceNetworkRegionalCityDistrictPolicy():
  SimulationResourceNetworkRegionalPolicy {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: {
      downtown: 0,
      "hospital-district": 0
    },
    minFulfillmentRateByRegion: {
      downtown: 1,
      "hospital-district": 1
    }
  };
}

export function buildSimulationResourceNetworkRegionalCityDistrictInterventions():
  SimulationResourceNetworkBudgetedRegionalIntervention[] {
  return [
    {
      id: "expand-food-corridor",
      cost: 2,
      label: "Expand Food Corridor",
      routeCapacityDeltas: { "food-corridor": 3 }
    },
    {
      id: "restore-downtown-water",
      cost: 2,
      label: "Restore Downtown Water",
      routeCapacityDeltas: { "downtown-water-trunk": 2 }
    },
    {
      id: "restore-hospital-water",
      cost: 1,
      label: "Restore Hospital Water",
      routeCapacityDeltas: { "hospital-water-trunk": 1 }
    },
    {
      id: "open-medical-supply-route",
      cost: 1,
      label: "Open Medical Supply Route",
      routeCapacityDeltas: { "medical-supply-route": 2 }
    },
    {
      id: "energize-downtown-feeder",
      cost: 2,
      label: "Energize Downtown Feeder",
      routeCapacityDeltas: { "downtown-power-feeder": 2 }
    },
    {
      id: "energize-hospital-feeder",
      cost: 1,
      label: "Energize Hospital Feeder",
      routeCapacityDeltas: { "hospital-power-feeder": 1 }
    }
  ];
}

export function buildSimulationResourceNetworkRegionalCityDistrictBranches():
  SimulationResourceNetworkRegionalCampaignBranch[] {
  return [
    {
      id: "observe-city",
      label: "Observe City",
      options: {
        tickCount: 1,
        turns: [{ budget: 0, id: "shift-one" }]
      }
    },
    {
      id: "partial-city-response",
      label: "Partial City Response",
      options: {
        tickCount: 1,
        turns: [{ budget: 5, id: "shift-one" }]
      }
    },
    {
      id: "stabilize-city-districts",
      label: "Stabilize City Districts",
      options: {
        tickCount: 1,
        turns: [{ budget: 9, id: "shift-one" }]
      }
    }
  ];
}

export function buildSimulationResourceNetworkRegionalCityDistrictObjectives():
  SimulationResourceNetworkRegionalCampaignObjective[] {
  return [
    {
      id: "meet-critical-district-demand",
      maxShortageEvents: 0,
      maxTotalUnmetDemand: 0,
      minGovernanceScore: 100
    },
    {
      id: "coordinate-city-response",
      minSelectedInterventionCount: 6
    }
  ];
}

export function runSimulationResourceNetworkRegionalCityDistrictCycle(
  options: SimulationResourceNetworkRegionalCityDistrictCycleOptions = {}
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  return runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
    buildSimulationResourceNetworkRegionalCityDistrictScenario(),
    buildSimulationResourceNetworkRegionalCityDistrictPolicy(),
    buildSimulationResourceNetworkRegionalCityDistrictInterventions(),
    buildSimulationResourceNetworkRegionalCityDistrictBranches(),
    buildSimulationResourceNetworkRegionalCityDistrictObjectives(),
    {
      maxRounds: 3,
      stopWhenObjectiveAchieved: true,
      tickCount: 1,
      ...options
    }
  );
}
