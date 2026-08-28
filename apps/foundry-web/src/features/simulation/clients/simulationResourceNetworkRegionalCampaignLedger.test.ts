import { describe, expect, it } from "vitest";
import { runSimulationResourceNetworkRegionalCampaign } from "./simulationResourceNetworkRegionalCampaign";
import {
  buildSimulationResourceNetworkRegionalCampaignLedger,
  filterSimulationResourceNetworkRegionalCampaignLedgerEvents,
  summarizeSimulationResourceNetworkRegionalCampaignLedgerEvents,
  viewModelForSimulationResourceNetworkRegionalCampaignLedger
} from "./simulationResourceNetworkRegionalCampaignLedger";

describe("simulation resource network regional campaign ledger", () => {
  it("builds ledger events from campaign turns", () => {
    const ledger = buildSimulationResourceNetworkRegionalCampaignLedger(campaignFixture());

    expect(ledger.events.map((event) => [event.turnId, event.kind, event.value ?? event.score ?? null])).toEqual([
      ["stabilize", "turn_started", null],
      ["stabilize", "interventions_selected", 1],
      ["stabilize", "policy_scored", 100],
      ["route-pressure", "turn_started", null],
      ["route-pressure", "interventions_selected", 0],
      ["route-pressure", "policy_scored", 50],
      ["route-pressure", "shortage_detected", 4]
    ]);
    expect(ledger.summary).toEqual({
      eventCount: 7,
      interventionCount: 1,
      shortageEventCount: 1,
      turnCount: 2
    });
  });

  it("filters and summarizes ledger events", () => {
    const ledger = buildSimulationResourceNetworkRegionalCampaignLedger(campaignFixture());
    const shortages = filterSimulationResourceNetworkRegionalCampaignLedgerEvents(ledger.events, "shortage_detected");

    expect(shortages).toHaveLength(1);
    expect(shortages[0]).toMatchObject({
      turnId: "route-pressure",
      value: 4
    });
    expect(summarizeSimulationResourceNetworkRegionalCampaignLedgerEvents(shortages)).toEqual({
      eventCount: 1,
      interventionCount: 0,
      shortageEventCount: 1,
      turnCount: 1
    });
  });

  it("builds a ledger view model", () => {
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaignLedger(
      buildSimulationResourceNetworkRegionalCampaignLedger(campaignFixture())
    );

    expect(viewModel).toEqual({
      hasShortage: true,
      latestMessages: [
        "route-pressure selected 0 interventions",
        "route-pressure governance score 50",
        "route-pressure unmet demand 4"
      ],
      lastGovernanceScore: 50,
      summary: {
        eventCount: 7,
        interventionCount: 1,
        shortageEventCount: 1,
        turnCount: 2
      }
    });
  });
});

function campaignFixture() {
  return runSimulationResourceNetworkRegionalCampaign(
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
      turns: [
        {
          budget: 2,
          id: "stabilize"
        },
        {
          budget: 0,
          id: "route-pressure",
          shocks: [
            {
              id: "route-limit",
              endTick: 1,
              routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
              startTick: 1
            }
          ]
        }
      ]
    }
  );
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
