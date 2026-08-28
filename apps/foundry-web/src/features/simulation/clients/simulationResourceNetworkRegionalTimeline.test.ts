import { describe, expect, it } from "vitest";
import { runSimulationResourceNetworkRegional } from "./simulationResourceNetworkRegion";
import {
  detectSimulationResourceNetworkRegionalTimelineKeyframes,
  summarizeSimulationResourceNetworkRegionalTimeline,
  timelineSimulationResourceNetworkRegionalRun
} from "./simulationResourceNetworkRegionalTimeline";

describe("simulation resource network regional timeline", () => {
  it("builds regional frames from network tick metrics", () => {
    const timeline = timelineSimulationResourceNetworkRegionalRun(
      runSimulationResourceNetworkRegional(regionalTimelineScenario(), { tickCount: 2 })
    );

    expect(timeline).toEqual([
      {
        regions: [
          {
            fulfillmentRate: 1 / 3,
            id: "downtown",
            inventory: { goods: 0 },
            served: 2,
            unmetDemand: 4
          },
          {
            fulfillmentRate: 1,
            id: "suburb",
            inventory: { goods: 8 },
            served: 0,
            unmetDemand: 0
          }
        ],
        routes: [
          {
            capacity: 2,
            id: "suburb-to-downtown",
            runAmount: 2,
            utilizationRate: 1
          }
        ],
        tickIndex: 1
      },
      {
        regions: [
          {
            fulfillmentRate: 2 / 3,
            id: "downtown",
            inventory: { goods: 0 },
            served: 4,
            unmetDemand: 2
          },
          {
            fulfillmentRate: 1,
            id: "suburb",
            inventory: { goods: 4 },
            served: 0,
            unmetDemand: 0
          }
        ],
        routes: [
          {
            capacity: 4,
            id: "suburb-to-downtown",
            runAmount: 4,
            utilizationRate: 1
          }
        ],
        tickIndex: 2
      }
    ]);
  });

  it("summarizes regional timelines for replay surfaces", () => {
    const summary = summarizeSimulationResourceNetworkRegionalTimeline(
      timelineSimulationResourceNetworkRegionalRun(
        runSimulationResourceNetworkRegional(regionalTimelineScenario(), { tickCount: 2 })
      )
    );

    expect(summary).toEqual({
      frameCount: 2,
      lowestFulfillmentRate: 1 / 3,
      peakRouteUtilizationRate: 1,
      totalServed: 6,
      totalUnmetDemand: 6
    });
  });

  it("detects replay keyframes", () => {
    const keyframes = detectSimulationResourceNetworkRegionalTimelineKeyframes(
      timelineSimulationResourceNetworkRegionalRun(
        runSimulationResourceNetworkRegional(regionalTimelineScenario(), { tickCount: 2 })
      )
    );

    expect(keyframes).toEqual({
      firstRouteSaturationTick: 1,
      firstShortageTick: 1,
      worstFulfillmentTick: 1
    });
  });
});

function regionalTimelineScenario() {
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
        capacitySchedule: [2, 4],
        fromRegionId: "suburb",
        id: "suburb-to-downtown",
        resourceId: "goods",
        toRegionId: "downtown"
      }
    ]
  };
}
