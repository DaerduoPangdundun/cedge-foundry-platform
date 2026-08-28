import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTownResidentBehaviorTickOutput,
  createTownResidentBehaviorRunParameters,
  townResidentBehaviorResidentsFromParameters
} from "./town_resident_behavior_tick_output.js";

describe("town resident behavior tick output", () => {
  it("builds resident intent events, metrics, and state patches", () => {
    const output = buildTownResidentBehaviorTickOutput({
      elapsedTicks: 3,
      intents: [],
      residents: [{
        currentRegionId: "homes",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:worker",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { behaviorSeed: 42, tags: ["worker"] }
      }]
    });

    assert.equal(output.summary.residentCount, 1);
    assert.equal(output.summary.highPriorityIntents, 1);
    assert.equal(output.summary.missedHighPriorityIntents, 1);
    assert.equal(output.summary.intensity, "boosted");
    assert.equal(output.events[0]?.eventType, "town.resident.behavior.intent");
    assert.equal(output.events[0]?.payload?.type, "seek_care");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.intent.attention_state")?.dimensions?.state, "risk");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.intent.high_priority_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.intent.seek_care_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.coverage_state")?.dimensions?.state, "missed");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.covered_count")?.metricValue, 0);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.high_priority_missed")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.dossier_queue.state")?.dimensions?.state, "risk");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.dossier_queue.risk_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.ontology_linked_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.state")?.dimensions?.state, "watch");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.attention_state")?.dimensions?.state, "risk");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.linked_identity_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.risk_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.total_residents")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_queue.state")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_queue.critical_count")?.metricValue, 1);
    assert.equal(output.statePatches[0]?.objectTypeId, "town_resident");
    assert.equal(output.statePatches[0]?.state.behaviorIntent, "seek_care");
  });

  it("marks high-priority behavior covered when a policy targets the resident", () => {
    const output = buildTownResidentBehaviorTickOutput({
      elapsedTicks: 4,
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        actorType: "user",
        createdAt: "2026-06-28T00:00:00.000Z",
        intentId: "intent-a",
        parameters: {},
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["resident-a"],
        tickIndex: 4
      }],
      residents: [{
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });

    assert.equal(output.summary.coveredHighPriorityIntents, 1);
    assert.equal(output.summary.missedHighPriorityIntents, 0);
    assert.equal(output.summary.intensity, "baseline");
    assert.equal(output.events[0]?.payload?.covered, true);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.coverage_rate")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.coverage_state")?.dimensions?.state, "covered");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.behavior.high_priority_covered")?.metricValue, 1);
    assert.equal(output.statePatches[0]?.state.behaviorCoverage, "covered");
    assert.equal(output.statePatches[0]?.state.serviceNeed, 0.712);
    assert.equal(output.statePatches[0]?.state.stress, 0.583);
  });

  it("persists resident policy intent evidence into policy effects", () => {
    const output = buildTownResidentBehaviorTickOutput({
      elapsedTicks: 4,
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        actorType: "user",
        createdAt: "2026-06-29T00:00:00.000Z",
        evidenceEventId: "event-selection-focus",
        evidenceSource: "policy_event",
        intentId: "intent-resident-relief",
        parameters: {
          reliefMultiplier: 1.3
        },
        priorityScore: 0.82,
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["resident-a"],
        tickIndex: 4
      }],
      residents: [{
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });
    const effect = output.statePatches.find((patch) => patch.objectTypeId === "town_policy_effect");

    assert.equal(effect?.objectId, "policy-effect:intent-resident-relief");
    assert.equal(effect?.state.actionTypeId, "town.policy.resident_relief");
    assert.equal(effect?.state.effectKind, "resident_relief");
    assert.equal(effect?.state.evidenceEventId, "event-selection-focus");
    assert.equal(effect?.state.evidenceSource, "policy_event");
    assert.equal(effect?.state.status, "active");
    assert.equal(effect?.state.remainingTicks, 1);
    assert.deepEqual(effect?.state.targetObjectIds, ["resident-a"]);
    assert.equal(effect?.derivedMetrics?.effectiveIntensity, 0.65);
    const activeEvent = output.events.find((event) => event.eventType === "town.policy.effect_active");
    assert.equal(activeEvent?.subjectObjectId, "policy-effect:intent-resident-relief");
    assert.equal(activeEvent?.payload?.evidenceEventId, "event-selection-focus");
    assert.equal(activeEvent?.payload?.remainingTicks, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.policy.effects.active")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.policy.effects.evidence_backed_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.policy.effects.evidence_coverage_state")?.dimensions?.state, "covered");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.state")?.dimensions?.state, "expiring");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.max_remaining_ticks")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.average_priority_score")?.metricValue, 0.82);
  });

  it("applies weaker resident relief when a household is targeted", () => {
    const output = buildTownResidentBehaviorTickOutput({
      elapsedTicks: 4,
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        actorType: "user",
        createdAt: "2026-06-28T00:00:00.000Z",
        intentId: "intent-household",
        parameters: {
          reliefMultiplier: 1.2
        },
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["household-a"],
        tickIndex: 4
      }],
      residents: [{
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });

    assert.equal(output.events[0]?.payload?.covered, true);
    assert.equal(output.statePatches[0]?.state.serviceNeed, 0.756);
    assert.equal(output.statePatches[0]?.state.stress, 0.643);
  });

  it("continues resident evolution from committed state when available", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          householdId: "household-a",
          identityReadiness: "linked",
          ontologyTypeId: "ontology:resident",
          serviceNeed: 0.712,
          stress: 0.583,
          traits: { tags: ["resident"] }
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        actorType: "user",
        createdAt: "2026-06-28T00:00:01.000Z",
        intentId: "intent-b",
        parameters: {},
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["resident-a"],
        tickIndex: 5
      }],
      residents: [{
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });

    assert.equal(output.statePatches[0]?.state.serviceNeed, 0.592);
    assert.equal(output.statePatches[0]?.state.stress, 0.416);
  });

  it("drifts residents and households from resource pressure context", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          health: 0.8,
          householdId: "household-a",
          mobility: 0.8,
          serviceNeed: 0.5,
          stress: 0.5,
          traits: {
            resourcePriority: "power"
          }
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.4,
          careNeed: 0.5,
          incomeStability: 0.7,
          residentIds: ["resident-a"],
          resourceNeed: 0.5,
          stress: 0.5
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [],
      resourcePressure: {
        power: 0.6,
        water: 0.2
      },
      residents: [{
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        traits: { tags: ["resident"] }
      }]
    });

    const resident = output.statePatches.find((patch) => patch.objectTypeId === "town_resident");
    const household = output.statePatches.find((patch) => patch.objectTypeId === "town_resident_household");

    assert.equal(resident?.state.health, 0.795);
    assert.equal(resident?.state.mobility, 0.794);
    assert.equal(resident?.state.serviceNeed, 0.514);
    assert.equal(resident?.state.stress, 0.51);
    assert.equal(household?.state.budgetPressure, 0.414);
    assert.equal(household?.state.incomeStability, 0.693);
    assert.equal(household?.state.resourceNeed, 0.53);
    assert.equal(household?.state.stress, 0.52);
  });

  it("evolves household and cohort state from committed resident state", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          householdId: "household-a",
          serviceNeed: 0.8,
          stress: 0.7
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.6,
          careNeed: 0.8,
          incomeStability: 0.5,
          name: "Household A",
          residentIds: ["resident-a"],
          resourceNeed: 0.75,
          stress: 0.7
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "cohort-a",
        objectTypeId: "town_resident_cohort",
        runId: "run-a",
        state: {
          health: 0.7,
          kind: "worker",
          mobility: 0.6,
          name: "Workers",
          serviceNeed: 0.8,
          size: 180,
          stress: 0.7
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 5,
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        actorType: "user",
        createdAt: "2026-06-28T00:00:01.000Z",
        intentId: "intent-c",
        parameters: {},
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["resident-a"],
        tickIndex: 5
      }],
      residents: [{
        cohortId: "cohort-a",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });

    const household = output.statePatches.find((patch) => patch.objectTypeId === "town_resident_household");
    const cohort = output.statePatches.find((patch) => patch.objectTypeId === "town_resident_cohort");

    assert.equal(household?.objectId, "household-a");
    assert.equal(household?.state.careNeed, 0.675);
    assert.equal(household?.state.stress, 0.526);
    assert.equal(cohort?.objectId, "cohort-a");
    assert.equal(cohort?.state.serviceNeed, 0.675);
    assert.equal(cohort?.state.stress, 0.526);
  });

  it("applies household income support to resident stress and household economy state", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          householdId: "household-a",
          serviceNeed: 0.8,
          stress: 0.7
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.8,
          careNeed: 0.8,
          incomeStability: 0.42,
          name: "Household A",
          residentIds: ["resident-a"],
          resourceNeed: 0.8,
          stress: 0.7
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 5,
      intents: [{
        actionTypeId: "town.policy.household_income_support",
        actorType: "user",
        createdAt: "2026-06-28T00:00:01.000Z",
        intentId: "intent-income",
        parameters: {
          supportMultiplier: 1.15
        },
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["household-a"],
        tickIndex: 5
      }],
      residents: [{
        cohortId: "cohort-a",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });

    const resident = output.statePatches.find((patch) => patch.objectTypeId === "town_resident");
    const household = output.statePatches.find((patch) => patch.objectTypeId === "town_resident_household");

    assert.equal(resident?.state.serviceNeed, 0.782);
    assert.equal(resident?.state.stress, 0.657);
    assert.equal(household?.state.budgetPressure, 0.753);
    assert.equal(household?.state.incomeStability, 0.456);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.affected_targets")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.improved_targets")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.runs_with_outcome")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.service_need_delta")?.metricValue, -0.018);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.state")?.dimensions?.state, "effective");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.stress_delta")?.metricValue, -0.043);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_effectiveness.worsened_targets")?.metricValue, 0);
  });

  it("replays active resident relief policy effects into later resident state", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          householdId: "household-a",
          serviceNeed: 0.84,
          stress: 0.76
        },
        tickIndex: 5,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {
          effectiveIntensity: 1,
          remainingTicks: 1
        },
        objectId: "policy-effect:resident-relief",
        objectTypeId: "town_policy_effect",
        runId: "run-a",
        state: {
          actionTypeId: "town.policy.resident_relief",
          actorType: "user",
          effectiveIntensity: 1,
          parameters: {
            reliefMultiplier: 1
          },
          remainingTicks: 1,
          status: "active",
          targetObjectIds: ["resident-a"]
        },
        tickIndex: 5,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 6,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });
    const resident = output.statePatches.find((patch) => patch.objectTypeId === "town_resident");

    assert.equal(resident?.state.serviceNeed, 0.712);
    assert.equal(resident?.state.stress, 0.583);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.policy_effects.resident_relief_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.policy_effects.state")?.dimensions?.state, "active");
  });

  it("replays active household income support policy effects into later household state", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          householdId: "household-a",
          serviceNeed: 0.8,
          stress: 0.7
        },
        tickIndex: 5,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.8,
          careNeed: 0.8,
          incomeStability: 0.42,
          name: "Household A",
          residentIds: ["resident-a"],
          resourceNeed: 0.8,
          stress: 0.7
        },
        tickIndex: 5,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {
          effectiveIntensity: 1.15,
          remainingTicks: 1
        },
        objectId: "policy-effect:household-income",
        objectTypeId: "town_policy_effect",
        runId: "run-a",
        state: {
          actionTypeId: "town.policy.household_income_support",
          actorType: "user",
          effectiveIntensity: 1.15,
          parameters: {
            supportMultiplier: 1.15
          },
          remainingTicks: 1,
          status: "active",
          targetObjectIds: ["household-a"]
        },
        tickIndex: 5,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 6,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });
    const resident = output.statePatches.find((patch) => patch.objectTypeId === "town_resident");
    const household = output.statePatches.find((patch) => patch.objectTypeId === "town_resident_household");

    assert.equal(resident?.state.serviceNeed, 0.782);
    assert.equal(resident?.state.stress, 0.657);
    assert.equal(household?.state.budgetPressure, 0.753);
    assert.equal(household?.state.incomeStability, 0.456);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.policy_effects.household_income_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.policy_effects.state")?.dimensions?.state, "active");
  });

  it("emits backend resident and household queue summary metrics", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          householdId: "household-a",
          serviceNeed: 0.86,
          stress: 0.82
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.92,
          careNeed: 0.8,
          incomeStability: 0.4,
          residentIds: ["resident-a"],
          resourceNeed: 0.82,
          stress: 0.8
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [],
      residents: [{
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident"
      }]
    });

    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_queue.state")?.dimensions?.state, "critical");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_queue.critical_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.care_queue.resident_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.household_pressure.state")?.dimensions?.state, "critical");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.household_pressure.critical_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.household_pressure.household_count")?.metricValue, 1);
  });

  it("emits backend resident dossier and ontology readiness metrics", () => {
    const output = buildTownResidentBehaviorTickOutput({
      elapsedTicks: 5,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        currentRegionId: "district-work",
        health: 0.9,
        homeRegionId: "district-home",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:worker",
        routinePhase: "work",
        serviceNeed: 0.2,
        stress: 0.2,
        traits: { behaviorSeed: 12, tags: ["worker"] },
        workRegionId: "district-work"
      }, {
        cohortId: "cohort-b",
        currentRegionId: "district-home",
        health: 0.9,
        homeRegionId: "district-home",
        householdId: "household-b",
        id: "resident-b",
        label: "Resident B",
        ontologyTypeId: "ontology:elder",
        serviceNeed: 0.2,
        stress: 0.2,
        traits: { behaviorSeed: 18, tags: ["elder"] }
      }]
    });

    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.dossier_queue.state")?.dimensions?.state, "clear");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.dossier_queue.quiet_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.state")?.dimensions?.state, "ready");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.district_linked_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.household_linked_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.trait_ready_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.ontology.unique_type_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.attention_state")?.dimensions?.state, "stable");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.linked_identity_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.partial_identity_count")?.metricValue, 0);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.state_view.watch_count")?.metricValue, 0);
  });

  it("emits a backend resident selection focus metric", () => {
    const output = buildTownResidentBehaviorTickOutput({
      elapsedTicks: 5,
      intents: [],
      residents: [{
        currentRegionId: "district-home",
        health: 0.88,
        homeRegionId: "district-home",
        householdId: "household-a",
        id: "resident-stable",
        label: "Stable Resident",
        ontologyTypeId: "ontology:worker",
        serviceNeed: 0.2,
        stress: 0.2,
        traits: { behaviorSeed: 12, tags: ["worker"] }
      }, {
        currentRegionId: "district-home",
        health: 0.5,
        homeRegionId: "district-home",
        householdId: "household-b",
        id: "resident-risk",
        identityReadiness: "partial",
        label: "Risk Resident",
        ontologyTypeId: "ontology:elder",
        serviceNeed: 0.78,
        stress: 0.82,
        traits: { behaviorSeed: 18, tags: ["elder"] },
        unreviewedIdentityRisk: 2
      }]
    });
    const focus = output.metrics.find((metric) => metric.metricKey === "town.resident.selection.focus");

    assert.equal(focus?.dimensions?.residentId, "resident-risk");
    assert.equal(focus?.dimensions?.residentLabel, "Risk Resident");
    assert.equal(focus?.dimensions?.reason, "identity_risk");
    assert.equal(focus?.dimensions?.manualActionId, "resident_dossier_review");
    assert.equal(focus?.dimensions?.attentionState, "risk");
    assert.ok((focus?.metricValue ?? 0) > 0.7);
    const event = output.events.find((candidate) => candidate.eventType === "town.resident.selection.focus");
    assert.equal(event?.subjectObjectId, "resident-risk");
    assert.equal(event?.payload?.manualActionId, "resident_dossier_review");
    assert.equal(event?.payload?.reason, "identity_risk");
    assert.equal(event?.payload?.severity, "risk");
  });

  it("emits backend resident identity continuity and lifecycle metrics", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-a",
          ontologyTypeId: "ontology:worker",
          routinePhase: "commute",
          serviceNeed: 0.2,
          stress: 0.2,
          traits: { behaviorSeed: 12, tags: ["worker"] },
          workRegionId: "district-work"
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "resident-exit",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          currentRegionId: "district-old",
          label: "Exited Resident"
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        currentRegionId: "district-work",
        health: 0.9,
        homeRegionId: "district-home",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:worker",
        routinePhase: "work",
        serviceNeed: 0.2,
        stress: 0.2,
        traits: { behaviorSeed: 12, tags: ["worker"] },
        workRegionId: "district-work"
      }, {
        cohortId: "cohort-b",
        currentRegionId: "district-home",
        health: 0.9,
        homeRegionId: "district-home",
        householdId: "household-b",
        id: "resident-enter",
        label: "Entered Resident",
        ontologyTypeId: "ontology:elder",
        serviceNeed: 0.2,
        stress: 0.2,
        traits: { behaviorSeed: 18, tags: ["elder"] }
      }]
    });

    const residentPatch = output.statePatches.find((patch) => patch.objectId === "resident-a" && patch.objectTypeId === "town_resident");

    assert.equal(residentPatch?.state.currentRegionId, "district-work");
    assert.equal(residentPatch?.state.routinePhase, "work");
    assert.equal(output.events.filter((event) => event.eventType === "town.resident.lifecycle").length, 4);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.identity_continuity.retained_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.identity_continuity.entered_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.identity_continuity.exited_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.identity_continuity.location_changed_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.identity_continuity.phase_changed_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.identity_continuity.state")?.dimensions?.state, "broken");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.event_count")?.metricValue, 4);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.moved_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.phase_changed_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.state")?.dimensions?.state, "risk");
  });

  it("moves routine workers home during night schedule", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          currentRegionId: "district-work",
          homeRegionId: "district-home",
          householdId: "household-a",
          ontologyTypeId: "ontology:worker",
          routinePhase: "work",
          serviceNeed: 0.2,
          stress: 0.2,
          traits: { behaviorSeed: 12, tags: ["worker"] },
          workRegionId: "district-work"
        },
        tickIndex: 19,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 20,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        currentRegionId: "district-work",
        health: 0.9,
        homeRegionId: "district-home",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:worker",
        routinePhase: "work",
        serviceNeed: 0.2,
        stress: 0.2,
        traits: { behaviorSeed: 12, tags: ["worker"] },
        workRegionId: "district-work"
      }]
    });
    const residentPatch = output.statePatches.find((patch) => patch.objectId === "resident-a" && patch.objectTypeId === "town_resident");

    assert.equal(residentPatch?.state.currentRegionId, "district-home");
    assert.equal(residentPatch?.state.routinePhase, "home");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.moved_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.phase_changed_count")?.metricValue, 1);
  });

  it("routes high service-need residents to the current clinic facility", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-care",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:elder",
          routinePhase: "home",
          serviceNeed: 0.86,
          stress: 0.82,
          traits: { behaviorSeed: 24, tags: ["elder"] }
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: { load: 0.4 },
        objectId: "town-clinic",
        objectTypeId: "town_facility",
        runId: "run-a",
        state: {
          kind: "clinic",
          load: 0.4,
          name: "Town Clinic"
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [],
      residents: [{
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.7,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-care",
        label: "Care Resident",
        ontologyTypeId: "ontology:elder",
        routinePhase: "home",
        serviceNeed: 0.86,
        stress: 0.82,
        traits: { behaviorSeed: 24, tags: ["elder"] }
      }]
    });
    const residentPatch = output.statePatches.find((patch) => patch.objectId === "resident-care" && patch.objectTypeId === "town_resident");

    assert.equal(residentPatch?.state.currentRegionId, "town-clinic");
    assert.equal(residentPatch?.state.routinePhase, "service");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.moved_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.lifecycle.phase_changed_count")?.metricValue, 1);
  });

  it("records service facility capacity and resident waiting outcomes", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-critical",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:patient",
          routinePhase: "home",
          serviceNeed: 0.92,
          stress: 0.88,
          traits: { behaviorSeed: 25, tags: ["patient"] }
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "resident-wait",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:elder",
          routinePhase: "home",
          serviceNeed: 0.84,
          stress: 0.82,
          traits: { behaviorSeed: 26, tags: ["elder"] }
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: { load: 0.2 },
        objectId: "town-clinic",
        objectTypeId: "town_facility",
        runId: "run-a",
        state: {
          kind: "clinic",
          load: 0.2,
          name: "Town Clinic",
          serviceCapacity: 1
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [],
      residents: [{
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.62,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-critical",
        label: "Critical Resident",
        ontologyTypeId: "ontology:patient",
        routinePhase: "home",
        serviceNeed: 0.92,
        stress: 0.88,
        traits: { behaviorSeed: 25, tags: ["patient"] }
      }, {
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.76,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-wait",
        label: "Waiting Resident",
        ontologyTypeId: "ontology:elder",
        routinePhase: "home",
        serviceNeed: 0.84,
        stress: 0.82,
        traits: { behaviorSeed: 26, tags: ["elder"] }
      }]
    });
    const criticalPatch = output.statePatches.find((patch) => patch.objectId === "resident-critical" && patch.objectTypeId === "town_resident");
    const waitingPatch = output.statePatches.find((patch) => patch.objectId === "resident-wait" && patch.objectTypeId === "town_resident");
    const clinicPatch = output.statePatches.find((patch) => patch.objectId === "town-clinic" && patch.objectTypeId === "town_facility");

    assert.equal(criticalPatch?.state.serviceOutcome, "served");
    assert.equal(criticalPatch?.state.serviceFacilityId, "town-clinic");
    assert.equal(waitingPatch?.state.serviceOutcome, "waiting");
    assert.equal(waitingPatch?.state.serviceWaitPressure, 1);
    assert.equal(clinicPatch?.state.serviceCapacity, 1);
    assert.equal(clinicPatch?.state.serviceDemandCount, 2);
    assert.equal(clinicPatch?.state.serviceServedCount, 1);
    assert.equal(clinicPatch?.state.serviceWaitingCount, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.demand_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.served_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.waiting_count")?.metricValue, 1);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.state")?.dimensions?.state, "queued");
    const serviceEvents = output.events.filter((event) => event.eventType === "town.resident.service_outcome");
    const waitingEvent = serviceEvents.find((event) => event.payload?.type === "waiting");

    assert.equal(serviceEvents.length, 2);
    assert.equal(waitingEvent?.subjectObjectId, "resident-wait");
    assert.equal(waitingEvent?.payload?.facilityId, "town-clinic");
    assert.equal(waitingEvent?.payload?.severity, "watch");
    assert.equal(waitingEvent?.payload?.waitPressure, 1);

    const recommendation = output.events.find((event) => event.payload?.title === "Expand service capacity");
    assert.equal(recommendation?.eventType, "town.policy.recommendation");
    assert.equal(recommendation?.subjectObjectId, "town-clinic");
    assert.equal(recommendation?.payload?.actionTypeId, "town.policy.adjust_services");
    assert.deepEqual(recommendation?.payload?.targetObjectIds, ["town-clinic"]);
    assert.deepEqual((recommendation?.payload?.parameters as Record<string, unknown>).facilityIds, ["town-clinic"]);
    assert.equal((recommendation?.payload?.parameters as Record<string, unknown>).serviceWaitingCount, 1);
  });

  it("applies service adjustment intents to clinic capacity before queueing residents", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-critical",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:patient",
          routinePhase: "home",
          serviceNeed: 0.92,
          stress: 0.88,
          traits: { behaviorSeed: 25, tags: ["patient"] }
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "resident-wait",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:elder",
          routinePhase: "home",
          serviceNeed: 0.84,
          stress: 0.82,
          traits: { behaviorSeed: 26, tags: ["elder"] }
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: { load: 0.2 },
        objectId: "town-clinic",
        objectTypeId: "town_facility",
        runId: "run-a",
        state: {
          kind: "clinic",
          load: 0.2,
          name: "Town Clinic",
          serviceCapacity: 1
        },
        tickIndex: 8,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 9,
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        actorType: "user",
        createdAt: "2026-06-28T00:00:00.000Z",
        intentId: "intent-service-capacity",
        parameters: {
          facilityIds: ["town-clinic"],
          outputMultiplier: 2
        },
        runId: "run-a",
        status: "accepted",
        targetObjectIds: ["town-clinic"],
        tickIndex: 9
      }],
      residents: [{
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.62,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-critical",
        label: "Critical Resident",
        ontologyTypeId: "ontology:patient",
        routinePhase: "home",
        serviceNeed: 0.92,
        stress: 0.88,
        traits: { behaviorSeed: 25, tags: ["patient"] }
      }, {
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.76,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-wait",
        label: "Waiting Resident",
        ontologyTypeId: "ontology:elder",
        routinePhase: "home",
        serviceNeed: 0.84,
        stress: 0.82,
        traits: { behaviorSeed: 26, tags: ["elder"] }
      }]
    });
    const clinicPatch = output.statePatches.find((patch) => patch.objectId === "town-clinic" && patch.objectTypeId === "town_facility");
    const residentPatches = output.statePatches.filter((patch) => patch.objectTypeId === "town_resident");

    assert.equal(clinicPatch?.state.serviceCapacity, 2);
    assert.equal(clinicPatch?.state.serviceDemandCount, 2);
    assert.equal(clinicPatch?.state.serviceServedCount, 2);
    assert.equal(clinicPatch?.state.serviceWaitingCount, 0);
    assert.deepEqual(residentPatches.map((patch) => patch.state.serviceOutcome), ["served", "served"]);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.evidence_event_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.evidence_state")?.dimensions?.state, "covered");
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.missing_evidence_count")?.metricValue, 0);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.served_count")?.metricValue, 2);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.waiting_count")?.metricValue, 0);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.state")?.dimensions?.state, "served");
    assert.equal(output.events.some((event) => event.payload?.title === "Expand service capacity"), false);
  });

  it("replays active service policy effects into clinic capacity on later ticks", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-critical",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:patient",
          routinePhase: "home",
          serviceNeed: 0.92,
          stress: 0.88,
          traits: { behaviorSeed: 25, tags: ["patient"] }
        },
        tickIndex: 9,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "resident-wait",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-care",
          currentRegionId: "district-home",
          homeRegionId: "district-home",
          householdId: "household-care",
          ontologyTypeId: "ontology:elder",
          routinePhase: "home",
          serviceNeed: 0.84,
          stress: 0.82,
          traits: { behaviorSeed: 26, tags: ["elder"] }
        },
        tickIndex: 9,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: { load: 0.2 },
        objectId: "town-clinic",
        objectTypeId: "town_facility",
        runId: "run-a",
        state: {
          kind: "clinic",
          load: 0.2,
          name: "Town Clinic",
          serviceCapacity: 1
        },
        tickIndex: 9,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {
          effectiveIntensity: 1,
          remainingTicks: 2
        },
        objectId: "policy-effect:clinic-service",
        objectTypeId: "town_policy_effect",
        runId: "run-a",
        state: {
          actionTypeId: "town.policy.adjust_services",
          actorType: "user",
          effectiveIntensity: 1,
          parameters: {
            facilityIds: ["town-clinic"],
            outputMultiplier: 2
          },
          remainingTicks: 2,
          status: "active",
          targetObjectIds: ["town-clinic"]
        },
        tickIndex: 9,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 10,
      intents: [],
      residents: [{
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.62,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-critical",
        label: "Critical Resident",
        ontologyTypeId: "ontology:patient",
        routinePhase: "home",
        serviceNeed: 0.92,
        stress: 0.88,
        traits: { behaviorSeed: 25, tags: ["patient"] }
      }, {
        cohortId: "cohort-care",
        currentRegionId: "district-home",
        health: 0.76,
        homeRegionId: "district-home",
        householdId: "household-care",
        id: "resident-wait",
        label: "Waiting Resident",
        ontologyTypeId: "ontology:elder",
        routinePhase: "home",
        serviceNeed: 0.84,
        stress: 0.82,
        traits: { behaviorSeed: 26, tags: ["elder"] }
      }]
    });
    const clinicPatch = output.statePatches.find((patch) => patch.objectId === "town-clinic" && patch.objectTypeId === "town_facility");

    assert.equal(clinicPatch?.state.serviceCapacity, 2);
    assert.equal(clinicPatch?.state.serviceServedCount, 2);
    assert.equal(clinicPatch?.state.serviceWaitingCount, 0);
    assert.equal(output.metrics.find((metric) => metric.metricKey === "town.resident.service_outcome.state")?.dimensions?.state, "served");
  });

  it("recommends household income support when household economy remains pressured", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          householdId: "household-a",
          serviceNeed: 0.62,
          stress: 0.62
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.82,
          careNeed: 0.62,
          incomeStability: 0.46,
          name: "Household A",
          residentIds: ["resident-a"],
          resourceNeed: 0.64,
          stress: 0.62
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 5,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.84,
        stress: 0.76,
        traits: { tags: ["resident"] }
      }]
    });
    const recommendation = output.events.find((event) => event.payload?.actionTypeId === "town.policy.household_income_support");

    assert.equal(recommendation?.payload?.actionTypeId, "town.policy.household_income_support");
    assert.equal(typeof recommendation?.payload?.priorityScore, "number");
    assert.deepEqual(recommendation?.payload?.targetObjectIds, ["household-a"]);
    assert.equal((recommendation?.payload?.parameters as Record<string, unknown>).supportMultiplier, 1.255);
  });

  it("recommends resident relief when resident pressure remains uncovered", () => {
    const output = buildTownResidentBehaviorTickOutput({
      currentState: [{
        derivedMetrics: {},
        objectId: "resident-a",
        objectTypeId: "town_resident",
        runId: "run-a",
        state: {
          cohortId: "cohort-a",
          currentRegionId: "district-care",
          health: 0.66,
          homeRegionId: "district-home",
          householdId: "household-a",
          mobility: 0.58,
          serviceNeed: 0.86,
          stress: 0.82,
          workRegionId: "district-work"
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "household-a",
        objectTypeId: "town_resident_household",
        runId: "run-a",
        state: {
          budgetPressure: 0.58,
          careNeed: 0.76,
          incomeStability: 0.5,
          name: "Household A",
          residentIds: ["resident-a"],
          resourceNeed: 0.72,
          stress: 0.74
        },
        tickIndex: 4,
        updatedAt: "2026-06-28T00:00:00.000Z"
      }],
      elapsedTicks: 5,
      intents: [],
      residents: [{
        cohortId: "cohort-a",
        currentRegionId: "district-care",
        health: 0.66,
        homeRegionId: "district-home",
        householdId: "household-a",
        id: "resident-a",
        label: "Resident A",
        mobility: 0.58,
        ontologyTypeId: "ontology:resident",
        serviceNeed: 0.86,
        stress: 0.82,
        traits: { tags: ["resident"] },
        workRegionId: "district-work"
      }]
    });
    const recommendation = output.events.find((event) => event.payload?.actionTypeId === "town.policy.resident_relief");

    assert.equal(recommendation?.eventType, "town.policy.recommendation");
    assert.equal(typeof recommendation?.payload?.priorityScore, "number");
    assert.equal(recommendation?.subjectObjectId, "resident-a");
    assert.deepEqual(recommendation?.payload?.targetObjectIds, ["resident-a", "household-a", "cohort-a", "district-care", "district-home", "district-work"]);
    assert.deepEqual((recommendation?.payload?.parameters as Record<string, unknown>).residentIds, ["resident-a"]);
    assert.equal((recommendation?.payload?.parameters as Record<string, unknown>).reliefMultiplier, 1.387);
  });

  it("reads resident behavior run parameters defensively", () => {
    const parameters = createTownResidentBehaviorRunParameters([{
      id: "resident-a",
      label: "Resident A"
    }]);

    assert.equal(parameters.townResidentBehaviorVersion, 1);
    assert.deepEqual(townResidentBehaviorResidentsFromParameters(parameters).map((resident) => resident.id), ["resident-a"]);
    assert.deepEqual(townResidentBehaviorResidentsFromParameters({ townResidentBehavior: { residents: [{}] } }), []);
  });
});
