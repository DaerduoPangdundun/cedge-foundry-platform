import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeSimulationScenarioSet, simulationScenarioSetDigest } from "./simulation_scenario_set.js";

describe("Simulation ScenarioSet contract", () => {
  it("normalizes ordering and produces a stable immutable digest", () => {
    const left = fixture();
    const right = fixture();
    right.subjects.reverse();
    right.objectiveIds.reverse();
    right.subjects.find((subject: any) => subject.subjectId === "call-b")!.attributes = { z: 2, a: 1 };
    left.subjects.find((subject: any) => subject.subjectId === "call-b")!.attributes = { a: 1, z: 2 };

    const normalized = normalizeSimulationScenarioSet(left);
    assert.deepEqual(normalized.subjects.map((subject) => subject.subjectId), ["call-a", "call-b"]);
    assert.equal(simulationScenarioSetDigest(left), simulationScenarioSetDigest(right));
  });

  it("fails closed on unknown relationship subjects", () => {
    const value = fixture();
    value.relationships[0]!.toSubjectId = "missing";
    assert.throws(() => normalizeSimulationScenarioSet(value), /unknown toSubjectId missing/);
  });

  it("fails closed when external writes are requested", () => {
    const value = fixture();
    value.governance.externalWrites = true;
    assert.throws(() => normalizeSimulationScenarioSet(value), /externalWrites must be false/);
  });

  it("rejects perturbations that escape the frozen horizon", () => {
    const value = fixture();
    value.perturbations[0]!.startsAtMinute = 350;
    assert.throws(() => normalizeSimulationScenarioSet(value), /extends beyond the scenario horizon/);
  });
});

function fixture(): any {
  return {
    schemaVersion: "platform.simulation-scenario-set/v1",
    scenarioSetId: "scenario-set-one",
    projectId: "project-one",
    profileId: "maritime.port_call_resilience/v1",
    frozenAt: "2026-07-23T00:00:00.000Z",
    horizonMinutes: 360,
    subjects: [
      { subjectId: "call-b", objectTypeId: "PortCall", objectVersion: "v2", attributes: { a: 1, z: 2 } },
      { subjectId: "call-a", objectTypeId: "PortCall", objectVersion: "v1", attributes: { plannedArrivalMinute: 20 } }
    ],
    relationships: [
      { relationshipId: "depends", relationshipTypeId: "queue_precedes", fromSubjectId: "call-a", toSubjectId: "call-b" }
    ],
    resources: [
      { resourceId: "berth-one", resourceKind: "berth", capacity: 1, attributes: {} }
    ],
    perturbations: [
      { perturbationId: "outage", kind: "resource_capacity_loss", startsAtMinute: 30, durationMinutes: 60, affectedSubjectIds: [], affectedResourceIds: ["berth-one"], parameters: {} }
    ],
    objectiveIds: ["recovery_time_minutes", "expected_wait_minutes"],
    governance: {
      mode: "shadow",
      externalWrites: false,
      snapshotDigest: `sha256:${"a".repeat(64)}`,
      deterministicSeed: "seed-one"
    }
  };
}
