import { describe, expect, it } from "vitest";

import { nextTownDecisionTraceCompletionFocus, nextTownDecisionTraceCoverageFocus, nextTownDecisionTraceMaintenanceCoverageFocus, summarizeTownDecisionTraceCompletionActionResult, summarizeTownDecisionTraceCompletionBatchActionResult, summarizeTownDecisionTraceCompletionBatchPlan, summarizeTownDecisionTraceCompletionPreview, summarizeTownDecisionTraceCoverage, summarizeTownDecisionTraceMaintenanceCoverage, summarizeTownDecisionTraceSignals, townDecisionTraceCompletionPlan } from "./townDecisionTraceSummary";
import type { TownBranchHistoryEntry, TownDecisionSignal } from "./townSimulationTypes";

describe("summarizeTownDecisionTraceSignals", () => {
  it("marks an empty trace", () => {
    expect(summarizeTownDecisionTraceSignals([])).toEqual({
      detail: "No decision signals are attached to this run path.",
      label: "Trace empty",
      missingLabels: ["Roadmap", "Run outcome", "Scheduler", "Trace quality"],
      presentLabels: [],
      tone: "empty"
    });
  });

  it("marks a partial trace when core signal dimensions are missing", () => {
    expect(summarizeTownDecisionTraceSignals([
      { label: "Score", tone: "good", value: "84 / 72" },
      { label: "Scheduler", tone: "good", value: "execute:autopilot:Surge services" }
    ])).toEqual({
      detail: "2 signals present; missing Roadmap, Run outcome, Trace quality.",
      label: "Trace partial",
      missingLabels: ["Roadmap", "Run outcome", "Trace quality"],
      presentLabels: ["Score", "Scheduler"],
      tone: "watch"
    });
  });

  it("marks a trace as explained when core dimensions are covered", () => {
    expect(summarizeTownDecisionTraceSignals([
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Scheduler", tone: "good", value: "execute:autopilot:Surge services" },
      { label: "Trace quality", tone: "good", value: "plan-backed" },
      { label: "Scheduler", tone: "good", value: "duplicate ignored" }
    ])).toEqual({
      detail: "4 signals present with roadmap, outcome, scheduler, and trace quality covered.",
      label: "Trace explained",
      missingLabels: [],
      presentLabels: ["Roadmap", "Run outcome", "Scheduler", "Trace quality"],
      tone: "ready"
    });
  });

  it("summarizes trace coverage across run history", () => {
    expect(summarizeTownDecisionTraceCoverage([])).toEqual({
      detail: "No executed runs are available for trace coverage.",
      emptyRuns: 0,
      explainedRuns: 0,
      label: "Trace coverage empty",
      partialRuns: 0,
      tone: "empty",
      totalRuns: 0
    });

    expect(summarizeTownDecisionTraceCoverage([
      historyEntry("explained", explainedSignals()),
      historyEntry("partial", [{ label: "Scheduler", tone: "good", value: "execute" }]),
      historyEntry("empty")
    ])).toEqual({
      detail: "1 explained / 1 partial / 1 empty across 3 runs.",
      emptyRuns: 1,
      explainedRuns: 1,
      label: "Trace coverage mixed",
      partialRuns: 1,
      tone: "watch",
      totalRuns: 3
    });

    expect(summarizeTownDecisionTraceCoverage([
      historyEntry("a", explainedSignals()),
      historyEntry("b", explainedSignals())
    ])).toEqual({
      detail: "2 explained / 0 partial / 0 empty across 2 runs.",
      emptyRuns: 0,
      explainedRuns: 2,
      label: "Trace coverage explained",
      partialRuns: 0,
      tone: "ready",
      totalRuns: 2
    });
  });

  it("selects the next trace coverage focus", () => {
    expect(nextTownDecisionTraceCoverageFocus([
      historyEntry("explained-new", explainedSignals(), 8),
      historyEntry("empty-new", undefined, 7),
      historyEntry("partial-old", [{ label: "Scheduler", tone: "good", value: "execute" }], 6),
      historyEntry("partial-new", [{ label: "Roadmap", tone: "good", value: "3 done" }], 9)
    ])).toEqual({
      actionDetail: "Add missing trace signals: Run outcome, Scheduler, Trace quality.",
      actionLabel: "Complete trace signals",
      detail: "1 signal present; missing Run outcome, Scheduler, Trace quality.",
      historyId: "partial-new",
      label: "Trace partial",
      missingLabels: ["Run outcome", "Scheduler", "Trace quality"],
      tone: "watch"
    });

    expect(nextTownDecisionTraceCoverageFocus([
      historyEntry("explained", explainedSignals(), 8),
      historyEntry("empty", undefined, 7)
    ])).toEqual({
      actionDetail: "Attach roadmap, outcome, scheduler, and trace quality signals to this run.",
      actionLabel: "Attach trace signals",
      detail: "No decision signals are attached to this run path.",
      historyId: "empty",
      label: "Trace empty",
      missingLabels: ["Roadmap", "Run outcome", "Scheduler", "Trace quality"],
      tone: "empty"
    });

    expect(nextTownDecisionTraceCoverageFocus([
      historyEntry("explained", explainedSignals(), 8)
    ])).toBeUndefined();
  });

  it("builds completion steps for missing trace dimensions", () => {
    const partial = summarizeTownDecisionTraceSignals([
      { label: "Scheduler", tone: "good", value: "execute" }
    ]);
    expect(townDecisionTraceCompletionPlan(partial)).toEqual([
      {
        detail: "Attach the run roadmap stage summary for this branch.",
        label: "Add Roadmap",
        signalLabel: "Roadmap",
        source: "roadmap"
      },
      {
        detail: "Attach the run outcome phase that justified the next step.",
        label: "Add Run outcome",
        signalLabel: "Run outcome",
        source: "run_outcome"
      },
      {
        detail: "Attach the trace quality signal for command provenance coverage.",
        label: "Add Trace quality",
        signalLabel: "Trace quality",
        source: "trace_quality"
      }
    ]);

    expect(townDecisionTraceCompletionPlan(summarizeTownDecisionTraceSignals(explainedSignals()))).toEqual([]);
    expect(townDecisionTraceCompletionPlan(summarizeTownDecisionTraceSignals(explainedSignals()), {
      includeMaintenance: true
    })).toEqual([{
      detail: "Attach the maintenance controller state that was active for this run.",
      label: "Add Maintenance",
      signalLabel: "Maintenance",
      source: "maintenance"
    }]);
    expect(townDecisionTraceCompletionPlan(summarizeTownDecisionTraceSignals(explainedSignals()), {
      includeResidentImpact: true
    })).toEqual([
      {
        detail: "Attach the resident impact signal that explains who changed in this run.",
        label: "Add Resident impact",
        signalLabel: "Resident impact",
        source: "resident_impact"
      },
      {
        detail: "Attach the care outcome signal that explains whether targeted residents improved.",
        label: "Add Care outcome",
        signalLabel: "Care outcome",
        source: "resident_impact"
      }
    ]);
  });

  it("previews whether missing trace signals can be derived from available context", () => {
    const steps = townDecisionTraceCompletionPlan(summarizeTownDecisionTraceSignals([
      { label: "Scheduler", tone: "good", value: "execute" }
    ]));

    expect(summarizeTownDecisionTraceCompletionPreview(steps, [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Trace quality", tone: "good", value: "plan-backed" }
    ])).toMatchObject({
      detail: "3 / 3 missing trace signals can be derived from the current context.",
      label: "Trace completion ready",
      tone: "ready"
    });

    expect(summarizeTownDecisionTraceCompletionPreview(steps, [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" }
    ])).toMatchObject({
      detail: "1 / 3 trace signals can be derived; still missing Run outcome, Trace quality.",
      label: "Trace completion partial",
      tone: "watch"
    });

    expect(summarizeTownDecisionTraceCompletionPreview(steps, [])).toMatchObject({
      detail: "0 / 3 trace signals can be derived from the current context.",
      label: "Trace completion blocked",
      tone: "empty"
    });
  });

  it("summarizes applied trace completion results", () => {
    const steps = townDecisionTraceCompletionPlan(summarizeTownDecisionTraceSignals([
      { label: "Scheduler", tone: "good", value: "execute" }
    ]));

    expect(summarizeTownDecisionTraceCompletionActionResult(summarizeTownDecisionTraceCompletionPreview(steps, [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Trace quality", tone: "good", value: "plan-backed" }
    ]))).toEqual({
      completedLabels: ["Roadmap", "Run outcome", "Trace quality"],
      detail: "Applied Roadmap, Run outcome, Trace quality and closed this trace gap.",
      label: "Trace completion applied",
      remainingLabels: [],
      tone: "ready"
    });

    expect(summarizeTownDecisionTraceCompletionActionResult(summarizeTownDecisionTraceCompletionPreview(steps, [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" }
    ]))).toMatchObject({
      detail: "Applied Roadmap; still missing Run outcome, Trace quality.",
      label: "Trace completion applied partly",
      remainingLabels: ["Run outcome", "Trace quality"],
      tone: "watch"
    });

    expect(summarizeTownDecisionTraceCompletionActionResult(summarizeTownDecisionTraceCompletionPreview(steps, []))).toEqual({
      completedLabels: [],
      detail: "No derived trace signals were available to apply.",
      label: "Trace completion unchanged",
      remainingLabels: ["Roadmap", "Run outcome", "Trace quality"],
      tone: "empty"
    });
  });

  it("plans batch completion across open trace runs", () => {
    const partialPlan = summarizeTownDecisionTraceCompletionBatchPlan([
      historyEntry("done", explainedSignals(), 3),
      historyEntry("partial", [{ label: "Scheduler", tone: "good", value: "execute" }], 2),
      historyEntry("empty", undefined, 1)
    ], [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Trace quality", tone: "good", value: "plan-backed" }
    ]);
    expect(partialPlan).toEqual({
      blockedRuns: 1,
      completableHistoryIds: ["partial"],
      completableSignalLabels: ["Roadmap", "Run outcome", "Trace quality"],
      completableRuns: 1,
      detail: "1 / 2 open trace runs can be completed from current context; 1 remain blocked.",
      label: "Trace batch partial",
      tone: "watch",
      totalOpenRuns: 2
    });
    expect(summarizeTownDecisionTraceCompletionBatchActionResult(partialPlan)).toMatchObject({
      completedLabels: ["Roadmap", "Run outcome", "Trace quality"],
      detail: "Applied Roadmap, Run outcome, Trace quality to 1 run; 1 remain blocked.",
      label: "Trace batch applied partly",
      tone: "watch"
    });

    expect(summarizeTownDecisionTraceCompletionBatchPlan([
      historyEntry("empty", undefined, 1)
    ], [])).toMatchObject({
      blockedRuns: 1,
      completableRuns: 0,
      label: "Trace batch blocked",
      tone: "empty"
    });

    expect(summarizeTownDecisionTraceCompletionBatchPlan([
      historyEntry("done", explainedSignals(), 3)
    ], [])).toMatchObject({
      blockedRuns: 0,
      completableRuns: 0,
      label: "Trace batch clear",
      tone: "ready"
    });
  });

  it("plans batch completion for maintenance-only trace gaps", () => {
    expect(summarizeTownDecisionTraceCompletionBatchPlan([
      historyEntry("needs-maintenance", explainedSignals(), 3),
      historyEntry("covered", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 2)
    ], [
      { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
    ], { includeMaintenance: true })).toEqual({
      blockedRuns: 0,
      completableHistoryIds: ["needs-maintenance"],
      completableSignalLabels: ["Maintenance"],
      completableRuns: 1,
      detail: "1 / 1 open trace run can be completed from current context.",
      label: "Trace batch ready",
      tone: "ready",
      totalOpenRuns: 1
    });

    expect(summarizeTownDecisionTraceCompletionBatchPlan([
      historyEntry("needs-maintenance", explainedSignals(), 3)
    ], [], { includeMaintenance: true })).toMatchObject({
      blockedRuns: 1,
      completableRuns: 0,
      label: "Trace batch blocked",
      tone: "empty",
      totalOpenRuns: 1
    });
  });

  it("summarizes maintenance signal coverage across traced runs", () => {
    expect(summarizeTownDecisionTraceMaintenanceCoverage([])).toEqual({
      coveredRuns: 0,
      detail: "No decision traces are available for maintenance coverage.",
      label: "Maintenance coverage empty",
      tone: "empty",
      totalTraceRuns: 0
    });

    expect(summarizeTownDecisionTraceMaintenanceCoverage([
      historyEntry("covered", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 2),
      historyEntry("missing", explainedSignals(), 1)
    ])).toEqual({
      coveredRuns: 1,
      detail: "1 / 2 traced runs include maintenance state.",
      label: "Maintenance coverage partial",
      tone: "watch",
      totalTraceRuns: 2
    });

    expect(summarizeTownDecisionTraceMaintenanceCoverage([
      historyEntry("covered", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 2)
    ])).toMatchObject({
      coveredRuns: 1,
      label: "Maintenance coverage complete",
      tone: "ready",
      totalTraceRuns: 1
    });
  });

  it("selects the next maintenance coverage focus", () => {
    expect(nextTownDecisionTraceMaintenanceCoverageFocus([
      historyEntry("covered-new", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 9),
      historyEntry("missing-new", explainedSignals(), 8),
      historyEntry("missing-old", explainedSignals(), 3)
    ])).toEqual({
      actionDetail: "Review or replay this run so the maintenance controller state can be attached to its decision trace.",
      actionLabel: "Review maintenance state",
      detail: "4 decision signals present; missing Maintenance.",
      historyId: "missing-new",
      label: "Maintenance coverage missing",
      tone: "watch"
    });

    expect(nextTownDecisionTraceMaintenanceCoverageFocus([
      historyEntry("covered", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 9)
    ])).toBeUndefined();
  });

  it("selects the next completion focus across trace and maintenance gaps", () => {
    expect(nextTownDecisionTraceCompletionFocus([
      historyEntry("maintenance-only-new", explainedSignals(), 8),
      historyEntry("partial-old", [{ label: "Scheduler", tone: "good", value: "execute" }], 3)
    ])).toMatchObject({
      historyId: "partial-old",
      source: "trace"
    });

    expect(nextTownDecisionTraceCompletionFocus([
      historyEntry("maintenance-only-new", explainedSignals(), 8),
      historyEntry("covered-old", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 3)
    ])).toMatchObject({
      historyId: "maintenance-only-new",
      source: "maintenance"
    });

    expect(nextTownDecisionTraceCompletionFocus([
      historyEntry("covered", [
        ...explainedSignals(),
        { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" }
      ], 3)
    ])).toBeUndefined();
  });
});

function explainedSignals(): readonly TownDecisionSignal[] {
  return [
    { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
    { label: "Run outcome", tone: "good", value: "compare" },
    { label: "Scheduler", tone: "good", value: "execute:autopilot:Surge services" },
    { label: "Trace quality", tone: "good", value: "plan-backed" }
  ];
}

function historyEntry(id: string, signals?: readonly TownDecisionSignal[], tickTo = 1): TownBranchHistoryEntry {
  return {
    actionTitle: id,
    decisionTrace: signals ? {
      actor: "autopilot",
      reason: "trace",
      signals
    } : undefined,
    id,
    resourceDelta: 1,
    stressDelta: -0.1,
    strainedDistrictDelta: 0,
    targetObjectIds: [],
    tickFrom: tickTo - 1,
    tickTo,
    verdict: "improved"
  };
}
