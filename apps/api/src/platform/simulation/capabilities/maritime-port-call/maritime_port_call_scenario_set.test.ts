import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { solveMaritimePortCallScenarioSet } from "./maritime_port_call_scenario_set.js";

describe("maritime multi-PortCall ScenarioSet", () => {
  it("projects berth capacity loss across multiple PortCalls", () => {
    const result = solveMaritimePortCallScenarioSet(fixture());
    assert.equal(result.subjectCount, 4);
    assert.equal(result.berthCount, 2);
    assert.equal(result.disruptionCount, 1);
    assert.equal(result.metrics.affectedPortCalls, 3);
    assert.equal(result.metrics.maximumWaitMinutes, 100);
    assert.equal(result.metrics.recoveryTimeMinutes, 90);
    assert.equal(result.metrics.planStabilityScore, 0.25);
    assert.equal(result.truthBoundary.disruption, "scenario_assumption");
    assert.match(result.scenarioSetDigest, /^sha256:[a-f0-9]{64}$/);
    assert.deepEqual(result.queue.nodes.map((node) => [node.nodeId, node.actualStartMinute]), [
      ["call-d", 10],
      ["call-a", 100],
      ["call-b", 140],
      ["call-c", 170]
    ]);
  });

  it("is reproducible for the same frozen ScenarioSet", () => {
    const first = solveMaritimePortCallScenarioSet(fixture());
    const second = solveMaritimePortCallScenarioSet(fixture());
    assert.deepEqual(first, second);
  });

  it("fails closed without a declared berth capacity disruption", () => {
    const input = fixture();
    input.perturbations = [];
    assert.throws(() => solveMaritimePortCallScenarioSet(input), /requires a resource_capacity_loss perturbation/);
  });
});

function fixture(): any {
  return {
    schemaVersion: "platform.simulation-scenario-set/v1",
    scenarioSetId: "sg-berth-loss-one",
    projectId: "project-singapore-maritime-operations-english-86949451",
    profileId: "maritime.port_call_resilience/v1",
    frozenAt: "2026-07-23T00:00:00.000Z",
    horizonMinutes: 360,
    subjects: [
      subject("call-a", "berth-a", 0, 40),
      subject("call-b", "berth-a", 45, 30),
      subject("call-c", "berth-a", 80, 25),
      subject("call-d", "berth-b", 10, 30)
    ],
    relationships: [
      relation("queue-a-b", "call-a", "call-b"),
      relation("queue-b-c", "call-b", "call-c")
    ],
    resources: [
      { resourceId: "berth-a", resourceKind: "berth", capacity: 1, attributes: { dataClass: "scenario_assumption" } },
      { resourceId: "berth-b", resourceKind: "berth", capacity: 1, attributes: { dataClass: "scenario_assumption" } }
    ],
    perturbations: [{
      perturbationId: "berth-a-outage",
      kind: "resource_capacity_loss",
      startsAtMinute: 30,
      durationMinutes: 70,
      affectedSubjectIds: [],
      affectedResourceIds: ["berth-a"],
      parameters: { dataClass: "scenario_assumption", capacityLoss: 1 }
    }],
    objectiveIds: ["expected_wait_minutes", "p90_wait_minutes", "plan_stability", "recovery_time_minutes"],
    governance: {
      mode: "shadow",
      externalWrites: false,
      snapshotDigest: `sha256:${"b".repeat(64)}`,
      deterministicSeed: "sg-berth-loss-seed-v1"
    }
  };
}

function subject(subjectId: string, berthId: string, plannedArrivalMinute: number, serviceDurationMinutes: number) {
  return {
    subjectId,
    objectTypeId: "PortCall",
    objectVersion: `version:${subjectId}`,
    attributes: { berthId, plannedArrivalMinute, serviceDurationMinutes, priority: 0 }
  };
}

function relation(relationshipId: string, fromSubjectId: string, toSubjectId: string) {
  return { relationshipId, relationshipTypeId: "queue_precedes", fromSubjectId, toSubjectId };
}
