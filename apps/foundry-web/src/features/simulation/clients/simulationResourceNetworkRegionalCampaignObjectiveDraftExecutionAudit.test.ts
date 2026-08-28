import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalCampaignObjectiveDraft,
  draftSimulationResourceNetworkRegionalCampaignObjectiveAction
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraft";
import {
  executeSimulationResourceNetworkRegionalCampaignObjectiveDraft
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraftExecutor";
import {
  auditSimulationResourceNetworkRegionalCampaignObjectiveDraftExecution
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit";

describe("simulation resource network regional campaign objective draft execution audit", () => {
  it("matches the expected outcome after applying a ready draft", () => {
    const scenario = auditScenario();
    const draft = draftSimulationResourceNetworkRegionalCampaignObjectiveAction(
      scenario,
      auditPolicy(),
      auditInterventions(),
      auditBranches(),
      auditObjectives()
    );
    const execution = executeSimulationResourceNetworkRegionalCampaignObjectiveDraft(scenario, draft);

    expect(auditSimulationResourceNetworkRegionalCampaignObjectiveDraftExecution(
      execution,
      auditPolicy(),
      { tickCount: 1 }
    )).toEqual({
      actualGovernanceScore: 100,
      actualTotalUnmetDemand: 0,
      expectedGovernanceScore: 100,
      expectedTotalUnmetDemand: 0,
      governanceScoreDelta: 0,
      kind: "simulation_resource_network_regional_campaign_objective_draft_execution_audit",
      status: "matched",
      totalUnmetDemandDelta: 0
    });
  });

  it("skips audits for blocked executions", () => {
    const scenario = auditScenario();
    const draft = buildSimulationResourceNetworkRegionalCampaignObjectiveDraft(
      {
        expectedGovernanceScore: 0,
        expectedObjectiveScore: 0,
        expectedStars: 0,
        expectedTotalUnmetDemand: 0,
        kind: "simulation_resource_network_regional_campaign_objective_recommendation",
        rationale: {
          achievedObjectiveIds: [],
          failedObjectiveIds: []
        },
        status: "unavailable"
      },
      auditInterventions()
    );
    const execution = executeSimulationResourceNetworkRegionalCampaignObjectiveDraft(scenario, draft);

    expect(auditSimulationResourceNetworkRegionalCampaignObjectiveDraftExecution(
      execution,
      auditPolicy(),
      { tickCount: 1 }
    )).toMatchObject({
      status: "skipped"
    });
  });
});

function auditBranches() {
  return [
    {
      id: "do-nothing",
      options: {
        tickCount: 1,
        turns: [{ budget: 0, id: "turn-one" }]
      }
    },
    {
      id: "stabilize",
      options: {
        tickCount: 1,
        turns: [{ budget: 2, id: "turn-one" }]
      }
    }
  ];
}

function auditInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function auditObjectives() {
  return [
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
  ];
}

function auditPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function auditScenario() {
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
