import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel";
import {
  buildSimulationResourceNetworkRegionalCityIncidentBranches,
  buildSimulationResourceNetworkRegionalCityIncidentShocks,
  runSimulationResourceNetworkRegionalCityIncidentCycle
} from "./simulationResourceNetworkRegionalCityIncidentScenario";

describe("simulation resource network regional city incident scenario", () => {
  it("stabilizes city districts under a water and power corridor incident", () => {
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      runSimulationResourceNetworkRegionalCityIncidentCycle()
    );

    expect(viewModel).toMatchObject({
      appliedInterventionIds: [
        "expand-food-corridor",
        "emergency-water-bypass",
        "restore-hospital-water",
        "open-medical-supply-route",
        "mobile-generator-fleet",
        "energize-hospital-feeder"
      ],
      finalGovernanceScore: 100,
      finalTotalUnmetDemand: 0,
      matchedRoundCount: 1,
      status: "stopped",
      stopReason: "objective_achieved"
    });
    expect(viewModel.rounds).toEqual([
      {
        actualGovernanceScore: 100,
        actualTotalUnmetDemand: 0,
        appliedInterventionIds: [
          "expand-food-corridor",
          "emergency-water-bypass",
          "restore-hospital-water",
          "open-medical-supply-route",
          "mobile-generator-fleet",
          "energize-hospital-feeder"
        ],
        expectedGovernanceScore: 100,
        expectedObjectiveScore: 100,
        expectedStars: 3,
        governanceScoreDelta: 0,
        objectiveStatus: "achieved",
        roundIndex: 0,
        selectedBranchId: "stabilize-city-incident",
        status: "matched",
        totalUnmetDemandDelta: 0,
        turnId: "incident-shift"
      }
    ]);
  });

  it("keeps incident shocks and response budgets explicit", () => {
    expect(buildSimulationResourceNetworkRegionalCityIncidentShocks()).toEqual([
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
    ]);
    expect(buildSimulationResourceNetworkRegionalCityIncidentBranches().map((branch) => ({
      budget: branch.options.turns[0]?.budget,
      id: branch.id,
      shockIds: branch.options.turns[0]?.shocks?.map((shock) => shock.id)
    }))).toEqual([
      { budget: 0, id: "observe-incident", shockIds: ["water-power-corridor-incident"] },
      { budget: 6, id: "partial-incident-response", shockIds: ["water-power-corridor-incident"] },
      { budget: 11, id: "stabilize-city-incident", shockIds: ["water-power-corridor-incident"] }
    ]);
  });
});
