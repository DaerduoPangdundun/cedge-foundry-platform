import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SIMULATION_LIMITS } from "../simulation_limits.js";
import type { OntologyResourceNetworkRegionalScenarioDraft } from "../snapshot-adapters/ontology_resource_network_snapshot_adapter.js";
import { createPlatformSimulationService } from "../platform_simulation.js";
import { createTownResourceNetworkRunParameters } from "../scenario-factories/town_resource_network_scenario_factory.js";
import { createTownResidentBehaviorRunParameters } from "./town_resident_behavior_tick_output.js";
import { createTownResourceNetworkTickRunner } from "./town_resource_network_tick_runner.js";

describe("town resource-network tick runner", () => {
  it("commits deterministic town evolution through the platform simulation service", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });
    const scope = { projectId: "project-town" };

    await simulation.createScenario({
      scenarioId: "scenario-town-network",
      name: "Town resource network",
      parameters: createTownResourceNetworkRunParameters(scenarioFixture()),
      profile: "city"
    }, scope);
    await simulation.createRun("scenario-town-network", {
      runId: "run-town-network"
    }, scope);

    const firstTick = await simulation.advanceRunTick("run-town-network", {}, scope);
    const secondTick = await simulation.advanceRunTick("run-town-network", {}, scope);
    const homes = await simulation.listState("run-town-network", { objectId: "homes" }, scope);

    assert.equal(firstTick.run.currentTick, 1);
    assert.equal(secondTick.run.currentTick, 2);
    assert.equal(firstTick.tick.diagnostics?.[0]?.rulePackId, "town-resource-network-inline");
    assert.equal(firstTick.metrics.find((metric) => metric.metricKey === "town.resource.food")?.metricValue, 7);
    assert.equal(secondTick.metrics.find((metric) => metric.metricKey === "town.resource.food")?.metricValue, 4);
    assert.equal(secondTick.events[0]?.eventType, "town.resource.shortage");
    assert.equal(homes.items[0]?.tickIndex, 2);
    assert.equal(homes.items[0]?.derivedMetrics.unmetDemand, 1);
  });

  it("continues resource flow from committed district inventory", async () => {
    const runner = createTownResourceNetworkTickRunner();
    const output = await runner.advance({
      currentState: [{
        derivedMetrics: {},
        objectId: "farm",
        objectTypeId: "town_district",
        runId: "run-town-network",
        state: { inventory: { food: 100 } },
        tickIndex: 1,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "homes",
        objectTypeId: "town_district",
        runId: "run-town-network",
        state: { inventory: { food: 0 } },
        tickIndex: 1,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      intents: [],
      limits: DEFAULT_SIMULATION_LIMITS,
      request: { tickIndex: 2 },
      run: {
        clockMode: "manual",
        createdAt: "2026-06-28T00:00:00.000Z",
        currentTick: 1,
        parameters: createTownResourceNetworkRunParameters(scenarioFixture()),
        runId: "run-town-network",
        scenarioId: "scenario-town-network",
        snapshot: {},
        status: "created",
        updatedAt: "2026-06-28T00:00:00.000Z"
      },
      scope: {}
    });
    const farmInventory = output.statePatches.find((patch) => patch.objectId === "farm")?.state.inventory as Record<string, unknown> | undefined;

    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resource.food")?.metricValue, 97);
    assert.equal(farmInventory?.food, 97);
    assert.equal(output.statePatches.find((patch) => patch.objectId === "homes")?.derivedMetrics?.unmetDemand, 1);
  });

  it("stays quiet for runs without a town resource-network scenario", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-plain",
      name: "Plain scenario"
    });
    await simulation.createRun("scenario-plain", {
      runId: "run-plain"
    });

    const tick = await simulation.advanceRunTick("run-plain", {});

    assert.equal(tick.tick.diagnostics?.length, 0);
    assert.deepEqual(tick.events.map((event) => event.eventType), ["simulation.tick"]);
    assert.deepEqual(tick.metrics.map((metric) => metric.metricKey), ["tick.event_count"]);
    assert.equal(tick.states.length, 0);
  });

  it("applies service adjustment intents during the next tick", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-service-policy",
      name: "Service policy",
      parameters: createTownResourceNetworkRunParameters(utilityScenario()),
      profile: "city"
    });
    await simulation.createRun("scenario-service-policy", {
      runId: "run-service-policy"
    });

    const tick = await simulation.advanceRunTick("run-service-policy", {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        parameters: {
          outputMultiplier: 2
        },
        targetObjectIds: ["utility"]
      }]
    });

    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.resource.water")?.metricValue, 2);
    assert.equal(tick.events.find((event) => event.eventType === "town.policy.service_boost")?.payload.outputMultiplier, 2);
  });

  it("commits policy effect state for executed town policy intents", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-policy-effect",
      name: "Policy effect",
      parameters: createTownResourceNetworkRunParameters(utilityScenario()),
      profile: "city"
    });
    await simulation.createRun("scenario-policy-effect", {
      runId: "run-policy-effect"
    });

    const tick = await simulation.advanceRunTick("run-policy-effect", {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        actorId: "planner-a",
        evidenceEventId: "event-rec-service",
        evidenceSource: "proposal_evidence",
        parameters: {
          outputMultiplier: 2.25
        },
        priorityScore: 0.82,
        targetObjectIds: ["utility"]
      }]
    });
    const policyEffects = await simulation.listState("run-policy-effect", { objectTypeId: "town_policy_effect" });
    const controller = await simulation.listState("run-policy-effect", { objectId: "town-policy-controller" });

    assert.equal(policyEffects.items.length, 1);
    assert.equal(policyEffects.items[0]?.state.actionTypeId, "town.policy.adjust_services");
    assert.equal(policyEffects.items[0]?.state.evidenceEventId, "event-rec-service");
    assert.equal(policyEffects.items[0]?.state.evidenceSource, "proposal_evidence");
    assert.equal(policyEffects.items[0]?.state.effectKind, "service");
    assert.equal(policyEffects.items[0]?.state.intensity, 1.25);
    assert.equal(policyEffects.items[0]?.state.priorityScore, 0.82);
    assert.equal(policyEffects.items[0]?.state.remainingTicks, 2);
    assert.equal(policyEffects.items[0]?.state.status, "active");
    assert.equal(policyEffects.items[0]?.derivedMetrics.estimatedCost, 10);
    const activeEvent = tick.events.find((event) => event.eventType === "town.policy.effect_active");
    assert.equal(activeEvent?.payload.evidenceEventId, "event-rec-service");
    assert.equal(activeEvent?.payload.evidenceSource, "proposal_evidence");
    assert.equal(activeEvent?.payload.priorityScore, 0.82);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.effects.active")?.metricValue, 1);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.effects.evidence_backed_count")?.metricValue, 1);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.effects.missing_evidence_count")?.metricValue, 0);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.effects.evidence_coverage_state")?.dimensions?.state, "covered");
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.state")?.dimensions?.state, "active");
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.max_remaining_ticks")?.metricValue, 2);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.priority_scored_count")?.metricValue, 1);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.average_priority_score")?.metricValue, 0.82);
    assert.equal(controller.items[0]?.objectTypeId, "town_policy_controller");
    assert.equal(controller.items[0]?.state.activeEffectCount, 1);
    assert.deepEqual(controller.items[0]?.state.actionTypeIds, ["town.policy.adjust_services"]);
  });

  it("replays active policy effects from state and supports cancellation", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-policy-lifecycle",
      name: "Policy lifecycle",
      parameters: createTownResourceNetworkRunParameters(utilityScenario()),
      profile: "city"
    });
    await simulation.createRun("scenario-policy-lifecycle", {
      runId: "run-policy-lifecycle"
    });

    await simulation.advanceRunTick("run-policy-lifecycle", {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        parameters: {
          outputMultiplier: 2.5
        },
        targetObjectIds: ["utility"]
      }]
    });
    const secondTick = await simulation.advanceRunTick("run-policy-lifecycle", {});
    const activeEffect = await simulation.listState("run-policy-lifecycle", { objectTypeId: "town_policy_effect" });
    const effectId = activeEffect.items[0]?.objectId;

    assert.equal(secondTick.events.some((event) => event.eventType === "town.policy.service_boost"), true);
    assert.equal(activeEffect.items[0]?.state.remainingTicks, 1);
    assert.equal(activeEffect.items[0]?.state.status, "active");
    assert.equal(activeEffect.items[0]?.state.effectiveIntensity, 0.5);

    const cancelledTick = await simulation.advanceRunTick("run-policy-lifecycle", {
      intents: [{
        actionTypeId: "town.policy.cancel_effects",
        targetObjectIds: [String(effectId)]
      }]
    });
    const cancelledEffect = await simulation.listState("run-policy-lifecycle", { objectId: String(effectId) });

    assert.equal(cancelledTick.events.some((event) => event.eventType === "town.policy.effect_cancelled"), true);
    assert.equal(cancelledEffect.items[0]?.state.status, "cancelled");
    assert.equal(cancelledEffect.items[0]?.state.cancelledAtTick, 3);
    assert.equal(cancelledEffect.items[0]?.state.effectiveIntensity, 0);
  });

  it("cancels household income policy effects by active effect id", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-household-income-cancel",
      name: "Household income cancel",
      parameters: createTownResourceNetworkRunParameters(utilityScenario()),
      profile: "city"
    });
    await simulation.createRun("scenario-household-income-cancel", {
      runId: "run-household-income-cancel"
    });

    await simulation.advanceRunTick("run-household-income-cancel", {
      intents: [{
        actionTypeId: "town.policy.household_income_support",
        intentId: "intent-household-income",
        parameters: {
          supportMultiplier: 1.15
        },
        targetObjectIds: ["household-a"]
      }]
    });
    const activeEffect = await simulation.listState("run-household-income-cancel", { objectTypeId: "town_policy_effect" });
    const effectId = activeEffect.items[0]?.objectId;

    assert.equal(activeEffect.items[0]?.state.effectKind, "household_income");
    assert.equal(activeEffect.items[0]?.state.status, "active");

    const cancelledTick = await simulation.advanceRunTick("run-household-income-cancel", {
      intents: [{
        actionTypeId: "town.policy.cancel_effects",
        targetObjectIds: [String(effectId)]
      }]
    });
    const cancelledEffect = await simulation.listState("run-household-income-cancel", { objectId: String(effectId) });

    assert.equal(cancelledTick.events.some((event) => event.eventType === "town.policy.effect_cancelled" && event.subjectObjectId === effectId), true);
    assert.equal(cancelledEffect.items[0]?.state.status, "cancelled");
    assert.equal(cancelledEffect.items[0]?.state.cancelledAtTick, 2);
    assert.equal(cancelledTick.metrics.find((metric) => metric.metricKey === "town.policy.effects.active")?.metricValue, 0);
  });

  it("emits an expiration event when an active policy reaches the end of its duration", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-policy-expiry",
      name: "Policy expiry",
      parameters: createTownResourceNetworkRunParameters(utilityScenario()),
      profile: "city"
    });
    await simulation.createRun("scenario-policy-expiry", {
      runId: "run-policy-expiry"
    });

    await simulation.advanceRunTick("run-policy-expiry", {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        parameters: {
          durationTicks: 2,
          outputMultiplier: 2
        },
        targetObjectIds: ["utility"]
      }]
    });
    const expiredTick = await simulation.advanceRunTick("run-policy-expiry", {});
    const effect = await simulation.listState("run-policy-expiry", { objectTypeId: "town_policy_effect" });

    assert.equal(expiredTick.events.some((event) => event.eventType === "town.policy.effect_expired"), true);
    assert.equal(effect.items[0]?.state.status, "expired");
    assert.equal(expiredTick.metrics.find((metric) => metric.metricKey === "town.policy.effects.active")?.metricValue, 0);
  });

  it("emits executable recommendation events when shortages remain", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-recommendation",
      name: "Recommendation",
      parameters: createTownResourceNetworkRunParameters(utilityScenario()),
      profile: "city"
    });
    await simulation.createRun("scenario-recommendation", {
      runId: "run-recommendation"
    });

    const tick = await simulation.advanceRunTick("run-recommendation", {});
    const recommendations = tick.events.filter((event) => event.eventType === "town.policy.recommendation");
    const recommendation = recommendations.find((event) => event.payload.strategy === "aggressive");

    assert.equal(recommendations.length, 3);
    assert.equal(recommendation?.payload.actionTypeId, "town.policy.adjust_services");
    assert.equal(typeof recommendation?.payload.priorityScore, "number");
    assert.deepEqual(recommendation?.payload.targetObjectIds, ["utility"]);
    assert.equal((recommendation?.payload.parameters as Record<string, unknown>).outputMultiplier, 1.75);
    assert.equal(recommendation?.payload.expectedUnmetDemandAfter, 0);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.affordability.recommendation_count")?.metricValue, 3);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.affordability.budget_current")?.metricValue, 0);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.policy.affordability.state")?.metricValue, 2);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.run.health.state")?.metricValue, 2);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.run.health.blockers")?.metricValue, 1);
  });

  it("maps resource shortages onto facility bottleneck recommendation events from current state", async () => {
    const runner = createTownResourceNetworkTickRunner();
    const output = await runner.advance({
      currentState: [{
        derivedMetrics: {},
        objectId: "farm",
        objectTypeId: "town_district",
        runId: "run-facility-bottleneck",
        state: { height: 120, inventory: { food: 10 }, width: 120, x: 0, y: 0 },
        tickIndex: 0,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "homes",
        objectTypeId: "town_district",
        runId: "run-facility-bottleneck",
        state: { height: 120, inventory: { food: 0 }, width: 120, x: 200, y: 0 },
        tickIndex: 0,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: { load: 0.86 },
        objectId: "grain-depot",
        objectTypeId: "town_facility",
        runId: "run-facility-bottleneck",
        state: {
          kind: "warehouse",
          load: 0.86,
          name: "Grain Depot",
          x: 220,
          y: 20
        },
        tickIndex: 0,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      intents: [],
      limits: DEFAULT_SIMULATION_LIMITS,
      request: { tickIndex: 1 },
      run: {
        clockMode: "manual",
        createdAt: "2026-06-28T00:00:00.000Z",
        currentTick: 0,
        parameters: createTownResourceNetworkRunParameters(scenarioFixture()),
        runId: "run-facility-bottleneck",
        scenarioId: "scenario-facility-bottleneck",
        snapshot: {},
        status: "created",
        updatedAt: "2026-06-28T00:00:00.000Z"
      },
      scope: {}
    });
    const recommendation = output.events.find((event) => event.payload?.parameters && (event.payload.parameters as Record<string, unknown>).focus === "facility_bottleneck");

    assert.equal(recommendation?.eventType, "town.policy.recommendation");
    assert.equal(recommendation?.subjectObjectId, "grain-depot");
    assert.equal(recommendation?.payload?.actionTypeId, "town.policy.adjust_inventory");
    assert.equal((recommendation?.payload?.parameters as Record<string, unknown>).resourceId, "food");
    assert.deepEqual((recommendation?.payload?.parameters as Record<string, unknown>).facilityIds, ["grain-depot"]);
    assert.deepEqual(recommendation?.payload?.targetObjectIds, ["grain-depot", "homes", "farm"]);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.facility_bottleneck.count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.facility_bottleneck.state")?.dimensions?.state, "watch");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.facility_bottleneck.state")?.dimensions?.topFacilityId, "grain-depot");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.facility_bottleneck.top_score")?.metricValue, 0.08);
  });

  it("commits facility load state patches from resource pressure and policy relief", async () => {
    const runner = createTownResourceNetworkTickRunner();
    const output = await runner.advance({
      currentState: [{
        derivedMetrics: {},
        objectId: "farm",
        objectTypeId: "town_district",
        runId: "run-facility-load",
        state: { height: 120, inventory: { food: 10 }, width: 120, x: 0, y: 0 },
        tickIndex: 0,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "homes",
        objectTypeId: "town_district",
        runId: "run-facility-load",
        state: { height: 120, inventory: { food: 0 }, width: 120, x: 200, y: 0 },
        tickIndex: 0,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: { load: 0.86 },
        objectId: "grain-depot",
        objectTypeId: "town_facility",
        runId: "run-facility-load",
        state: {
          kind: "warehouse",
          load: 0.86,
          name: "Grain Depot",
          x: 220,
          y: 20
        },
        tickIndex: 0,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      intents: [{
        actionTypeId: "town.policy.adjust_inventory",
        actorType: "user",
        createdAt: "2026-06-28T00:00:00.000Z",
        intentId: "intent-facility-buffer",
        parameters: {
          amount: 4,
          facilityIds: ["grain-depot"],
          focus: "facility_bottleneck",
          regionIds: ["homes"],
          resourceId: "food"
        },
        runId: "run-facility-load",
        status: "accepted",
        targetObjectIds: ["grain-depot", "homes"],
        tickIndex: 1
      }],
      limits: DEFAULT_SIMULATION_LIMITS,
      request: { tickIndex: 1 },
      run: {
        clockMode: "manual",
        createdAt: "2026-06-28T00:00:00.000Z",
        currentTick: 0,
        parameters: createTownResourceNetworkRunParameters(scenarioFixture()),
        runId: "run-facility-load",
        scenarioId: "scenario-facility-load",
        snapshot: {},
        status: "created",
        updatedAt: "2026-06-28T00:00:00.000Z"
      },
      scope: {}
    });
    const facility = output.statePatches.find((patch) => patch.objectTypeId === "town_facility" && patch.objectId === "grain-depot");

    assert.equal(facility?.state.load, 0.755);
    assert.equal(facility?.derivedMetrics?.policyRelief, 0.12);
  });

  it("commits resident behavior events and state patches from run parameters", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-resident-behavior",
      name: "Resident behavior",
      parameters: {
        ...createTownResourceNetworkRunParameters(utilityScenario()),
        ...createTownResidentBehaviorRunParameters([{
          currentRegionId: "homes",
          householdId: "household-a",
          id: "resident-a",
          label: "Resident A",
          ontologyTypeId: "ontology:worker",
          serviceNeed: 0.86,
          stress: 0.78,
          traits: { behaviorSeed: 7, tags: ["worker"] }
        }])
      },
      profile: "city"
    });
    await simulation.createRun("scenario-resident-behavior", {
      runId: "run-resident-behavior"
    });

    const tick = await simulation.advanceRunTick("run-resident-behavior", {
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        targetObjectIds: ["resident-a"]
      }]
    });
    const residentState = await simulation.listState("run-resident-behavior", { objectId: "resident-a" });

    assert.equal(tick.tick.diagnostics?.some((diagnostic) => diagnostic.code === "town.resident_behavior.tick"), true);
    assert.equal(tick.events.some((event) => event.eventType === "town.resident.behavior.intent"), true);
    assert.equal(tick.metrics.find((metric) => metric.metricKey === "town.resident.behavior.coverage_rate")?.metricValue, 1);
    assert.equal(residentState.items[0]?.objectTypeId, "town_resident");
    assert.equal(residentState.items[0]?.state.behaviorIntent, "seek_care");
    assert.equal(residentState.items[0]?.state.behaviorCoverage, "covered");
  });

  it("feeds resource pressure metrics into resident and household state patches", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await simulation.createScenario({
      scenarioId: "scenario-resident-resource-pressure",
      name: "Resident resource pressure",
      parameters: {
        ...createTownResourceNetworkRunParameters(noSupplyFoodScenario()),
        ...createTownResidentBehaviorRunParameters([{
          currentRegionId: "homes",
          health: 0.8,
          householdId: "household-a",
          id: "resident-a",
          label: "Resident A",
          mobility: 0.8,
          ontologyTypeId: "ontology:worker",
          serviceNeed: 0.5,
          stress: 0.5,
          traits: { behaviorSeed: 7, resourcePriority: "food", tags: ["worker"] }
        }])
      },
      profile: "city"
    });
    await simulation.createRun("scenario-resident-resource-pressure", {
      runId: "run-resident-resource-pressure"
    });

    await simulation.advanceRunTick("run-resident-resource-pressure", {});
    const residentState = await simulation.listState("run-resident-resource-pressure", { objectId: "resident-a" });
    const householdState = await simulation.listState("run-resident-resource-pressure", { objectId: "household-a" });

    assert.equal(residentState.items[0]?.state.serviceNeed, 0.536);
    assert.equal(residentState.items[0]?.state.stress, 0.526);
    assert.equal(residentState.items[0]?.state.health, 0.788);
    assert.equal(residentState.items[0]?.state.mobility, 0.786);
    assert.equal(householdState.items[0]?.state.resourceNeed, 0.576);
    assert.equal(householdState.items[0]?.state.stress, 0.551);
  });
});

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

function noSupplyFoodScenario(): OntologyResourceNetworkRegionalScenarioDraft {
  return {
    kind: "resource_network_regional_scenario",
    regions: [{
      activities: [],
      demands: [{
        amount: 10,
        id: "homes-food",
        priority: 10,
        resourceId: "food"
      }],
      id: "homes",
      initialInventory: { food: 0 },
      label: "Homes"
    }],
    routes: []
  };
}
