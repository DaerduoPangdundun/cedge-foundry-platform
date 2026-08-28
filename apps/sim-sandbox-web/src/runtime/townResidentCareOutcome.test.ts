import { describe, expect, it } from "vitest";

import { summarizeTownResidentCareOutcome, townResidentCareOutcomeSignal } from "./townResidentCareOutcome";

describe("summarizeTownResidentCareOutcome", () => {
  it("summarizes improvements for targeted resident traces", () => {
    const summary = summarizeTownResidentCareOutcome({
      targetObjectIds: ["resident-a", "resident-b", "cohort-a"],
      residentImpactTraces: [{
        id: "resident-a",
        kind: "elder",
        name: "Resident A",
        routinePhase: "service",
        serviceNeedDelta: -0.08,
        stressDelta: -0.11
      }, {
        id: "resident-c",
        kind: "worker",
        name: "Resident C",
        routinePhase: "work",
        serviceNeedDelta: -0.2,
        stressDelta: -0.2
      }]
    });

    expect(summary).toEqual({
      affectedTargets: 1,
      improvedTargets: 1,
      serviceNeedDelta: -0.08,
      stressDelta: -0.11,
      targetCount: 3,
      tone: "good",
      worsenedTargets: 0
    });
    expect(townResidentCareOutcomeSignal({
      targetObjectIds: ["resident-a"],
      residentImpactTraces: [{
        id: "resident-a",
        kind: "elder",
        name: "Resident A",
        routinePhase: "service",
        serviceNeedDelta: -0.08,
        stressDelta: -0.11
      }]
    })).toEqual({
      label: "Care outcome",
      tone: "good",
      value: "1/1 improved targets / stress -0.11 / need -0.08"
    });
  });

  it("stays silent when no targeted resident has a trace", () => {
    expect(summarizeTownResidentCareOutcome({
      targetObjectIds: ["resident-a"],
      residentImpactTraces: [{
        id: "resident-b",
        kind: "worker",
        name: "Resident B",
        routinePhase: "work",
        serviceNeedDelta: -0.1,
        stressDelta: -0.1
      }]
    })).toBeUndefined();
  });
});
