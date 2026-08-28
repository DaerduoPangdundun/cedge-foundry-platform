import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyResourceNetworkRegionalScenarioDraft } from "../snapshot-adapters/ontology_resource_network_snapshot_adapter.js";
import {
  buildTownResourceNetworkTickOutput,
  createTownResourceNetworkBootstrapTick,
  createTownResourceNetworkRunParameters,
  townResourceNetworkScenarioFromParameters
} from "./town_resource_network_scenario_factory.js";

describe("town resource-network scenario factory", () => {
  it("creates run parameters that keep the resource-network draft behind the simulation boundary", () => {
    const parameters = createTownResourceNetworkRunParameters(scenarioFixture());

    assert.equal(parameters.townResourceNetworkVersion, 1);
    assert.equal(townResourceNetworkScenarioFromParameters(parameters)?.regions.length, 2);
    assert.notEqual(townResourceNetworkScenarioFromParameters(parameters), scenarioFixture());
  });

  it("builds a bootstrap tick that the simulation ledger can commit directly", () => {
    const tick = createTownResourceNetworkBootstrapTick(scenarioFixture(), {
      label: "Test Town",
      simTime: "2026-06-27T00:00:00.000Z"
    });

    assert.equal(tick.simTime, "2026-06-27T00:00:00.000Z");
    assert.deepEqual(tick.events?.map((event) => event.eventType), ["town.resource_network.ready"]);
    assert.deepEqual(tick.statePatches?.map((state) => state.objectId), ["farm", "homes"]);
    assert.equal(tick.metrics?.find((metric) => metric.metricKey === "town.resource.food")?.metricValue, 10);
  });

  it("advances resource movement and unmet demand as a deterministic world snapshot", () => {
    const output = buildTownResourceNetworkTickOutput({
      elapsedTicks: 2,
      scenario: scenarioFixture()
    });
    const farm = output.statePatches.find((state) => state.objectId === "farm");
    const homes = output.statePatches.find((state) => state.objectId === "homes");

    assert.equal(output.summary.totalInventory, 4);
    assert.equal(output.summary.totalUnmetDemand, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resource.food")?.metricValue, 4);
    assert.equal((farm?.state.inventory as Record<string, number>).food, 4);
    assert.equal((homes?.state.inventory as Record<string, number>).food, 0);
    assert.equal(homes?.derivedMetrics?.unmetDemand, 2);
    assert.equal(output.events[0]?.eventType, "town.resource.shortage");
    const recommendations = output.events.filter((event) => event.eventType === "town.policy.recommendation");
    const recommendation = recommendations[0];
    assert.equal(recommendations.length, 2);
    assert.equal(recommendation?.payload?.actionTypeId, "town.policy.adjust_inventory");
    assert.equal(recommendation?.payload?.strategy, "buffer");
    assert.equal(recommendation?.payload?.expectedUnmetDemandAfter, 0);
    assert.deepEqual(recommendation?.payload?.targetObjectIds, ["homes"]);
  });

  it("applies service policy interventions to the current tick only", () => {
    const baseline = buildTownResourceNetworkTickOutput({
      elapsedTicks: 1,
      scenario: utilityScenario()
    });
    const boosted = buildTownResourceNetworkTickOutput({
      elapsedTicks: 1,
      interventions: [{
        kind: "service_boost",
        outputMultiplier: 2,
        regionIds: ["utility"]
      }],
      scenario: utilityScenario()
    });

    expectResource(baseline, "water", 0);
    expectResource(boosted, "water", 2);
    const policyEvent = boosted.events.find((event) => event.eventType === "town.policy.service_boost");
    assert.equal(policyEvent?.payload?.affectedRegionCount, 1);
    assert.equal(policyEvent?.payload?.totalProduced, 8);
    assert.equal(policyEvent?.payload?.totalUnmetDemand, 0);
    assert.match(String(policyEvent?.payload?.impactSummary), /produced 8 units, unmet demand 0/);
  });
});

function expectResource(output: ReturnType<typeof buildTownResourceNetworkTickOutput>, resourceId: string, value: number): void {
  assert.equal(output.metrics.find((metric) => metric.metricKey === `town.resource.${resourceId}`)?.metricValue, value);
}

function scenarioFixture(): OntologyResourceNetworkRegionalScenarioDraft {
  return {
    kind: "resource_network_regional_scenario",
    regions: [
      {
        activities: [],
        demands: [],
        id: "farm",
        initialInventory: { food: 10 },
        label: "Farm"
      },
      {
        activities: [],
        demands: [{
          amount: 4,
          id: "homes-food",
          priority: 10,
          resourceId: "food"
        }],
        id: "homes",
        initialInventory: { food: 0 },
        label: "Homes"
      }
    ],
    routes: [{
      capacity: 3,
      fromRegionId: "farm",
      id: "food-road",
      resourceId: "food",
      toRegionId: "homes"
    }]
  };
}

function utilityScenario(): OntologyResourceNetworkRegionalScenarioDraft {
  return {
    kind: "resource_network_regional_scenario",
    regions: [
      {
        activities: [{
          capacity: 4,
          id: "pump",
          outputs: { water: 1 }
        }],
        demands: [],
        id: "utility",
        initialInventory: { water: 0 },
        label: "Utility"
      },
      {
        activities: [],
        demands: [{
          amount: 6,
          id: "homes-water",
          priority: 10,
          resourceId: "water"
        }],
        id: "homes",
        initialInventory: { water: 0 },
        label: "Homes"
      }
    ],
    routes: [{
      capacity: 8,
      fromRegionId: "utility",
      id: "water-main",
      resourceId: "water",
      toRegionId: "homes"
    }]
  };
}
