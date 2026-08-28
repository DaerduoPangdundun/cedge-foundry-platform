import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel";
import {
  buildSimulationResourceNetworkRegionalSmallTownPopulation,
  buildSimulationResourceNetworkRegionalSmallTownPopulationDemands,
  buildSimulationResourceNetworkRegionalSmallTownPopulationScenario,
  runSimulationResourceNetworkRegionalSmallTownPopulationCycle
} from "./simulationResourceNetworkRegionalSmallTownPopulation";

describe("simulation resource network regional small town population", () => {
  it("turns town population groups into regional resource demands", () => {
    expect(buildSimulationResourceNetworkRegionalSmallTownPopulationDemands(
      buildSimulationResourceNetworkRegionalSmallTownPopulation()
    )).toEqual([
      {
        amount: 6,
        demandId: "households-food",
        groupId: "households",
        priority: 8,
        regionId: "town-center",
        resourceId: "food"
      },
      {
        amount: 8,
        demandId: "households-water",
        groupId: "households",
        priority: 10,
        regionId: "town-center",
        resourceId: "water"
      },
      {
        amount: 2,
        demandId: "clinic-patients-medicine",
        groupId: "clinic-patients",
        priority: 9,
        regionId: "town-center",
        resourceId: "medicine"
      }
    ]);
  });

  it("builds a small town scenario from population demand instead of hardcoded town demand", () => {
    expect(buildSimulationResourceNetworkRegionalSmallTownPopulationScenario()
      .regions.find((region) => region.id === "town-center")?.demands).toEqual([
      {
        amount: 6,
        id: "households-food",
        priority: 8,
        resourceId: "food"
      },
      {
        amount: 8,
        id: "households-water",
        priority: 10,
        resourceId: "water"
      },
      {
        amount: 2,
        id: "clinic-patients-medicine",
        priority: 9,
        resourceId: "medicine"
      }
    ]);
  });

  it("stabilizes the small town from population-driven demand", () => {
    const cycle = runSimulationResourceNetworkRegionalSmallTownPopulationCycle();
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
    expect(viewModel.rounds[0]).toMatchObject({
      expectedObjectiveScore: 100,
      objectiveStatus: "achieved",
      selectedBranchId: "stabilize-town",
      status: "matched"
    });
  });
});
