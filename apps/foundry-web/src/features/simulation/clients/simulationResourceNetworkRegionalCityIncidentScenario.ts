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
  buildSimulationResourceNetworkRegionalCityDistrictPolicy,
  buildSimulationResourceNetworkRegionalCityDistrictScenario
} from "./simulationResourceNetworkRegionalCityDistrictScenario";
import {
  type SimulationResourceNetworkBudgetedRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  type SimulationResourceNetworkRegionalPolicy
} from "./simulationResourceNetworkRegionalPolicy";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";
import {
  type SimulationResourceNetworkRegionalShock
} from "./simulationResourceNetworkRegionalStress";

export type SimulationResourceNetworkRegionalCityIncidentCycleOptions =
  Partial<SimulationResourceNetworkRegionalCampaignObjectiveActionCycleOptions>;

export function buildSimulationResourceNetworkRegionalCityIncidentScenario():
  SimulationResourceNetworkRegionalScenario {
  return buildSimulationResourceNetworkRegionalCityDistrictScenario();
}

export function buildSimulationResourceNetworkRegionalCityIncidentPolicy():
  SimulationResourceNetworkRegionalPolicy {
  return buildSimulationResourceNetworkRegionalCityDistrictPolicy();
}

export function buildSimulationResourceNetworkRegionalCityIncidentShocks():
  SimulationResourceNetworkRegionalShock[] {
  return [
    {
      id: "water-power-corridor-incident",
      label: "Water and Power Corridor Incident",
      endTick: 1,
      routeCapacityMultipliers: {
        "downtown-power-feeder": 0.5,
        "downtown-water-trunk": 0.5
      },
      startTick: 1
    }
  ];
}

export function buildSimulationResourceNetworkRegionalCityIncidentInterventions():
  SimulationResourceNetworkBudgetedRegionalIntervention[] {
  return [
    {
      id: "expand-food-corridor",
      cost: 2,
      label: "Expand Food Corridor",
      routeCapacityDeltas: { "food-corridor": 3 }
    },
    {
      id: "emergency-water-bypass",
      cost: 3,
      label: "Emergency Water Bypass",
      routeCapacityDeltas: { "downtown-water-trunk": 5 }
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
      id: "mobile-generator-fleet",
      cost: 3,
      label: "Mobile Generator Fleet",
      routeCapacityDeltas: { "downtown-power-feeder": 4 }
    },
    {
      id: "energize-hospital-feeder",
      cost: 1,
      label: "Energize Hospital Feeder",
      routeCapacityDeltas: { "hospital-power-feeder": 1 }
    }
  ];
}

export function buildSimulationResourceNetworkRegionalCityIncidentBranches():
  SimulationResourceNetworkRegionalCampaignBranch[] {
  const shocks = buildSimulationResourceNetworkRegionalCityIncidentShocks();
  return [
    {
      id: "observe-incident",
      label: "Observe Incident",
      options: {
        tickCount: 1,
        turns: [{ budget: 0, id: "incident-shift", shocks }]
      }
    },
    {
      id: "partial-incident-response",
      label: "Partial Incident Response",
      options: {
        tickCount: 1,
        turns: [{ budget: 6, id: "incident-shift", shocks }]
      }
    },
    {
      id: "stabilize-city-incident",
      label: "Stabilize City Incident",
      options: {
        tickCount: 1,
        turns: [{ budget: 11, id: "incident-shift", shocks }]
      }
    }
  ];
}

export function buildSimulationResourceNetworkRegionalCityIncidentObjectives():
  SimulationResourceNetworkRegionalCampaignObjective[] {
  return [
    {
      id: "stabilize-critical-incident",
      maxShortageEvents: 0,
      maxTotalUnmetDemand: 0,
      minGovernanceScore: 100
    },
    {
      id: "coordinate-incident-response",
      minSelectedInterventionCount: 6
    }
  ];
}

export function runSimulationResourceNetworkRegionalCityIncidentCycle(
  options: SimulationResourceNetworkRegionalCityIncidentCycleOptions = {}
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  return runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
    buildSimulationResourceNetworkRegionalCityIncidentScenario(),
    buildSimulationResourceNetworkRegionalCityIncidentPolicy(),
    buildSimulationResourceNetworkRegionalCityIncidentInterventions(),
    buildSimulationResourceNetworkRegionalCityIncidentBranches(),
    buildSimulationResourceNetworkRegionalCityIncidentObjectives(),
    {
      maxRounds: 3,
      stopWhenObjectiveAchieved: true,
      tickCount: 1,
      ...options
    }
  );
}
