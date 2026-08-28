import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { solveMaritimePortCallDecision } from "./maritime_port_call_solver.js";
import { maritimePortCallScenarioFixture } from "./maritime_port_call_test_support.js";

describe("maritime port call Pareto solver", () => {
  it("dynamically evaluates four governed candidates and produces a non-dominated frontier", () => {
    const first = solveMaritimePortCallDecision(maritimePortCallScenarioFixture());
    const repeated = solveMaritimePortCallDecision(maritimePortCallScenarioFixture());

    assert.deepEqual(first, repeated);
    assert.deepEqual(first.map((option) => option.optionId), ["A", "B", "C", "D"]);
    assert.ok(first.filter((option) => option.feasible).length >= 3);
    assert.ok(first.filter((option) => option.pareto).length >= 3);
    assert.ok(first.every((option) => option.metrics.predictedWaitMinutes > 0));
    assert.ok(first.every((option) => option.metrics.predictedWaitMinutesP90 >= option.metrics.predictedWaitMinutes));
  });

  it("fails hard constraints with structured reasons and evidence", () => {
    const scenario = maritimePortCallScenarioFixture({
      governance: {
        ...maritimePortCallScenarioFixture().governance,
        licensedUseAllowed: false
      }
    });
    const options = solveMaritimePortCallDecision(scenario);

    assert.ok(options.every((option) => !option.feasible));
    assert.ok(options.every((option) => option.infeasibleReasons.some((reason) => (
      reason.code === "licensed_use_not_allowed"
      && reason.constraintKind === "governance"
      && reason.evidenceRefs.length > 0
    ))));
    assert.equal(options.some((option) => option.pareto), false);
  });

  it("keeps official observed context auditable but outside scenario-assumption solver semantics", () => {
    const baseline = maritimePortCallScenarioFixture();
    const withObservedContext = maritimePortCallScenarioFixture({
      observedContext: [{
        bindingId: "nea-sentosa-wind-speed",
        dataClass: "observed_context",
        purpose: "observed_context",
        interpretation: "Ambient station observation only.",
        objectTypeId: "WeatherObservation",
        objectId: "weather:sentosa:wind",
        displayName: "Sentosa",
        observedAt: "2026-07-21T08:49:00+08:00",
        referenceAt: "2026-07-21T23:59:00+08:00",
        ageMinutes: 910,
        freshness: "stale",
        maxAgeMinutes: 30,
        properties: { windSpeedKnots: 0.6 },
        sourceRecordDigest: `sha256:${"a".repeat(64)}`,
        sourceRecordUpdatedAt: "2026-07-22T17:10:51.837Z",
        query: { filters: { areaName: "Sentosa" }, timestampProperty: "validFrom" }
      }],
      governance: {
        ...baseline.governance,
        observationEvidenceDigest: `sha256:${"b".repeat(64)}`
      }
    });

    assert.deepEqual(
      solveMaritimePortCallDecision(withObservedContext),
      solveMaritimePortCallDecision(baseline)
    );
  });
});
