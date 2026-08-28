import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel";
import {
  buildSimulationResourceNetworkRegionalSmallTownBranches,
  runSimulationResourceNetworkRegionalSmallTownCycle
} from "./simulationResourceNetworkRegionalSmallTownScenario";

describe("simulation resource network regional small town scenario", () => {
  it("stabilizes a small town with food water and medicine routes", () => {
    const cycle = runSimulationResourceNetworkRegionalSmallTownCycle();
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(cycle);

    expect(viewModel).toMatchObject({
      appliedInterventionIds: [
        "repair-farm-road",
        "restore-water-main",
        "mobile-clinic-van"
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
          "repair-farm-road",
          "restore-water-main",
          "mobile-clinic-van"
        ],
        expectedGovernanceScore: 100,
        expectedObjectiveScore: 100,
        expectedStars: 3,
        governanceScoreDelta: 0,
        objectiveStatus: "achieved",
        roundIndex: 0,
        selectedBranchId: "stabilize-town",
        status: "matched",
        totalUnmetDemandDelta: 0,
        turnId: "morning"
      }
    ]);
    expect(cycle.finalScenario.regions.find((region) => region.id === "town-center")?.initialInventory).toEqual({
      food: 0,
      medicine: 0,
      water: 0
    });
  });

  it("keeps branch budgets explicit for comparing response levels", () => {
    expect(buildSimulationResourceNetworkRegionalSmallTownBranches().map((branch) => ({
      budget: branch.options.turns[0]?.budget,
      id: branch.id
    }))).toEqual([
      { budget: 0, id: "observe-only" },
      { budget: 3, id: "partial-repair" },
      { budget: 5, id: "stabilize-town" }
    ]);
  });
});
