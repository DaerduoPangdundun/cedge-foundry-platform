import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel";
import {
  buildSimulationResourceNetworkRegionalSmallTownDailyDemands,
  buildSimulationResourceNetworkRegionalSmallTownDailyPopulation,
  buildSimulationResourceNetworkRegionalSmallTownDailyRoutineBranches,
  buildSimulationResourceNetworkRegionalSmallTownDailyRoutineScenario,
  runSimulationResourceNetworkRegionalSmallTownDailyRoutineCycle
} from "./simulationResourceNetworkRegionalSmallTownDailyRoutine";

describe("simulation resource network regional small town daily routine", () => {
  it("turns resident daily routines into scheduled demands", () => {
    expect(buildSimulationResourceNetworkRegionalSmallTownDailyDemands(
      buildSimulationResourceNetworkRegionalSmallTownDailyPopulation()
    )).toEqual([
      {
        amount: 2,
        amountSchedule: [2, 3, 1],
        demandId: "households-food-daily",
        groupId: "households",
        priority: 8,
        regionId: "town-center",
        resourceId: "food"
      },
      {
        amount: 3,
        amountSchedule: [3, 3, 2],
        demandId: "households-water-daily",
        groupId: "households",
        priority: 10,
        regionId: "town-center",
        resourceId: "water"
      },
      {
        amount: 0,
        amountSchedule: [0, 2, 0],
        demandId: "clinic-patients-medicine-daily",
        groupId: "clinic-patients",
        priority: 9,
        regionId: "town-center",
        resourceId: "medicine"
      }
    ]);
  });

  it("builds a constrained three tick small town day", () => {
    const scenario = buildSimulationResourceNetworkRegionalSmallTownDailyRoutineScenario();

    expect(scenario.regions.find((region) => region.id === "town-center")?.demands?.map((demand) => ({
      amountSchedule: demand.amountSchedule,
      id: demand.id
    }))).toEqual([
      { amountSchedule: [2, 3, 1], id: "households-food-daily" },
      { amountSchedule: [3, 3, 2], id: "households-water-daily" },
      { amountSchedule: [0, 2, 0], id: "clinic-patients-medicine-daily" }
    ]);
    expect(scenario.routes?.map((route) => [route.id, route.capacitySchedule])).toEqual([
      ["farm-road", [1, 1, 1]],
      ["water-main", [2, 2, 2]],
      ["clinic-shuttle", [0, 1, 0]]
    ]);
  });

  it("stabilizes the daily routine with the full town response branch", () => {
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      runSimulationResourceNetworkRegionalSmallTownDailyRoutineCycle()
    );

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
      selectedBranchId: "stabilize-town-day",
      status: "matched",
      turnId: "day-shift"
    });
  });

  it("keeps day branch tick counts explicit", () => {
    expect(buildSimulationResourceNetworkRegionalSmallTownDailyRoutineBranches().map((branch) => ({
      budget: branch.options.turns[0]?.budget,
      id: branch.id,
      tickCount: branch.options.tickCount
    }))).toEqual([
      { budget: 0, id: "observe-town-day", tickCount: 3 },
      { budget: 3, id: "partial-town-day", tickCount: 3 },
      { budget: 5, id: "stabilize-town-day", tickCount: 3 }
    ]);
  });
});
