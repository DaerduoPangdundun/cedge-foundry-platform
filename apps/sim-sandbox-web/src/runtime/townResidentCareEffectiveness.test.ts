import { describe, expect, it } from "vitest";

import { summarizeTownResidentCareEffectiveness, townResidentCareEffectivenessSignal } from "./townResidentCareEffectiveness";
import type { TownBranchHistoryEntry, TownResidentImpactTrace } from "./townSimulationTypes";

describe("summarizeTownResidentCareEffectiveness", () => {
  it("aggregates targeted care outcomes across history", () => {
    const summary = summarizeTownResidentCareEffectiveness([
      historyEntry("run-2", 6, trace("resident-2", -0.04, -0.05), ["resident-2"]),
      historyEntry("run-1", 5, trace("resident-1", -0.1, -0.2), ["resident-1", "cohort-1"])
    ]);

    expect(summary).toEqual({
      affectedTargets: 2,
      improvedTargets: 2,
      label: "2/2 care targets improved",
      runsWithOutcome: 2,
      serviceNeedDelta: -0.25,
      state: "effective",
      stressDelta: -0.14,
      worsenedTargets: 0
    });
    expect(townResidentCareEffectivenessSignal(summary)).toEqual({
      label: "Care effectiveness",
      tone: "good",
      value: "effective:2/2 targets / stress -0.14 / need -0.25"
    });
  });

  it("warns when targeted residents worsen", () => {
    const summary = summarizeTownResidentCareEffectiveness([
      historyEntry("run-1", 5, trace("resident-1", 0.08, -0.01), ["resident-1"])
    ]);

    expect(summary.state).toBe("worsening");
    expect(summary.worsenedTargets).toBe(1);
    expect(townResidentCareEffectivenessSignal(summary)).toMatchObject({
      label: "Care effectiveness",
      tone: "warn"
    });
  });

  it("uses backend care effectiveness summary when present", () => {
    const summary = summarizeTownResidentCareEffectiveness([
      historyEntry("run-1", 5, trace("resident-1", 0.08, 0.01), ["resident-1"])
    ], {
      affectedTargets: 2,
      improvedTargets: 2,
      runsWithOutcome: 1,
      serviceNeedDelta: -0.18,
      state: "effective",
      stressDelta: -0.12,
      worsenedTargets: 0
    });

    expect(summary).toEqual({
      affectedTargets: 2,
      improvedTargets: 2,
      label: "2/2 care targets improved",
      runsWithOutcome: 1,
      serviceNeedDelta: -0.18,
      state: "effective",
      stressDelta: -0.12,
      worsenedTargets: 0
    });
  });

  it("stays empty when no targeted care outcome exists", () => {
    const summary = summarizeTownResidentCareEffectiveness([
      historyEntry("run-1", 5, trace("resident-1", -0.1, -0.1), ["resident-2"])
    ]);

    expect(summary).toMatchObject({
      label: "No care outcomes",
      state: "empty"
    });
    expect(townResidentCareEffectivenessSignal(summary)).toEqual({
      label: "Care effectiveness",
      tone: "neutral",
      value: "empty:0 outcomes"
    });
  });
});

function historyEntry(
  id: string,
  tickTo: number,
  residentImpactTrace: TownResidentImpactTrace,
  targetObjectIds: readonly string[]
): TownBranchHistoryEntry {
  return {
    actionTitle: id,
    id,
    residentImpactTraces: [residentImpactTrace],
    resourceDelta: 0,
    stressDelta: residentImpactTrace.stressDelta,
    strainedDistrictDelta: 0,
    targetObjectIds,
    tickFrom: tickTo - 1,
    tickTo,
    verdict: residentImpactTrace.stressDelta <= 0 ? "improved" : "mixed"
  };
}

function trace(id: string, stressDelta: number, serviceNeedDelta: number): TownResidentImpactTrace {
  return {
    id,
    kind: "worker",
    name: id,
    routinePhase: "work",
    serviceNeedDelta,
    stressDelta
  };
}
