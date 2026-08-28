import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel";
import {
  buildSimulationResourceNetworkRegionalCityDistrictBranches,
  buildSimulationResourceNetworkRegionalCityDistrictScenario,
  runSimulationResourceNetworkRegionalCityDistrictCycle
} from "./simulationResourceNetworkRegionalCityDistrictScenario";

describe("simulation resource network regional city district scenario", () => {
  it("stabilizes critical city districts across food water medicine and power", () => {
    const cycle = runSimulationResourceNetworkRegionalCityDistrictCycle();
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(cycle);

    expect(viewModel).toMatchObject({
      appliedInterventionIds: [
        "expand-food-corridor",
        "restore-downtown-water",
        "restore-hospital-water",
        "open-medical-supply-route",
        "energize-downtown-feeder",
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
          "restore-downtown-water",
          "restore-hospital-water",
          "open-medical-supply-route",
          "energize-downtown-feeder",
          "energize-hospital-feeder"
        ],
        expectedGovernanceScore: 100,
        expectedObjectiveScore: 100,
        expectedStars: 3,
        governanceScoreDelta: 0,
        objectiveStatus: "achieved",
        roundIndex: 0,
        selectedBranchId: "stabilize-city-districts",
        status: "matched",
        totalUnmetDemandDelta: 0,
        turnId: "shift-one"
      }
    ]);
  });

  it("keeps city districts and branch budgets explicit", () => {
    expect(buildSimulationResourceNetworkRegionalCityDistrictScenario().regions.map((region) => region.id)).toEqual([
      "downtown",
      "hospital-district",
      "food-depot",
      "waterworks",
      "medical-campus",
      "substation"
    ]);
    expect(buildSimulationResourceNetworkRegionalCityDistrictBranches().map((branch) => ({
      budget: branch.options.turns[0]?.budget,
      id: branch.id
    }))).toEqual([
      { budget: 0, id: "observe-city" },
      { budget: 5, id: "partial-city-response" },
      { budget: 9, id: "stabilize-city-districts" }
    ]);
  });
});
