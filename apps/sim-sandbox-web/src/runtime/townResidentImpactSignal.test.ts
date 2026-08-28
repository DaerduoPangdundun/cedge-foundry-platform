import { describe, expect, it } from "vitest";

import { townResidentImpactSignal } from "./townResidentImpactSignal";

describe("townResidentImpactSignal", () => {
  it("summarizes improved resident impact as a decision signal", () => {
    expect(townResidentImpactSignal({
      residentImpactTraces: [{
        id: "resident-1",
        kind: "elder",
        name: "Utility edge residents #1",
        ontologyTypeId: "ontology:elder",
        routinePhase: "service",
        serviceNeedDelta: -0.2,
        stressDelta: -0.18
      }],
      residentServiceNeedDelta: -0.2,
      residentStressDelta: -0.18,
      strainedResidentDelta: -1
    })).toEqual({
      label: "Resident impact",
      tone: "good",
      value: "improved:1 resident / stress -0.18 / need -0.2 / watch -1"
    });
  });

  it("marks worsening resident impact as warn", () => {
    expect(townResidentImpactSignal({
      residentServiceNeedDelta: 0.1,
      residentStressDelta: 0.08,
      strainedResidentDelta: 1
    })).toEqual({
      label: "Resident impact",
      tone: "warn",
      value: "worse:aggregate / stress +0.08 / need +0.1 / watch +1"
    });
  });

  it("prefers backend resident care effectiveness when present", () => {
    expect(townResidentImpactSignal({
      residentCareEffectiveness: {
        affectedTargets: 3,
        improvedTargets: 2,
        runsWithOutcome: 1,
        serviceNeedDelta: -0.31,
        state: "mixed",
        stressDelta: -0.27,
        worsenedTargets: 0
      },
      residentImpactTraces: [{
        id: "resident-local",
        kind: "worker",
        name: "Local diff",
        routinePhase: "work",
        serviceNeedDelta: 0.1,
        stressDelta: 0.08
      }],
      residentServiceNeedDelta: 0.1,
      residentStressDelta: 0.08,
      strainedResidentDelta: 1
    })).toEqual({
      label: "Resident impact",
      tone: "good",
      value: "mixed:3 care targets / stress -0.27 / need -0.31 / improved 2/3"
    });
  });

  it("stays absent for empty backend resident care effectiveness", () => {
    expect(townResidentImpactSignal({
      residentCareEffectiveness: {
        affectedTargets: 0,
        improvedTargets: 0,
        runsWithOutcome: 0,
        serviceNeedDelta: 0,
        state: "empty",
        stressDelta: 0,
        worsenedTargets: 0
      }
    })).toBeUndefined();
  });

  it("stays absent when no resident impact evidence exists", () => {
    expect(townResidentImpactSignal({})).toBeUndefined();
  });
});
