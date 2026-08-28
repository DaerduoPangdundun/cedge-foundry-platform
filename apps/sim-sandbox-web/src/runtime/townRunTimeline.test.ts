import { describe, expect, it } from "vitest";

import { buildTownRunReplayFrames, buildTownTimelineAuditEvents, buildTownTimelineAuditQueueDrainControllerSnapshot, buildTownTimelineAuditQueueDrainPlan, filterTownTimelineAuditEvents, nextTownCommandProvenanceReviewTarget, nextTownCommandTraceRepairTarget, nextTownTimelineAuditFocus, nextTownTimelineAuditQueueFocus, replayIntervalMsForSpeed, replayStepHistoryId, summarizeTownRunTimeline, summarizeTownTimelineAuditEvents, summarizeTownTimelineAuditFocus, summarizeTownTimelineAuditProgressActions, summarizeTownTimelineAuditQueue, summarizeTownTimelineAuditQueueActionResult, summarizeTownTimelineRepairStatus, townTimelineAuditFocusStatus, townTimelineAuditGuidance, townTimelineAuditOutcome, townTimelineAuditOutcomeProgress, townTimelineAuditOutcomeStepStates, townTimelineAuditOutcomeSteps, townTimelineAuditProgressActionAvailability, townTimelineAuditProgressActions, townTimelineAuditQueueActionResult, townTimelineAuditQueueDrainAction, townTimelineAuditQueueDrainBatchReadiness, townTimelineAuditQueueDrainBatchScope, townTimelineAuditQueueDrainButtonAffordance, townTimelineAuditQueueDrainControllerSignal, townTimelineAuditQueueDrainNextOutcome, townTimelineAuditQueueDrainPhaseTransitionSummary, townTimelineAuditQueueDrainSchedulerGate, townTimelineAuditQueueDrainThroughputSummary, townTimelineAuditQueueSignal, townTimelineAuthoritySignal, townTimelineAutomationGuard, townTimelineGuardHoldLabel, townTimelineGuardHoldSummary, townTimelineGuardSignal, townTimelineTraceQualitySignal } from "./townRunTimeline";
import type { TownBranchHistoryEntry } from "./townSimulationTypes";

describe("summarizeTownRunTimeline", () => {
  it("returns an empty summary before executed branches", () => {
    expect(summarizeTownRunTimeline([])).toEqual({
      autopilotRuns: 0,
      autopilotCommandTracedRuns: 0,
      authorityLabel: "0 backend ledger / 0 client projection",
      backendLedgerRuns: 0,
      clientProjectionRuns: 0,
      commandCoverageLabel: "0 / 0 command traces",
      commandTracedRuns: 0,
      impactedResidentSamples: 0,
      improvedRuns: 0,
      netResourceDelta: 0,
      netResidentServiceNeedDelta: 0,
      netResidentStressDelta: 0,
      nextAction: "Execute one preview-backed branch to start the replay evidence trail.",
      netStressDelta: 0,
      planCommandTraces: 0,
      repairedCommandTraces: 0,
      reviewedRepairedCommandTraces: 0,
      runs: 0,
      status: "empty",
      statusReason: "Run at least one branch to classify the timeline.",
      summary: "No executed branches yet.",
      traceSourceLabel: "0 plan / 0 repair",
      untracedAutopilotRuns: 0,
      unreviewedRepairedCommandTraces: 0
    });
  });

  it("summarizes improving runs and autopilot coverage", () => {
    const summary = summarizeTownRunTimeline([
      historyEntry("auto", 5, -0.2, "improved", "autopilot", 1, true),
      historyEntry("manual", 4, -0.1, "improved")
    ]);

    expect(summary).toEqual({
      autopilotRuns: 1,
      autopilotCommandTracedRuns: 1,
      authorityLabel: "0 backend ledger / 0 client projection",
      backendLedgerRuns: 0,
      clientProjectionRuns: 0,
      commandCoverageLabel: "1 / 2 command traces",
      commandTracedRuns: 1,
      impactedResidentSamples: 0,
      improvedRuns: 2,
      latestTick: 5,
      netResourceDelta: 2,
      netResidentServiceNeedDelta: 0,
      netResidentStressDelta: 0,
      nextAction: "Keep comparing dry-runs against executed branches before raising automation speed.",
      netStressDelta: -0.3,
      planCommandTraces: 1,
      repairedCommandTraces: 0,
      reviewedRepairedCommandTraces: 0,
      runs: 2,
      status: "improving",
      statusReason: "Town and resident pressure are falling across most executed branches.",
      summary: "2 runs through tick 5, net stress -0.3, residents 0, resources +2.",
      traceSourceLabel: "1 plan / 0 repair",
      untracedAutopilotRuns: 0,
      unreviewedRepairedCommandTraces: 0
    });
  });

  it("summarizes resident impact across timeline history", () => {
    const first = {
      ...historyEntry("resident-a", 4, -0.1, "improved"),
      residentImpactTraces: [{
        id: "resident-1",
        kind: "elder" as const,
        name: "Utility edge residents #1",
        ontologyTypeId: "ontology:elder",
        routinePhase: "service" as const,
        serviceNeedDelta: -0.2,
        stressDelta: -0.18
      }],
      residentServiceNeedDelta: -0.2,
      residentStressDelta: -0.18
    };
    const second = {
      ...historyEntry("resident-b", 5, -0.2, "improved"),
      residentImpactTraces: [{
        id: "resident-2",
        kind: "worker" as const,
        name: "North service workers #1",
        ontologyTypeId: "ontology:worker",
        routinePhase: "work" as const,
        serviceNeedDelta: -0.1,
        stressDelta: -0.06
      }],
      residentServiceNeedDelta: -0.1,
      residentStressDelta: -0.06
    };

    const summary = summarizeTownRunTimeline([second, first]);

    expect(summary.impactedResidentSamples).toBe(2);
    expect(summary.netResidentServiceNeedDelta).toBe(-0.3);
    expect(summary.netResidentStressDelta).toBe(-0.24);
    expect(summary.summary).toBe("2 runs through tick 5, net stress -0.3, residents -0.24, resources +2.");
  });

  it("prefers backend resident care effectiveness for timeline resident deltas", () => {
    const summary = summarizeTownRunTimeline([{
      ...historyEntry("backend-care", 6, -0.2, "mixed"),
      residentCareEffectiveness: {
        affectedTargets: 3,
        improvedTargets: 2,
        runsWithOutcome: 1,
        serviceNeedDelta: -0.31,
        state: "mixed",
        stressDelta: -0.27,
        worsenedTargets: 0
      },
      residentServiceNeedDelta: 0.08,
      residentStressDelta: 0.07
    }]);

    expect(summary.impactedResidentSamples).toBe(3);
    expect(summary.netResidentServiceNeedDelta).toBe(-0.31);
    expect(summary.netResidentStressDelta).toBe(-0.27);
    expect(summary.status).toBe("mixed");
    expect(summary.summary).toBe("1 run through tick 6, net stress -0.2, residents -0.27, resources +1.");
  });

  it("counts backend-only resident impacts alongside traced resident samples", () => {
    const traced = {
      ...historyEntry("traced-care", 5, -0.1, "improved"),
      residentImpactTraces: [{
        id: "resident-1",
        kind: "elder" as const,
        name: "Utility edge residents #1",
        ontologyTypeId: "ontology:elder",
        routinePhase: "service" as const,
        serviceNeedDelta: -0.2,
        stressDelta: -0.18
      }],
      residentServiceNeedDelta: -0.2,
      residentStressDelta: -0.18
    };
    const backendOnly = {
      ...historyEntry("backend-care", 6, -0.2, "mixed"),
      residentCareEffectiveness: {
        affectedTargets: 3,
        improvedTargets: 2,
        runsWithOutcome: 1,
        serviceNeedDelta: -0.31,
        state: "mixed" as const,
        stressDelta: -0.27,
        worsenedTargets: 0
      }
    };

    const summary = summarizeTownRunTimeline([backendOnly, traced]);

    expect(summary.impactedResidentSamples).toBe(4);
    expect(summary.netResidentServiceNeedDelta).toBe(-0.51);
    expect(summary.netResidentStressDelta).toBe(-0.45);
  });

  it("holds worsening status when resident pressure rises despite town stress relief", () => {
    const summary = summarizeTownRunTimeline([{
      ...historyEntry("resident-worse", 6, -0.2, "mixed"),
      residentImpactTraces: [{
        id: "resident-1",
        kind: "worker" as const,
        name: "North service workers #1",
        ontologyTypeId: "ontology:worker",
        routinePhase: "work" as const,
        serviceNeedDelta: 0.08,
        stressDelta: 0.07
      }],
      residentServiceNeedDelta: 0.08,
      residentStressDelta: 0.07
    }]);

    expect(summary.status).toBe("worsening");
    expect(summary.statusReason).toBe("Resident pressure or service need is rising across the timeline.");
    expect(summary.nextAction).toBe("Pause autopilot and test a resident-focused relief branch before the next automated action.");
    expect(townTimelineAutomationGuard(summary)).toEqual({
      reason: "Timeline is worsening; pause automated execution.",
      state: "hold"
    });
  });

  it("tracks command trace sources across plan and repair evidence", () => {
    const repaired = {
      ...historyEntry("repaired", 6, -0.2, "improved", "autopilot", 1, true),
      decisionTrace: {
        actor: "autopilot" as const,
        command: {
          actionId: "repaired",
          detail: "Recovered from executed run 5->6; source command evidence was reconstructed from branch history.",
          isExecutable: true,
          label: "repaired",
          provenanceReviewed: false,
          source: "history_repair" as const
        },
        reason: "trace",
        signals: []
      }
    };
    const summary = summarizeTownRunTimeline([
      repaired,
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);

    expect(summary.planCommandTraces).toBe(1);
    expect(summary.repairedCommandTraces).toBe(1);
    expect(summary.reviewedRepairedCommandTraces).toBe(0);
    expect(summary.unreviewedRepairedCommandTraces).toBe(1);
    expect(summary.traceSourceLabel).toBe("1 plan / 1 repair");
  });

  it("marks worsening timelines when stress rises without enough improvements", () => {
    const summary = summarizeTownRunTimeline([
      historyEntry("worse", 6, 0.2, "worse"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ]);

    expect(summary.status).toBe("worsening");
    expect(summary.statusReason).toBe("Stress is rising and too few executed branches improved the town.");
    expect(summary.nextAction).toBe("Pause autopilot and test a conservative branch before the next automated action.");
    expect(summary.netStressDelta).toBe(0.3);
  });

  it("keeps stress relief mixed when resource cost is high", () => {
    const summary = summarizeTownRunTimeline([
      historyEntry("costly", 6, -0.2, "improved", undefined, -0.4),
      historyEntry("support", 5, -0.1, "improved", undefined, -0.2)
    ]);

    expect(summary.status).toBe("mixed");
    expect(summary.statusReason).toBe("Stress relief is visible, but resource cost keeps the timeline mixed.");
    expect(summary.nextAction).toBe("Prefer buffer or conservative actions until resource cost stabilizes.");
    expect(summary.netResourceDelta).toBe(-0.6);
  });

  it("prioritizes evidence repair when autopilot command traces are missing", () => {
    const summary = summarizeTownRunTimeline([
      historyEntry("auto-untraced", 6, -0.2, "improved", "autopilot"),
      historyEntry("manual", 5, -0.1, "improved")
    ]);

    expect(summary.status).toBe("improving");
    expect(summary.nextAction).toBe("Replay or repair the missing autopilot command trace before resuming automation.");
    expect(summary.untracedAutopilotRuns).toBe(1);
  });

  it("builds replay frames in tick order", () => {
    const frames = buildTownRunReplayFrames([
      historyEntry("latest", 6, -0.2, "improved", "autopilot", 1, true),
      historyEntry("first", 4, 0.1, "mixed")
    ], "latest");

    expect(frames).toEqual([
      {
        actor: "operator",
        commandSummary: undefined,
        cumulativeResourceDelta: 1,
        cumulativeResourceLabel: "+1",
        cumulativeStressDelta: 0.1,
        cumulativeStressLabel: "+0.1",
        decisionSummary: undefined,
        historyId: "first",
        isSelected: false,
        label: "first",
        resourceDelta: 1,
        resourceLabel: "+1",
        stressDelta: 0.1,
        stressLabel: "+0.1",
        tick: 4,
        traceCoverageLabel: undefined,
        traceCoverageTone: undefined,
        verdict: "mixed"
      },
      {
        actor: "autopilot",
        commandSummary: "command executed (plan): latest",
        cumulativeResourceDelta: 2,
        cumulativeResourceLabel: "+2",
        cumulativeStressDelta: -0.1,
        cumulativeStressLabel: "-0.1",
        decisionSummary: undefined,
        historyId: "latest",
        isSelected: true,
        label: "latest",
        resourceDelta: 1,
        resourceLabel: "+1",
        stressDelta: -0.2,
        stressLabel: "-0.2",
        tick: 6,
        traceCoverageLabel: "Trace empty",
        traceCoverageTone: "empty",
        verdict: "improved"
      }
    ]);
  });

  it("marks repaired command provenance review state in replay frames", () => {
    const frames = buildTownRunReplayFrames([
      repairedHistoryEntry("pending-repair", 6),
      repairedHistoryEntry("reviewed-repair", 5, true)
    ], "pending-repair");

    expect(frames.map((frame) => frame.commandSummary)).toEqual([
      "command executed (repair reviewed): reviewed-repair",
      "command executed (repair pending): pending-repair"
    ]);
  });

  it("summarizes roadmap and scheduler signals in replay frames", () => {
    const frames = buildTownRunReplayFrames([{
      ...historyEntry("signaled", 6, -0.2, "improved", "autopilot", 1, true),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "signaled",
          detail: "signaled is ready for automated execution.",
          isExecutable: true,
          label: "signaled",
          source: "execution_plan"
        },
        reason: "trace",
        signals: [
          { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Run outcome", tone: "good", value: "compare" },
          { label: "Scheduler", tone: "good", value: "execute:autopilot:signaled" },
          { label: "Trace quality", tone: "good", value: "plan-backed" },
          { label: "Maintenance", tone: "good", value: "execute:Apply trace batch" },
          { label: "Resident layer", tone: "warn", value: "8 points / 2 highlighted / 2 stress watch / 1 need watch" },
          { label: "Score", tone: "good", value: "84 / 72" }
        ]
      }
    }]);

    expect(frames[0]?.decisionSummary).toBe("Roadmap: 3 done / 1 active / 0 watch / 0 pending / Run outcome: compare / Scheduler: execute:autopilot:signaled / Maintenance: execute:Apply trace batch / Resident layer: 8 points / 2 highlighted / 2 stress watch / 1 need watch");
    expect(frames[0]?.traceCoverageLabel).toBe("Trace explained");
    expect(frames[0]?.traceCoverageTone).toBe("ready");
  });

  it("summarizes resident care outcome in replay frames", () => {
    const frames = buildTownRunReplayFrames([{
      ...historyEntry("resident-relief", 6, -0.2, "improved", "manual", 1, true),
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
      strainedResidentDelta: -1,
      targetObjectIds: ["resident-1"]
    }]);

    expect(frames[0]?.decisionSummary).toBe("Resident impact: improved:1 resident / stress -0.18 / need -0.2 / watch -1 / Care outcome: 1/1 improved targets / stress -0.18 / need -0.2");
  });

  it("marks maintenance-only replay trace gaps", () => {
    const frames = buildTownRunReplayFrames([{
      ...historyEntry("needs-maintenance", 6, -0.2, "improved", "autopilot", 1, true),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "needs-maintenance",
          detail: "needs-maintenance is ready for automated execution.",
          isExecutable: true,
          label: "needs-maintenance",
          source: "execution_plan"
        },
        reason: "trace",
        signals: [
          { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Run outcome", tone: "good", value: "compare" },
          { label: "Scheduler", tone: "good", value: "execute:autopilot:needs-maintenance" },
          { label: "Trace quality", tone: "good", value: "plan-backed" }
        ]
      }
    }]);

    expect(frames[0]?.traceCoverageLabel).toBe("Trace explained / Maintenance missing");
    expect(frames[0]?.traceCoverageTone).toBe("watch");
  });

  it("steps replay frames with clamped boundaries", () => {
    const frames = buildTownRunReplayFrames([
      historyEntry("third", 6, -0.2, "improved"),
      historyEntry("first", 4, 0.1, "mixed"),
      historyEntry("second", 5, -0.1, "improved")
    ], "second");

    expect(replayStepHistoryId(frames, "second", -1)).toBe("first");
    expect(replayStepHistoryId(frames, "second", 1)).toBe("third");
    expect(replayStepHistoryId(frames, "first", -1)).toBe("first");
    expect(replayStepHistoryId(frames, "third", 1)).toBe("third");
    expect(replayStepHistoryId(frames, undefined, 1)).toBe("first");
  });

  it("maps replay speed to frame intervals", () => {
    expect(replayIntervalMsForSpeed("slow")).toBe(1400);
    expect(replayIntervalMsForSpeed("normal")).toBe(900);
    expect(replayIntervalMsForSpeed("fast")).toBe(450);
  });

  it("holds automation when the timeline is worsening or resource-costly", () => {
    const worsening = summarizeTownRunTimeline([
      historyEntry("worse", 6, 0.2, "worse"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ]);
    const costly = summarizeTownRunTimeline([
      historyEntry("costly", 6, -0.2, "improved", undefined, -0.4),
      historyEntry("support", 5, -0.1, "improved", undefined, -0.2)
    ]);
    const incompleteEvidence = summarizeTownRunTimeline([
      historyEntry("auto-untraced", 6, -0.2, "improved", "autopilot"),
      historyEntry("manual", 5, -0.1, "improved")
    ]);
    const improving = summarizeTownRunTimeline([
      historyEntry("auto", 5, -0.2, "improved", "autopilot", 1, true),
      historyEntry("manual", 4, -0.1, "improved")
    ]);

    expect(townTimelineAutomationGuard(worsening)).toMatchObject({ state: "hold" });
    expect(townTimelineAutomationGuard(costly)).toMatchObject({ state: "hold" });
    expect(townTimelineAutomationGuard(incompleteEvidence)).toEqual({
      reason: "Autopilot command trace coverage is incomplete; hold automation until execution evidence is repaired.",
      state: "hold"
    });
    expect(townTimelineAutomationGuard(improving)).toEqual({
      reason: "Timeline guard is clear.",
      state: "clear"
    });
    expect(townTimelineGuardSignal(townTimelineAutomationGuard(worsening))).toEqual({
      label: "Guard",
      tone: "warn",
      value: "hold"
    });
    expect(townTimelineGuardSignal(townTimelineAutomationGuard(improving))).toEqual({
      label: "Guard",
      tone: "good",
      value: "clear"
    });
    expect(townTimelineGuardHoldLabel(townTimelineAutomationGuard(worsening))).toBe("Timeline is worsening; pause automated execution.");
    expect(townTimelineGuardHoldLabel(townTimelineAutomationGuard(improving))).toBeUndefined();
    expect(townTimelineGuardHoldSummary(townTimelineAutomationGuard(worsening), worsening)).toEqual({
      nextAction: "Pause autopilot and test a conservative branch before the next automated action.",
      reason: "Timeline is worsening; pause automated execution.",
      signal: {
        label: "Guard",
        tone: "warn",
        value: "hold"
      },
      title: "Automation held"
    });
    expect(townTimelineGuardHoldSummary(townTimelineAutomationGuard(improving), improving)).toBeUndefined();
  });

  it("reports trace quality without changing automation guard state", () => {
    const noTrace = summarizeTownRunTimeline([
      historyEntry("manual", 5, -0.1, "improved")
    ]);
    const planBacked = summarizeTownRunTimeline([
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);
    const mixed = summarizeTownRunTimeline([
      repairedHistoryEntry("repaired", 6),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);
    const repairHeavy = summarizeTownRunTimeline([
      repairedHistoryEntry("repaired-new", 7),
      repairedHistoryEntry("repaired-old", 6),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);
    const reviewedRepairs = summarizeTownRunTimeline([
      repairedHistoryEntry("reviewed-new", 7, true),
      repairedHistoryEntry("reviewed-old", 6, true),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);

    expect(townTimelineTraceQualitySignal(noTrace)).toEqual({
      label: "Trace quality",
      tone: "warn",
      value: "none"
    });
    expect(townTimelineTraceQualitySignal(planBacked)).toEqual({
      label: "Trace quality",
      tone: "good",
      value: "plan-backed"
    });
    expect(townTimelineTraceQualitySignal(mixed)).toEqual({
      label: "Trace quality",
      tone: "neutral",
      value: "mixed-source"
    });
    expect(townTimelineTraceQualitySignal(repairHeavy)).toEqual({
      label: "Trace quality",
      tone: "warn",
      value: "repair-heavy"
    });
    expect(townTimelineTraceQualitySignal(reviewedRepairs)).toEqual({
      label: "Trace quality",
      tone: "neutral",
      value: "mixed-source"
    });
    expect(townTimelineAutomationGuard(repairHeavy)).toEqual({
      reason: "Timeline guard is clear.",
      state: "clear"
    });
  });

  it("tracks commit authority separately from trace quality", () => {
    const backendOnly = summarizeTownRunTimeline([
      { ...historyEntry("ledger-a", 5, -0.1, "improved"), commitAuthority: "backend_ledger" },
      { ...historyEntry("ledger-b", 6, -0.1, "improved"), commitAuthority: "backend_ledger" }
    ]);
    const clientOnly = summarizeTownRunTimeline([
      { ...historyEntry("client-a", 5, -0.1, "improved"), commitAuthority: "client_projection" }
    ]);
    const mixedHistory: TownBranchHistoryEntry[] = [
      { ...historyEntry("ledger-a", 5, -0.1, "improved"), commitAuthority: "backend_ledger" },
      { ...historyEntry("client-a", 6, -0.1, "improved"), commitAuthority: "client_projection" },
      historyEntry("legacy", 7, -0.1, "improved")
    ];
    const mixed = summarizeTownRunTimeline(mixedHistory);

    expect(backendOnly.authorityLabel).toBe("2 backend ledger / 0 client projection");
    expect(clientOnly.authorityLabel).toBe("0 backend ledger / 1 client projection");
    expect(mixed.authorityLabel).toBe("1 backend ledger / 1 client projection");
    expect(townTimelineAuthoritySignal(summarizeTownRunTimeline([]))).toEqual({
      label: "Authority",
      tone: "neutral",
      value: "empty"
    });
    expect(townTimelineAuthoritySignal(backendOnly)).toEqual({
      label: "Authority",
      tone: "good",
      value: "backend-ledger"
    });
    expect(townTimelineAuthoritySignal(clientOnly)).toEqual({
      label: "Authority",
      tone: "warn",
      value: "client-projection"
    });
    expect(townTimelineAuthoritySignal(mixed)).toEqual({
      label: "Authority",
      tone: "warn",
      value: "mixed-authority"
    });
    expect(townTimelineTraceQualitySignal(backendOnly)).toEqual({
      label: "Trace quality",
      tone: "warn",
      value: "none"
    });
    expect(buildTownTimelineAuditEvents(mixedHistory, mixed, townTimelineAutomationGuard(mixed))).toContainEqual(expect.objectContaining({
      id: "authority-7",
      meta: "Authority: mixed-authority / 1 backend ledger / 1 client projection",
      severity: "warn",
      title: "Commit authority review"
    }));
  });

  it("builds timeline audit events from summary, guard, and recent runs", () => {
    const history = [
      historyEntry("worse", 6, 0.2, "worse", "autopilot", 1, true),
      historyEntry("mixed", 5, 0.1, "mixed")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(events.map((event) => event.kind)).toEqual(["timeline", "guard", "run", "run"]);
    expect(events[0]).toMatchObject({
      id: "timeline-6",
      meta: "2 runs through tick 6, net stress +0.3, residents 0, resources +2.",
      severity: "warn",
      title: "Timeline worsening"
    });
    expect(events[1]).toMatchObject({
      detail: "Timeline is worsening; pause automated execution. Pause autopilot and test a conservative branch before the next automated action.",
      id: "guard-6",
      meta: "Guard: hold",
      severity: "warn",
      title: "Automation held"
    });
    expect(events[2]).toMatchObject({
      detail: "autopilot: trace / command executed (plan): worse",
      focusHistoryId: "worse",
      id: "run-worse",
      meta: "Tick 5 -> 6 / stress +0.2 / resources +1",
      severity: "warn",
      title: "worse"
    });
  });

  it("adds an evidence warning when autopilot runs lack command traces", () => {
    const history = [
      historyEntry("auto-untraced", 7, -0.1, "improved", "autopilot"),
      historyEntry("manual", 6, -0.1, "improved")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(summary).toMatchObject({
      autopilotCommandTracedRuns: 0,
      autopilotRuns: 1,
      untracedAutopilotRuns: 1
    });
    expect(events.find((event) => event.id === "evidence-auto-untraced")).toMatchObject({
      detail: "auto-untraced is missing command trace evidence.",
      focusHistoryId: "auto-untraced",
      kind: "evidence",
      meta: "0 / 1 autopilot command traces",
      severity: "warn",
      title: "Command trace gap"
    });
  });

  it("adds a quality warning when repaired traces dominate command evidence", () => {
    const history = [
      repairedHistoryEntry("repaired-new", 7),
      repairedHistoryEntry("repaired-old", 6),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(events.find((event) => event.id === "quality-7")).toMatchObject({
      detail: "Most command traces were reconstructed from history repair; review provenance before increasing automation speed.",
      focusHistoryId: "repaired-new",
      kind: "quality",
      meta: "1 plan / 2 repair",
      severity: "warn",
      title: "Trace quality review"
    });
    expect(summarizeTownTimelineAuditEvents(events)).toMatchObject({
      evidenceWarnEvents: 0,
      qualityWarnEvents: 1,
      warnEvents: 1
    });
    expect(filterTownTimelineAuditEvents(events, "quality").map((event) => event.id)).toEqual(["quality-7"]);
  });

  it("adds quality warnings for decision trace signal gaps", () => {
    const history = [{
      ...historyEntry("partial-trace", 7, -0.1, "improved", "autopilot", 1, true),
      decisionTrace: {
        actor: "autopilot" as const,
        command: {
          actionId: "partial-trace",
          detail: "partial-trace is ready for automated execution.",
          isExecutable: true,
          label: "partial-trace",
          source: "execution_plan" as const
        },
        reason: "trace",
        signals: [
          { label: "Scheduler", tone: "good" as const, value: "execute:autopilot:partial-trace" }
        ]
      }
    }];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(events.find((event) => event.id === "quality-trace-partial-trace")).toMatchObject({
      detail: "partial-trace decision trace is missing Roadmap, Run outcome, Trace quality.",
      focusHistoryId: "partial-trace",
      kind: "quality",
      meta: "1 signal present; missing Roadmap, Run outcome, Trace quality.",
      severity: "warn",
      title: "Decision trace gap"
    });
  });

  it("adds quality warnings for maintenance-only trace gaps", () => {
    const history = [{
      ...historyEntry("needs-maintenance", 7, -0.1, "improved", "autopilot", 1, true),
      decisionTrace: {
        actor: "autopilot" as const,
        command: {
          actionId: "needs-maintenance",
          detail: "needs-maintenance is ready for automated execution.",
          isExecutable: true,
          label: "needs-maintenance",
          source: "execution_plan" as const
        },
        reason: "trace",
        signals: [
          { label: "Roadmap", tone: "good" as const, value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Run outcome", tone: "good" as const, value: "compare" },
          { label: "Scheduler", tone: "good" as const, value: "execute:autopilot:needs-maintenance" },
          { label: "Trace quality", tone: "good" as const, value: "plan-backed" }
        ]
      }
    }];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(events.find((event) => event.id === "quality-trace-needs-maintenance")).toMatchObject({
      detail: "needs-maintenance explains the core decision trace but is missing maintenance state.",
      focusHistoryId: "needs-maintenance",
      kind: "quality",
      meta: "Maintenance missing",
      severity: "warn",
      title: "Maintenance trace gap"
    });
  });

  it("marks repaired command provenance review state in run audit details", () => {
    const history = [
      repairedHistoryEntry("pending-repair", 6),
      repairedHistoryEntry("reviewed-repair", 5, true)
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(events.find((event) => event.id === "run-pending-repair")?.detail).toBe("autopilot: trace / command executed (repair pending): pending-repair");
    expect(events.find((event) => event.id === "run-reviewed-repair")?.detail).toBe("autopilot: trace / command executed (repair reviewed): reviewed-repair");
  });

  it("does not add a quality warning when command evidence is only mixed-source", () => {
    const history = [
      repairedHistoryEntry("repaired", 6),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(events.some((event) => event.kind === "quality")).toBe(false);
  });

  it("does not add a quality warning when repaired traces were reviewed", () => {
    const history = [
      repairedHistoryEntry("reviewed-new", 7, true),
      repairedHistoryEntry("reviewed-old", 6, true),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(summary.reviewedRepairedCommandTraces).toBe(2);
    expect(summary.unreviewedRepairedCommandTraces).toBe(0);
    expect(events.some((event) => event.kind === "quality")).toBe(false);
  });

  it("summarizes timeline audit event health", () => {
    expect(summarizeTownTimelineAuditEvents([])).toEqual({
      evidenceWarnEvents: 0,
      goodEvents: 0,
      infoEvents: 0,
      qualityWarnEvents: 0,
      risk: "info",
      summary: "Run one branch to start the audit trail.",
      title: "No audit events",
      totalEvents: 0,
      warnEvents: 0
    });

    const history = [
      historyEntry("worse", 6, 0.2, "worse", "autopilot"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ];
    const summary = summarizeTownRunTimeline(history);

    expect(summarizeTownTimelineAuditEvents(buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary)))).toEqual({
      evidenceWarnEvents: 1,
      goodEvents: 0,
      infoEvents: 1,
      qualityWarnEvents: 0,
      risk: "warn",
      summary: "5 events / 4 warn / 1 info / 0 good / 1 evidence gap.",
      title: "Evidence repair required",
      totalEvents: 5,
      warnEvents: 4
    });
  });

  it("filters timeline audit events by severity", () => {
    const history = [
      historyEntry("worse", 6, 0.2, "worse", "autopilot"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(filterTownTimelineAuditEvents(events, "all")).toBe(events);
    expect(filterTownTimelineAuditEvents(events, "evidence").map((event) => event.id)).toEqual(["evidence-worse"]);
    expect(filterTownTimelineAuditEvents(events, "quality")).toEqual([]);
    expect(filterTownTimelineAuditEvents(events, "warn").map((event) => event.id)).toEqual(["timeline-6", "guard-6", "evidence-worse", "run-worse"]);
    expect(filterTownTimelineAuditEvents(events, "info").map((event) => event.id)).toEqual(["run-mixed"]);
    expect(filterTownTimelineAuditEvents(events, "good")).toEqual([]);
  });

  it("creates one evidence audit event for each missing autopilot command trace", () => {
    const history = [
      historyEntry("latest-gap", 8, 0.2, "worse", "autopilot"),
      historyEntry("traced", 7, -0.1, "improved", "autopilot", 1, true),
      historyEntry("older-gap", 6, 0.1, "mixed", "autopilot")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));

    expect(filterTownTimelineAuditEvents(events, "evidence").map((event) => ({
      detail: event.detail,
      focusHistoryId: event.focusHistoryId,
      id: event.id,
      tick: event.tick
    }))).toEqual([
      {
        detail: "latest-gap is missing command trace evidence.",
        focusHistoryId: "latest-gap",
        id: "evidence-latest-gap",
        tick: 8
      },
      {
        detail: "older-gap is missing command trace evidence.",
        focusHistoryId: "older-gap",
        id: "evidence-older-gap",
        tick: 6
      }
    ]);
  });

  it("guides audit operators toward the next useful filter", () => {
    const emptySummary = summarizeTownTimelineAuditEvents([]);
    expect(townTimelineAuditGuidance(emptySummary, "all", [])).toEqual({
      detail: "Execute a branch to generate the first timeline audit events.",
      recommendedFilter: "all",
      severity: "info",
      title: "Start audit trail"
    });

    const history = [
      historyEntry("worse", 6, 0.2, "worse", "autopilot"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));
    const auditSummary = summarizeTownTimelineAuditEvents(events);

    expect(townTimelineAuditGuidance(auditSummary, "all", events)).toEqual({
      detail: "Command trace evidence is missing; focus the evidence gap before resuming automation.",
      recommendedFilter: "evidence",
      severity: "warn",
      title: "Repair evidence first"
    });
    expect(townTimelineAuditGuidance(auditSummary, "evidence", filterTownTimelineAuditEvents(events, "evidence"))).toEqual({
      detail: "Command trace evidence is missing; focus the evidence gap before resuming automation.",
      recommendedFilter: "evidence",
      severity: "warn",
      title: "Repair evidence first"
    });
    const qualityHistory = [
      repairedHistoryEntry("repaired-new", 7),
      repairedHistoryEntry("repaired-old", 6),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ];
    const qualitySummary = summarizeTownRunTimeline(qualityHistory);
    const qualityEvents = buildTownTimelineAuditEvents(qualityHistory, qualitySummary, townTimelineAutomationGuard(qualitySummary));
    const qualityAuditSummary = summarizeTownTimelineAuditEvents(qualityEvents);
    expect(townTimelineAuditGuidance(qualityAuditSummary, "quality", filterTownTimelineAuditEvents(qualityEvents, "quality"))).toEqual({
      detail: "Command trace provenance is repair-heavy; review quality before increasing automation speed.",
      recommendedFilter: "quality",
      severity: "warn",
      title: "Review trace quality"
    });
    const traceGapEvent = {
      detail: "partial-trace decision trace is missing Roadmap, Run outcome, Trace quality.",
      focusHistoryId: "partial-trace",
      id: "quality-trace-partial-trace",
      kind: "quality" as const,
      meta: "1 signal present; missing Roadmap, Run outcome, Trace quality.",
      severity: "warn" as const,
      title: "Decision trace gap"
    };
    expect(townTimelineAuditGuidance(summarizeTownTimelineAuditEvents([traceGapEvent]), "quality", [traceGapEvent])).toEqual({
      detail: "Decision trace signals are incomplete; focus the run and apply derivable trace signals.",
      recommendedFilter: "quality",
      severity: "warn",
      title: "Complete decision trace"
    });
    const maintenanceGapEvent = {
      detail: "needs-maintenance explains the core decision trace but is missing maintenance state.",
      focusHistoryId: "needs-maintenance",
      id: "quality-trace-needs-maintenance",
      kind: "quality" as const,
      meta: "Maintenance missing",
      severity: "warn" as const,
      title: "Maintenance trace gap"
    };
    expect(townTimelineAuditGuidance(summarizeTownTimelineAuditEvents([maintenanceGapEvent]), "quality", [maintenanceGapEvent])).toEqual({
      detail: "Maintenance trace state is missing; focus the run and apply the derivable maintenance signal.",
      recommendedFilter: "quality",
      severity: "warn",
      title: "Complete maintenance trace"
    });
    expect(townTimelineAuditGuidance(auditSummary, "good", [])).toEqual({
      detail: "No good events are visible; switch to All to recover the full trail.",
      recommendedFilter: "all",
      severity: "info",
      title: "Filter is empty"
    });
  });

  it("selects the next focusable audit event from guidance", () => {
    const history = [
      historyEntry("worse", 6, 0.2, "worse", "autopilot"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));
    const auditSummary = summarizeTownTimelineAuditEvents(events);
    const guidance = townTimelineAuditGuidance(auditSummary, "all", events);

    expect(nextTownTimelineAuditFocus(events, events, guidance)?.id).toBe("evidence-worse");
    expect(nextTownTimelineAuditFocus([], [], guidance)).toBeUndefined();
  });

  it("summarizes the next audit focus target", () => {
    const history = [
      historyEntry("worse", 6, 0.2, "worse", "autopilot"),
      historyEntry("mixed", 5, 0.1, "mixed")
    ];
    const summary = summarizeTownRunTimeline(history);
    const events = buildTownTimelineAuditEvents(history, summary, townTimelineAutomationGuard(summary));
    const focus = events.find((event) => event.id === "run-worse");

    expect(summarizeTownTimelineAuditFocus(focus)).toEqual({
      actionLabel: "Focus risk",
      detail: "run / Tick 5 -> 6 / stress +0.2 / resources +1",
      eventId: "run-worse",
      focusHistoryId: "worse",
      title: "Next focus: worse"
    });
    expect(summarizeTownTimelineAuditFocus(events.find((event) => event.id === "evidence-worse"))).toEqual({
      actionLabel: "Focus evidence",
      detail: "evidence / 0 / 1 autopilot command traces",
      eventId: "evidence-worse",
      focusHistoryId: "worse",
      title: "Next focus: Command trace gap"
    });
    expect(summarizeTownTimelineAuditFocus({
      detail: "Most command traces were reconstructed from history repair; review provenance before increasing automation speed.",
      focusHistoryId: "repaired-new",
      id: "quality-7",
      kind: "quality",
      meta: "1 plan / 2 repair",
      severity: "warn",
      tick: 7,
      title: "Trace quality review"
    })).toEqual({
      actionLabel: "Focus quality",
      detail: "quality / 1 plan / 2 repair",
      eventId: "quality-7",
      focusHistoryId: "repaired-new",
      title: "Next focus: Trace quality review"
    });
    expect(summarizeTownTimelineAuditFocus(undefined)).toEqual({
      actionLabel: "Focus",
      detail: "No focusable run is available in this audit window.",
      title: "No focus target"
    });
  });

  it("reports whether the recommended audit focus is selected", () => {
    const focus = {
      actionLabel: "Focus risk",
      detail: "run / Tick 5 -> 6 / stress +0.2 / resources +1",
      eventId: "run-worse",
      focusHistoryId: "worse",
      title: "Next focus: worse"
    };

    expect(townTimelineAuditFocusStatus(focus, undefined)).toEqual({
      detail: "Use Focus to jump into the recommended run.",
      state: "pending",
      title: "Focus pending"
    });
    expect(townTimelineAuditFocusStatus(focus, "worse")).toEqual({
      detail: "The recommended audit target is selected.",
      state: "active",
      title: "Focus selected"
    });
    expect(townTimelineAuditFocusStatus({
      actionLabel: "Focus",
      detail: "No focusable run is available in this audit window.",
      title: "No focus target"
    }, "worse")).toEqual({
      detail: "There is no run target to inspect yet.",
      state: "none",
      title: "No focus target"
    });
  });

  it("recommends the next audit outcome after focus status", () => {
    const warnEvent = {
      detail: "autopilot: trace",
      focusHistoryId: "worse",
      id: "run-worse",
      kind: "run" as const,
      meta: "Tick 5 -> 6 / stress +0.2 / resources +1",
      severity: "warn" as const,
      tick: 6,
      title: "worse"
    };
    const goodEvent = {
      ...warnEvent,
      focusHistoryId: "better",
      id: "run-better",
      severity: "good" as const,
      title: "better"
    };
    const evidenceEvent = {
      ...warnEvent,
      detail: "worse is missing command trace evidence.",
      id: "evidence-worse",
      kind: "evidence" as const,
      meta: "0 / 1 autopilot command traces",
      title: "Command trace gap"
    };
    const qualityEvent = {
      ...warnEvent,
      detail: "Most command traces were reconstructed from history repair; review provenance before increasing automation speed.",
      focusHistoryId: "repaired-new",
      id: "quality-7",
      kind: "quality" as const,
      meta: "1 plan / 2 repair",
      title: "Trace quality review"
    };
    const traceGapEvent = {
      ...qualityEvent,
      detail: "partial-trace decision trace is missing Roadmap, Run outcome, Trace quality.",
      focusHistoryId: "partial-trace",
      id: "quality-trace-partial-trace",
      meta: "1 signal present; missing Roadmap, Run outcome, Trace quality.",
      title: "Decision trace gap"
    };
    const maintenanceGapEvent = {
      ...qualityEvent,
      detail: "needs-maintenance explains the core decision trace but is missing maintenance state.",
      focusHistoryId: "needs-maintenance",
      id: "quality-trace-needs-maintenance",
      meta: "Maintenance missing",
      title: "Maintenance trace gap"
    };

    expect(townTimelineAuditOutcome(undefined, { detail: "none", state: "none", title: "No focus target" })).toEqual({
      detail: "Create or select a run before closing the audit loop.",
      severity: "info",
      title: "No audit action"
    });
    expect(townTimelineAuditOutcome(warnEvent, { detail: "pending", state: "pending", title: "Focus pending" })).toEqual({
      detail: "Focus the recommended run before deciding whether to advance, replay, or hold.",
      severity: "info",
      title: "Focus first"
    });
    expect(townTimelineAuditOutcome(warnEvent, { detail: "active", state: "active", title: "Focus selected" })).toEqual({
      detail: "Keep automation held, replay the selected run, then compare a conservative branch.",
      severity: "warn",
      title: "Resolve warning"
    });
    expect(townTimelineAuditOutcome(evidenceEvent, { detail: "active", state: "active", title: "Focus selected" })).toEqual({
      detail: "Keep automation held, replay the selected run, then repair the missing command trace evidence.",
      severity: "warn",
      title: "Repair evidence"
    });
    expect(townTimelineAuditOutcome(qualityEvent, { detail: "active", state: "active", title: "Focus selected" })).toEqual({
      detail: "Review the repaired command trace provenance before increasing automation speed.",
      severity: "warn",
      title: "Review provenance"
    });
    expect(townTimelineAuditOutcome(traceGapEvent, { detail: "active", state: "active", title: "Focus selected" })).toEqual({
      detail: "Focus the selected run, inspect its missing decision signals, then apply derived trace signals before resuming automation.",
      severity: "warn",
      title: "Complete decision trace"
    });
    expect(townTimelineAuditOutcome(maintenanceGapEvent, { detail: "active", state: "active", title: "Focus selected" })).toEqual({
      detail: "Focus the selected run, inspect its trace, then apply the derivable Maintenance signal before increasing automation speed.",
      severity: "warn",
      title: "Complete maintenance trace"
    });
    expect(townTimelineAuditOutcome(goodEvent, { detail: "active", state: "active", title: "Focus selected" })).toEqual({
      detail: "Replay or compare the selected run, then continue with the next branch.",
      severity: "good",
      title: "Continue review"
    });
  });

  it("builds compact audit outcome steps", () => {
    expect(townTimelineAuditOutcomeSteps({
      detail: "Keep automation held, replay the selected run, then repair the missing command trace evidence.",
      severity: "warn",
      title: "Repair evidence"
    }).map((step) => step.label)).toEqual([
      "Keep automation held",
      "Replay selected run",
      "Repair command trace"
    ]);
    expect(townTimelineAuditOutcomeSteps({
      detail: "Keep automation held, replay the selected run, then compare a conservative branch.",
      severity: "warn",
      title: "Resolve warning"
    }).map((step) => step.label)).toEqual([
      "Keep automation held",
      "Replay selected run",
      "Compare conservative branch"
    ]);
    expect(townTimelineAuditOutcomeSteps({
      detail: "Review the repaired command trace provenance before increasing automation speed.",
      severity: "warn",
      title: "Review provenance"
    }).map((step) => step.label)).toEqual([
      "Focus repaired run",
      "Review command provenance",
      "Compare plan-backed branch"
    ]);
    expect(townTimelineAuditOutcomeSteps({
      detail: "Focus the selected run, inspect its missing decision signals, then apply derived trace signals before resuming automation.",
      severity: "warn",
      title: "Complete decision trace"
    }).map((step) => step.label)).toEqual([
      "Focus trace gap",
      "Inspect missing signals",
      "Apply derived signals"
    ]);
    expect(townTimelineAuditOutcomeSteps({
      detail: "Focus the selected run, inspect its trace, then apply the derivable Maintenance signal before increasing automation speed.",
      severity: "warn",
      title: "Complete maintenance trace"
    }).map((step) => step.label)).toEqual([
      "Focus maintenance gap",
      "Inspect trace detail",
      "Apply Maintenance signal"
    ]);
    expect(townTimelineAuditOutcomeSteps({
      detail: "Replay or compare the selected run, then continue with the next branch.",
      severity: "good",
      title: "Continue review"
    }).map((step) => step.label)).toEqual([
      "Replay selected run",
      "Compare next branch",
      "Advance when stable"
    ]);
  });

  it("marks the current audit outcome step", () => {
    expect(townTimelineAuditOutcomeStepStates({
      detail: "Focus the recommended run before deciding whether to advance, replay, or hold.",
      severity: "info",
      title: "Focus first"
    }, { detail: "pending", state: "pending", title: "Focus pending" }).map((step) => `${step.id}:${step.state}`)).toEqual([
      "focus:current",
      "inspect:next",
      "decide:next"
    ]);
    expect(townTimelineAuditOutcomeStepStates({
      detail: "Keep automation held, replay the selected run, then repair the missing command trace evidence.",
      severity: "warn",
      title: "Repair evidence"
    }, { detail: "active", state: "active", title: "Focus selected" }).map((step) => `${step.id}:${step.state}`)).toEqual([
      "hold:done",
      "replay:done",
      "repair:current"
    ]);
    expect(townTimelineAuditOutcomeStepStates({
      detail: "Keep automation held, replay the selected run, then compare a conservative branch.",
      severity: "warn",
      title: "Resolve warning"
    }, { detail: "active", state: "active", title: "Focus selected" }).map((step) => `${step.id}:${step.state}`)).toEqual([
      "hold:done",
      "replay:current",
      "compare:next"
    ]);
    expect(townTimelineAuditOutcomeStepStates({
      detail: "Review the repaired command trace provenance before increasing automation speed.",
      severity: "warn",
      title: "Review provenance"
    }, { detail: "active", state: "active", title: "Focus selected" }).map((step) => `${step.id}:${step.state}`)).toEqual([
      "focus:done",
      "review:current",
      "compare:next"
    ]);
  });

  it("summarizes audit outcome step progress", () => {
    const steps = townTimelineAuditOutcomeStepStates({
      detail: "Keep automation held, replay the selected run, then compare a conservative branch.",
      severity: "warn",
      title: "Resolve warning"
    }, { detail: "active", state: "active", title: "Focus selected" });

    expect(townTimelineAuditOutcomeProgress(steps)).toEqual({
      currentLabel: "Replay selected run",
      currentStepId: "replay",
      doneLabel: "1 done / 3 steps",
      doneSteps: 1,
      label: "2 / 3",
      ratio: 0.667,
      totalSteps: 3
    });
  });

  it("builds progress actions from the current SOP step", () => {
    expect(townTimelineAuditProgressActions({
      currentLabel: "Replay selected run",
      currentStepId: "replay",
      doneLabel: "1 done / 3 steps",
      doneSteps: 1,
      label: "2 / 3",
      ratio: 0.667,
      totalSteps: 3
    })).toEqual([{ id: "replay", label: "Replay" }]);
    expect(townTimelineAuditProgressActions({
      currentLabel: "Repair command trace",
      currentStepId: "repair",
      doneLabel: "2 done / 3 steps",
      doneSteps: 2,
      label: "3 / 3",
      ratio: 1,
      totalSteps: 3
    })).toEqual([{ id: "repair", label: "Repair" }]);
    expect(townTimelineAuditProgressActions({
      currentLabel: "Advance when stable",
      currentStepId: "advance",
      doneLabel: "2 done / 3 steps",
      doneSteps: 2,
      label: "3 / 3",
      ratio: 1,
      totalSteps: 3
    })).toEqual([{ id: "advance", label: "Advance" }]);
    expect(townTimelineAuditProgressActions({
      currentLabel: "Review command provenance",
      currentStepId: "review",
      doneLabel: "1 done / 3 steps",
      doneSteps: 1,
      label: "2 / 3",
      ratio: 0.667,
      totalSteps: 3
    })).toEqual([{ id: "review", label: "Review" }]);
    expect(townTimelineAuditProgressActions({
      currentLabel: "Apply derived signals",
      currentStepId: "complete",
      doneLabel: "2 done / 3 steps",
      doneSteps: 2,
      label: "3 / 3",
      ratio: 1,
      totalSteps: 3
    })).toEqual([{ id: "complete_trace", label: "Complete trace" }]);
    expect(townTimelineAuditProgressActions({
      currentLabel: "No current step",
      doneLabel: "0 done / 0 steps",
      doneSteps: 0,
      label: "0 / 0",
      ratio: 0,
      totalSteps: 0
    })).toEqual([]);
  });

  it("marks progress actions as enabled or disabled with reasons", () => {
    expect(townTimelineAuditProgressActionAvailability([{ id: "replay", label: "Replay" }], {
      branchCount: 1,
      canAdvance: true,
      isReplayPlaying: false,
      replayFrameCount: 1
    })).toEqual([{
      disabledReason: "Need at least two replay frames.",
      effect: "Open stress replay for the selected run.",
      id: "replay",
      isEnabled: false,
      label: "Replay",
      tone: "blocked"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "compare", label: "Compare" }], {
      branchCount: 0,
      canAdvance: true,
      isReplayPlaying: false,
      replayFrameCount: 2
    })).toEqual([{
      disabledReason: "No branch comparison rows are available.",
      effect: "Open branch comparison for the next decision.",
      id: "compare",
      isEnabled: false,
      label: "Compare",
      tone: "blocked"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "advance", label: "Advance" }], {
      branchCount: 0,
      canAdvance: true,
      isReplayPlaying: false,
      replayFrameCount: 0
    })).toEqual([{
      disabledReason: undefined,
      effect: "Advance the simulation by one tick.",
      id: "advance",
      isEnabled: true,
      label: "Advance",
      tone: "ready"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "advance", label: "Advance" }], {
      branchCount: 1,
      canAdvance: true,
      isReplayPlaying: false,
      replayFrameCount: 2,
      untracedAutopilotRuns: 1
    })).toEqual([{
      disabledReason: "Repair missing autopilot command traces before advancing.",
      effect: "Advance the simulation by one tick.",
      id: "advance",
      isEnabled: false,
      label: "Advance",
      tone: "blocked"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "repair", label: "Repair" }], {
      branchCount: 0,
      canAdvance: false,
      hasSelectedCommandTraceGap: true,
      isReplayPlaying: false,
      replayFrameCount: 0,
      untracedAutopilotRuns: 1
    })).toEqual([{
      disabledReason: undefined,
      effect: "Open selected run detail to repair 1 missing command trace.",
      id: "repair",
      isEnabled: true,
      label: "Repair",
      tone: "ready"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "repair", label: "Repair" }], {
      branchCount: 0,
      canAdvance: false,
      hasSelectedCommandTraceGap: false,
      isReplayPlaying: false,
      replayFrameCount: 0,
      untracedAutopilotRuns: 1
    })).toEqual([{
      disabledReason: "Select the command trace gap run first.",
      effect: "Open selected run detail to repair 1 missing command trace.",
      id: "repair",
      isEnabled: false,
      label: "Repair",
      tone: "blocked"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "review", label: "Review" }], {
      branchCount: 1,
      canAdvance: true,
      isReplayPlaying: false,
      replayFrameCount: 2
    })).toEqual([{
      disabledReason: undefined,
      effect: "Open selected run detail to review repaired command provenance.",
      id: "review",
      isEnabled: true,
      label: "Review",
      tone: "ready"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "complete_trace", label: "Complete trace" }], {
      branchCount: 1,
      canAdvance: false,
      completableTraceRuns: 1,
      isReplayPlaying: false,
      replayFrameCount: 2
    })).toEqual([{
      disabledReason: undefined,
      effect: "Apply derivable trace signals to the current audit gap.",
      id: "complete_trace",
      isEnabled: true,
      label: "Complete trace",
      tone: "ready"
    }]);
    expect(townTimelineAuditProgressActionAvailability([{ id: "complete_trace", label: "Complete trace" }], {
      branchCount: 1,
      canAdvance: true,
      completableTraceRuns: 0,
      isReplayPlaying: false,
      replayFrameCount: 2
    })).toEqual([{
      disabledReason: "No derivable trace signals are available.",
      effect: "Apply derivable trace signals to the current audit gap.",
      id: "complete_trace",
      isEnabled: false,
      label: "Complete trace",
      tone: "blocked"
    }]);
  });

  it("summarizes progress action availability", () => {
    expect(summarizeTownTimelineAuditProgressActions([])).toEqual({
      blockedActions: 0,
      label: "No SOP actions",
      primaryActionDetail: "No SOP action is available.",
      primaryActionLabel: "No action",
      readyActions: 0,
      tone: "empty",
      totalActions: 0
    });
    expect(summarizeTownTimelineAuditProgressActions([{
      effect: "Advance the simulation by one tick.",
      id: "advance",
      isEnabled: true,
      label: "Advance",
      tone: "ready"
    }, {
      disabledReason: "Need at least two replay frames.",
      effect: "Open stress replay for the selected run.",
      id: "replay",
      isEnabled: false,
      label: "Replay",
      tone: "blocked"
    }])).toEqual({
      blockedActions: 1,
      label: "1 ready / 1 blocked",
      primaryActionDetail: "Advance the simulation by one tick.",
      primaryActionLabel: "Advance ready",
      readyActions: 1,
      tone: "blocked",
      totalActions: 2
    });
    expect(summarizeTownTimelineAuditProgressActions([{
      effect: "Advance the simulation by one tick.",
      id: "advance",
      isEnabled: true,
      label: "Advance",
      tone: "ready"
    }])).toEqual({
      blockedActions: 0,
      label: "1 ready / 0 blocked",
      primaryActionDetail: "Advance the simulation by one tick.",
      primaryActionLabel: "Advance ready",
      readyActions: 1,
      tone: "ready",
      totalActions: 1
    });
    expect(summarizeTownTimelineAuditProgressActions([{
      disabledReason: "Select the command trace gap run first.",
      effect: "Open selected run detail to repair 1 missing command trace.",
      id: "repair",
      isEnabled: false,
      label: "Repair",
      tone: "blocked"
    }])).toEqual({
      blockedActions: 1,
      label: "0 ready / 1 blocked",
      primaryActionDetail: "Select the command trace gap run first.",
      primaryActionLabel: "Repair blocked",
      readyActions: 0,
      tone: "blocked",
      totalActions: 1
    });
  });

  it("summarizes command trace repair status from selected history", () => {
    const missing = historyEntry("missing", 6, 0.2, "worse", "autopilot");
    const repaired = historyEntry("repaired", 5, -0.1, "improved", "autopilot", 1, true);
    const mixedSummary = summarizeTownRunTimeline([missing, repaired]);

    expect(summarizeTownTimelineRepairStatus(mixedSummary, missing)).toEqual({
      detail: "Selected automated run is still missing command trace evidence.",
      isSelectedRepaired: false,
      remainingGaps: 1,
      title: "Evidence repair selected",
      tone: "warn"
    });
    expect(summarizeTownTimelineRepairStatus(mixedSummary, repaired)).toEqual({
      detail: "1 command trace gap still needs repair.",
      isSelectedRepaired: true,
      remainingGaps: 1,
      title: "Selected trace recovered",
      tone: "warn"
    });

    const clearSummary = summarizeTownRunTimeline([repaired]);
    expect(summarizeTownTimelineRepairStatus(clearSummary, repaired)).toEqual({
      detail: "Selected automated run has command trace evidence; the audit can evaluate the next action.",
      isSelectedRepaired: true,
      remainingGaps: 0,
      title: "Selected trace verified",
      tone: "good"
    });
  });

  it("summarizes the open audit queue across evidence and provenance work", () => {
    expect(summarizeTownTimelineAuditQueue(summarizeTownRunTimeline([]))).toEqual({
      detail: "Run one branch to start the audit queue.",
      label: "Audit queue empty",
      openItems: 0,
      tone: "info"
    });

    const openSummary = summarizeTownRunTimeline([
      historyEntry("missing", 7, 0.2, "worse", "autopilot"),
      repairedHistoryEntry("unreviewed", 6),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);
    expect(summarizeTownTimelineAuditQueue(openSummary)).toEqual({
      detail: "1 evidence repair / 1 provenance review",
      label: "2 audit items open",
      openItems: 2,
      tone: "warn"
    });

    const clearSummary = summarizeTownRunTimeline([
      repairedHistoryEntry("reviewed", 6, true),
      historyEntry("planned", 5, -0.1, "improved", "autopilot", 1, true)
    ]);
    expect(summarizeTownTimelineAuditQueue(clearSummary)).toEqual({
      detail: "Evidence repair and provenance review queues are clear.",
      label: "Audit queue clear",
      openItems: 0,
      tone: "good"
    });
  });

  it("converts the audit queue into an automation decision signal", () => {
    expect(townTimelineAuditQueueSignal(summarizeTownTimelineAuditQueue(summarizeTownRunTimeline([])))).toEqual({
      label: "Audit queue",
      tone: "neutral",
      value: "empty"
    });

    const openSummary = summarizeTownRunTimeline([
      historyEntry("missing", 7, 0.2, "worse", "autopilot"),
      repairedHistoryEntry("unreviewed", 6)
    ]);
    expect(townTimelineAuditQueueSignal(summarizeTownTimelineAuditQueue(openSummary))).toEqual({
      label: "Audit queue",
      tone: "warn",
      value: "2 open"
    });

    const clearSummary = summarizeTownRunTimeline([
      repairedHistoryEntry("reviewed", 6, true)
    ]);
    expect(townTimelineAuditQueueSignal(summarizeTownTimelineAuditQueue(clearSummary))).toEqual({
      label: "Audit queue",
      tone: "good",
      value: "clear"
    });
  });

  it("selects the next missing command trace repair target", () => {
    const latestMissing = historyEntry("latest-missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 6, 0.1, "mixed", "autopilot");
    const traced = historyEntry("traced", 7, -0.1, "improved", "autopilot", 1, true);

    expect(nextTownCommandTraceRepairTarget([latestMissing, traced, olderMissing], latestMissing.id)).toBe(olderMissing.id);
    expect(nextTownCommandTraceRepairTarget([latestMissing, traced, olderMissing], olderMissing.id)).toBe(latestMissing.id);
    expect(nextTownCommandTraceRepairTarget([traced], traced.id)).toBeUndefined();
  });

  it("selects the next unreviewed repaired command provenance target", () => {
    const latestUnreviewed = repairedHistoryEntry("latest-unreviewed", 8);
    const olderUnreviewed = repairedHistoryEntry("older-unreviewed", 6);
    const reviewed = repairedHistoryEntry("reviewed", 7, true);

    expect(nextTownCommandProvenanceReviewTarget([latestUnreviewed, reviewed, olderUnreviewed], latestUnreviewed.id)).toBe(olderUnreviewed.id);
    expect(nextTownCommandProvenanceReviewTarget([latestUnreviewed, reviewed, olderUnreviewed], olderUnreviewed.id)).toBe(latestUnreviewed.id);
    expect(nextTownCommandProvenanceReviewTarget([reviewed], reviewed.id)).toBeUndefined();
  });

  it("selects the next audit queue focus for run control review", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 7);
    const reviewed = repairedHistoryEntry("reviewed", 6, true);

    expect(nextTownTimelineAuditQueueFocus([unreviewed, missing, reviewed])).toEqual({
      filter: "evidence",
      historyId: "missing",
      label: "Repair evidence"
    });
    expect(nextTownTimelineAuditQueueFocus([unreviewed, reviewed])).toEqual({
      filter: "quality",
      historyId: "unreviewed",
      label: "Review provenance"
    });
    expect(nextTownTimelineAuditQueueFocus([reviewed])).toBeUndefined();
  });

  it("builds an audit queue drain plan", () => {
    const latestMissing = historyEntry("latest-missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 6, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 7);
    const reviewed = repairedHistoryEntry("reviewed", 5, true);

    expect(buildTownTimelineAuditQueueDrainPlan([])).toEqual({
      currentBatch: [],
      currentBatchDetail: "No drain batch until a branch runs.",
      detail: "Run one branch to start a drain plan.",
      label: "Drain plan empty",
      openItems: 0,
      steps: [],
      tone: "info"
    });
    expect(buildTownTimelineAuditQueueDrainPlan([reviewed])).toEqual({
      currentBatch: [],
      currentBatchDetail: "No drain batch is open.",
      detail: "No audit queue drain steps are open.",
      label: "Drain plan clear",
      openItems: 0,
      steps: [],
      tone: "good"
    });

    const plan = buildTownTimelineAuditQueueDrainPlan([olderMissing, unreviewed, latestMissing, reviewed]);
    expect(plan).toMatchObject({
      detail: "2 evidence repair / 1 provenance review; first Repair evidence latest-missing.",
      label: "3 drain steps",
      openItems: 3,
      tone: "warn"
    });
    expect(plan.firstStep).toEqual({
      actionId: "repair",
      filter: "evidence",
      historyId: "latest-missing",
      label: "Repair evidence"
    });
    expect(plan.currentBatchDetail).toBe("2 Repair evidence steps can be handled before the next queue phase.");
    expect(plan.currentBatch.map((step) => step.historyId)).toEqual(["latest-missing", "older-missing"]);
    expect(plan.steps.map((step) => [step.actionId, step.historyId, step.filter])).toEqual([
      ["repair", "latest-missing", "evidence"],
      ["repair", "older-missing", "evidence"],
      ["review", "unreviewed", "quality"]
    ]);
  });

  it("summarizes audit queue drain action readiness", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const openPlan = buildTownTimelineAuditQueueDrainPlan([missing]);
    const clearPlan = buildTownTimelineAuditQueueDrainPlan([repairedHistoryEntry("reviewed", 7, true)]);

    expect(townTimelineAuditQueueDrainAction(openPlan)).toEqual({
      detail: "Repair evidence missing; 1 Repair evidence step can be handled before the next queue phase.",
      isEnabled: true,
      label: "Drain next",
      tone: "ready"
    });
    expect(townTimelineAuditQueueDrainAction(clearPlan)).toEqual({
      detail: "No audit queue drain steps are open.",
      isEnabled: false,
      label: "Drain next",
      tone: "disabled"
    });
  });

  it("summarizes audit queue drain batch readiness", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const openPlan = buildTownTimelineAuditQueueDrainPlan([missing]);
    const clearPlan = buildTownTimelineAuditQueueDrainPlan([repairedHistoryEntry("reviewed", 7, true)]);

    expect(townTimelineAuditQueueDrainBatchReadiness(openPlan)).toEqual({
      detail: "1 Repair evidence step staged; execute with Drain next one step at a time.",
      isBatchReady: true,
      label: "Batch ready",
      tone: "ready"
    });
    expect(townTimelineAuditQueueDrainBatchReadiness(clearPlan)).toEqual({
      detail: "No drain batch is open.",
      isBatchReady: false,
      label: "Batch idle",
      tone: "idle"
    });
  });

  it("summarizes audit queue drain batch scope", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 7, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 6);
    const clearPlan = buildTownTimelineAuditQueueDrainPlan([repairedHistoryEntry("reviewed", 5, true)]);

    expect(townTimelineAuditQueueDrainBatchScope(clearPlan)).toEqual({
      batchItems: 0,
      coverageLabel: "0/0",
      detail: "No drain batch is open.",
      label: "Batch scope",
      phase: "empty",
      tone: "good",
      totalItems: 0
    });
    expect(townTimelineAuditQueueDrainBatchScope(buildTownTimelineAuditQueueDrainPlan([missing]))).toEqual({
      batchItems: 1,
      coverageLabel: "1/1",
      detail: "Repair evidence phase covers 1 of 1 open drain steps.",
      label: "Batch scope",
      phase: "repair",
      tone: "good",
      totalItems: 1
    });
    expect(townTimelineAuditQueueDrainBatchScope(buildTownTimelineAuditQueueDrainPlan([missing, olderMissing, unreviewed]))).toEqual({
      batchItems: 2,
      coverageLabel: "2/3",
      detail: "Repair evidence phase covers 2 of 3 open drain steps.",
      label: "Batch scope",
      phase: "repair",
      tone: "warn",
      totalItems: 3
    });
  });

  it("summarizes audit queue drain throughput", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 7, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 6);

    expect(townTimelineAuditQueueDrainThroughputSummary(buildTownTimelineAuditQueueDrainPlan([]))).toEqual({
      batchWindow: 0,
      detail: "Run one branch to start a drain plan.",
      label: "Drain throughput",
      remainingSteps: 0,
      tone: "info"
    });
    expect(townTimelineAuditQueueDrainThroughputSummary(buildTownTimelineAuditQueueDrainPlan([missing]))).toEqual({
      batchWindow: 1,
      detail: "1 single-step drain action remain; current batch window 1 covers all remaining steps.",
      label: "Drain throughput",
      remainingSteps: 1,
      tone: "good"
    });
    expect(townTimelineAuditQueueDrainThroughputSummary(buildTownTimelineAuditQueueDrainPlan([missing, olderMissing, unreviewed]))).toEqual({
      batchWindow: 2,
      detail: "3 single-step drain actions remain; current batch window 2 before phase switch.",
      label: "Drain throughput",
      remainingSteps: 3,
      tone: "warn"
    });
  });

  it("summarizes audit queue drain phase transitions", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 7, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 6);

    expect(townTimelineAuditQueueDrainPhaseTransitionSummary(buildTownTimelineAuditQueueDrainPlan([]))).toEqual({
      detail: "No drain batch until a branch runs.",
      label: "Phase transition",
      nextPhase: "clear",
      tone: "info"
    });
    expect(townTimelineAuditQueueDrainPhaseTransitionSummary(buildTownTimelineAuditQueueDrainPlan([missing]))).toEqual({
      detail: "Current batch clears the drain plan.",
      label: "Phase transition",
      nextPhase: "clear",
      tone: "good"
    });
    expect(townTimelineAuditQueueDrainPhaseTransitionSummary(buildTownTimelineAuditQueueDrainPlan([missing, olderMissing, unreviewed]))).toEqual({
      detail: "After current batch: Review provenance phase starts with unreviewed.",
      label: "Phase transition",
      nextPhase: "review",
      nextStepId: "unreviewed",
      tone: "warn"
    });
  });

  it("gates audit queue drain scheduling", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 7, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 6);
    const idlePlan = buildTownTimelineAuditQueueDrainPlan([]);
    const openPlan = buildTownTimelineAuditQueueDrainPlan([missing]);
    const reviewPlan = buildTownTimelineAuditQueueDrainPlan([missing, olderMissing, unreviewed]);

    expect(townTimelineAuditQueueDrainSchedulerGate({
      action: townTimelineAuditQueueDrainAction(idlePlan),
      batch: townTimelineAuditQueueDrainBatchReadiness(idlePlan),
      transition: townTimelineAuditQueueDrainPhaseTransitionSummary(idlePlan)
    })).toEqual({
      detail: "Run one branch to start a drain plan.",
      label: "Scheduler idle",
      state: "idle",
      tone: "info"
    });
    expect(townTimelineAuditQueueDrainSchedulerGate({
      action: townTimelineAuditQueueDrainAction(openPlan),
      batch: townTimelineAuditQueueDrainBatchReadiness(openPlan),
      transition: townTimelineAuditQueueDrainPhaseTransitionSummary(openPlan)
    })).toEqual({
      detail: "Current drain step can proceed within the active batch.",
      label: "Scheduler open",
      state: "open",
      tone: "good"
    });
    expect(townTimelineAuditQueueDrainSchedulerGate({
      action: townTimelineAuditQueueDrainAction(reviewPlan),
      batch: townTimelineAuditQueueDrainBatchReadiness(reviewPlan),
      transition: townTimelineAuditQueueDrainPhaseTransitionSummary(reviewPlan)
    })).toEqual({
      detail: "After current batch: Review provenance phase starts with unreviewed. Continue one step, then review the phase switch.",
      label: "Scheduler review",
      state: "review",
      tone: "warn"
    });
  });

  it("builds a drain button affordance from scheduler state", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 7, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 6);
    const idlePlan = buildTownTimelineAuditQueueDrainPlan([]);
    const openPlan = buildTownTimelineAuditQueueDrainPlan([missing]);
    const reviewPlan = buildTownTimelineAuditQueueDrainPlan([missing, olderMissing, unreviewed]);
    const idleAction = townTimelineAuditQueueDrainAction(idlePlan);
    const openAction = townTimelineAuditQueueDrainAction(openPlan);
    const reviewAction = townTimelineAuditQueueDrainAction(reviewPlan);

    expect(townTimelineAuditQueueDrainButtonAffordance({
      action: idleAction,
      schedulerGate: townTimelineAuditQueueDrainSchedulerGate({
        action: idleAction,
        batch: townTimelineAuditQueueDrainBatchReadiness(idlePlan),
        transition: townTimelineAuditQueueDrainPhaseTransitionSummary(idlePlan)
      })
    })).toMatchObject({
      isEnabled: false,
      label: "Drain next",
      tone: "disabled"
    });
    expect(townTimelineAuditQueueDrainButtonAffordance({
      action: openAction,
      schedulerGate: townTimelineAuditQueueDrainSchedulerGate({
        action: openAction,
        batch: townTimelineAuditQueueDrainBatchReadiness(openPlan),
        transition: townTimelineAuditQueueDrainPhaseTransitionSummary(openPlan)
      })
    })).toMatchObject({
      isEnabled: true,
      label: "Drain next",
      title: "Current drain step can proceed within the active batch.",
      tone: "ready"
    });
    expect(townTimelineAuditQueueDrainButtonAffordance({
      action: reviewAction,
      schedulerGate: townTimelineAuditQueueDrainSchedulerGate({
        action: reviewAction,
        batch: townTimelineAuditQueueDrainBatchReadiness(reviewPlan),
        transition: townTimelineAuditQueueDrainPhaseTransitionSummary(reviewPlan)
      })
    })).toMatchObject({
      isEnabled: true,
      label: "Drain next",
      tone: "review"
    });
  });

  it("summarizes the next drain outcome", () => {
    const currentGap = historyEntry("current-gap", 8, 0.2, "worse", "autopilot");
    const currentReview = repairedHistoryEntry("current-review", 7);
    const nextReview = repairedHistoryEntry("next-review", 6);
    const clearPlan = buildTownTimelineAuditQueueDrainPlan([repairedHistoryEntry("reviewed", 5, true)]);

    expect(townTimelineAuditQueueDrainNextOutcome(clearPlan, [repairedHistoryEntry("reviewed", 5, true)])).toEqual({
      detail: "No audit queue drain steps are open.",
      label: "Drain outcome",
      tone: "good"
    });
    expect(townTimelineAuditQueueDrainNextOutcome(buildTownTimelineAuditQueueDrainPlan([currentGap]), [currentGap])).toEqual({
      detail: "Next drain step leads to Review repaired provenance: focus current-gap in quality.",
      filter: "quality",
      historyId: "current-gap",
      label: "Drain outcome",
      tone: "warn"
    });
    expect(townTimelineAuditQueueDrainNextOutcome(buildTownTimelineAuditQueueDrainPlan([currentReview, nextReview]), [currentReview, nextReview])).toEqual({
      detail: "Next drain step leads to Next provenance review: focus next-review in quality.",
      filter: "quality",
      historyId: "next-review",
      label: "Drain outcome",
      tone: "warn"
    });
    expect(townTimelineAuditQueueDrainNextOutcome(buildTownTimelineAuditQueueDrainPlan([currentReview]), [currentReview])).toEqual({
      detail: "Next drain step clears the audit queue.",
      filter: "all",
      historyId: "current-review",
      label: "Drain outcome",
      tone: "good"
    });
  });

  it("returns the next audit queue action result after repair or review", () => {
    const currentGap = historyEntry("current-gap", 8, 0.2, "worse", "autopilot");
    const nextGap = historyEntry("next-gap", 7, 0.1, "mixed", "autopilot");
    const currentReview = repairedHistoryEntry("current-review", 6);
    const nextReview = repairedHistoryEntry("next-review", 5);

    expect(townTimelineAuditQueueActionResult("repair", [currentGap, nextGap], currentGap.id)).toEqual({
      filter: "evidence",
      historyId: "next-gap",
      isQueueClear: false,
      label: "Next evidence repair"
    });
    expect(townTimelineAuditQueueActionResult("repair", [currentGap, currentReview], currentGap.id)).toEqual({
      filter: "quality",
      historyId: "current-gap",
      isQueueClear: false,
      label: "Review repaired provenance"
    });
    expect(townTimelineAuditQueueActionResult("review", [currentReview, nextReview], currentReview.id)).toEqual({
      filter: "quality",
      historyId: "next-review",
      isQueueClear: false,
      label: "Next provenance review"
    });
    expect(townTimelineAuditQueueActionResult("review", [currentReview], currentReview.id)).toEqual({
      filter: "all",
      historyId: "current-review",
      isQueueClear: true,
      label: "Audit queue clear"
    });
  });

  it("summarizes the latest audit queue action result", () => {
    expect(summarizeTownTimelineAuditQueueActionResult(undefined)).toEqual({
      detail: "No audit queue action has been applied in this session.",
      label: "Queue action",
      tone: "info"
    });
    expect(summarizeTownTimelineAuditQueueActionResult({
      filter: "quality",
      historyId: "current-gap",
      isQueueClear: false,
      label: "Review repaired provenance"
    })).toEqual({
      detail: "Review repaired provenance: focus current-gap in quality.",
      label: "Queue next",
      tone: "info"
    });
    expect(summarizeTownTimelineAuditQueueActionResult({
      filter: "all",
      historyId: "current-review",
      isQueueClear: true,
      label: "Audit queue clear"
    })).toEqual({
      detail: "Queue is clear; automation can re-check readiness.",
      label: "Audit queue clear",
      tone: "good"
    });
  });

  it("builds a drain controller snapshot", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 7);
    const snapshot = buildTownTimelineAuditQueueDrainControllerSnapshot([missing, unreviewed]);

    expect(snapshot.plan.openItems).toBe(2);
    expect(snapshot.action).toEqual(townTimelineAuditQueueDrainAction(snapshot.plan));
    expect(snapshot.batchReadiness).toEqual(townTimelineAuditQueueDrainBatchReadiness(snapshot.plan));
    expect(snapshot.batchScope).toEqual(townTimelineAuditQueueDrainBatchScope(snapshot.plan));
    expect(snapshot.throughput).toEqual(townTimelineAuditQueueDrainThroughputSummary(snapshot.plan));
    expect(snapshot.phaseTransition).toEqual(townTimelineAuditQueueDrainPhaseTransitionSummary(snapshot.plan));
    expect(snapshot.schedulerGate).toEqual(townTimelineAuditQueueDrainSchedulerGate({
      action: snapshot.action,
      batch: snapshot.batchReadiness,
      transition: snapshot.phaseTransition
    }));
    expect(snapshot.button).toEqual(townTimelineAuditQueueDrainButtonAffordance({
      action: snapshot.action,
      schedulerGate: snapshot.schedulerGate
    }));
    expect(snapshot.nextOutcome).toEqual(townTimelineAuditQueueDrainNextOutcome(snapshot.plan, [missing, unreviewed]));
    expect(snapshot.signal).toEqual(townTimelineAuditQueueDrainControllerSignal(snapshot));
  });

  it("signals drain controller state", () => {
    const missing = historyEntry("missing", 8, 0.2, "worse", "autopilot");
    const olderMissing = historyEntry("older-missing", 7, 0.1, "mixed", "autopilot");
    const unreviewed = repairedHistoryEntry("unreviewed", 6);

    expect(buildTownTimelineAuditQueueDrainControllerSnapshot([]).signal).toEqual({
      label: "Drain controller",
      tone: "neutral",
      value: "idle"
    });
    expect(buildTownTimelineAuditQueueDrainControllerSnapshot([missing]).signal).toEqual({
      label: "Drain controller",
      tone: "good",
      value: "open:1"
    });
    expect(buildTownTimelineAuditQueueDrainControllerSnapshot([missing, olderMissing, unreviewed]).signal).toEqual({
      label: "Drain controller",
      tone: "warn",
      value: "review:3"
    });
  });
});

function historyEntry(
  id: string,
  tickTo: number,
  stressDelta: number,
  verdict: TownBranchHistoryEntry["verdict"],
  actor?: "autopilot" | "manual" | "planner",
  resourceDelta = 1,
  includeCommand = false
): TownBranchHistoryEntry {
  return {
    actionTitle: id,
    decisionTrace: actor ? {
      actor,
      command: includeCommand ? {
        actionId: id,
        detail: `${id} is ready for automated execution.`,
        isExecutable: true,
        label: id,
        source: "execution_plan"
      } : undefined,
      reason: "trace",
      signals: []
    } : undefined,
    id,
    resourceDelta,
    stressDelta,
    strainedDistrictDelta: 0,
    targetObjectIds: [],
    tickFrom: tickTo - 1,
    tickTo,
    verdict
  };
}

function repairedHistoryEntry(id: string, tickTo: number, isReviewed = false): TownBranchHistoryEntry {
  return {
    ...historyEntry(id, tickTo, -0.1, "improved", "autopilot"),
    decisionTrace: {
      actor: "autopilot",
      command: {
        actionId: id,
        detail: `Recovered from executed run ${tickTo - 1}->${tickTo}; source command evidence was reconstructed from branch history.`,
        isExecutable: true,
        label: id,
        provenanceReviewed: isReviewed,
        source: "history_repair"
      },
      reason: "trace",
      signals: []
    }
  };
}
