import { describe, expect, it } from "vitest";
import { runSimulationResourceNetworkRegionalCampaign } from "./simulationResourceNetworkRegionalCampaign";
import { buildSimulationResourceNetworkRegionalCampaignSnapshot } from "./simulationResourceNetworkRegionalCampaignSnapshot";
import {
  evaluateSimulationResourceNetworkRegionalCampaignObjectives,
  starsForSimulationResourceNetworkRegionalCampaignObjectiveScore,
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveEvaluation
} from "./simulationResourceNetworkRegionalCampaignObjective";

describe("simulation resource network regional campaign objective", () => {
  it("marks campaign objectives as achieved", () => {
    const evaluation = evaluateSimulationResourceNetworkRegionalCampaignObjectives(
      snapshotFixture(2),
      [
        {
          id: "stabilize-city",
          maxShortageEvents: 0,
          maxTotalUnmetDemand: 0,
          minGovernanceScore: 100,
          minSelectedInterventionCount: 1
        }
      ]
    );

    expect(evaluation).toMatchObject({
      achievedObjectiveIds: ["stabilize-city"],
      failedObjectiveIds: [],
      objectiveCount: 1,
      objectiveScore: 100,
      status: "achieved"
    });
    expect(evaluation.results.map((result) => [result.type, result.status])).toEqual([
      ["governance_score", "achieved"],
      ["total_unmet_demand", "achieved"],
      ["shortage_events", "achieved"],
      ["selected_intervention_count", "achieved"]
    ]);
  });

  it("marks campaign objectives as failed", () => {
    const evaluation = evaluateSimulationResourceNetworkRegionalCampaignObjectives(
      snapshotFixture(0),
      [
        {
          id: "stabilize-city",
          maxShortageEvents: 0,
          maxTotalUnmetDemand: 0,
          minGovernanceScore: 100
        },
        {
          id: "take-action",
          minSelectedInterventionCount: 1
        }
      ]
    );

    expect(evaluation).toMatchObject({
      achievedObjectiveIds: [],
      failedObjectiveIds: ["stabilize-city", "take-action"],
      objectiveCount: 2,
      objectiveScore: 0,
      status: "failed"
    });
    expect(viewModelForSimulationResourceNetworkRegionalCampaignObjectiveEvaluation(evaluation)).toEqual({
      achievedCount: 0,
      failedCount: 2,
      objectiveScore: 0,
      primaryFailedObjectiveId: "stabilize-city",
      stars: 0,
      status: "failed"
    });
  });

  it("scores objective stars", () => {
    expect([
      starsForSimulationResourceNetworkRegionalCampaignObjectiveScore(100),
      starsForSimulationResourceNetworkRegionalCampaignObjectiveScore(66),
      starsForSimulationResourceNetworkRegionalCampaignObjectiveScore(33),
      starsForSimulationResourceNetworkRegionalCampaignObjectiveScore(0)
    ]).toEqual([3, 2, 1, 0]);
  });
});

function snapshotFixture(budget: number) {
  return buildSimulationResourceNetworkRegionalCampaignSnapshot(
    runSimulationResourceNetworkRegionalCampaign(
      campaignScenario(),
      campaignPolicy(),
      [
        {
          id: "seed-downtown",
          cost: 2,
          regionInventoryDeltas: { downtown: { goods: 2 } }
        }
      ],
      {
        tickCount: 1,
        turns: [{ budget, id: "turn-one" }]
      }
    )
  ).snapshot;
}

function campaignPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function campaignScenario() {
  return {
    regions: [
      {
        activities: [],
        demands: [
          {
            amount: 6,
            id: "hospital",
            priority: 10,
            resourceId: "goods"
          }
        ],
        id: "downtown",
        initialInventory: { goods: 0 }
      },
      {
        activities: [],
        id: "suburb",
        initialInventory: { goods: 10 }
      }
    ],
    routes: [
      {
        capacity: 4,
        fromRegionId: "suburb",
        id: "suburb-to-downtown",
        resourceId: "goods",
        toRegionId: "downtown"
      }
    ]
  };
}
