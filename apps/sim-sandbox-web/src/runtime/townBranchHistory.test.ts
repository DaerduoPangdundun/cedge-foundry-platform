import { describe, expect, it } from "vitest";

import { completeTownBranchDecisionTraceSignalBatch, completeTownBranchDecisionTraceSignals, prependTownBranchHistory, repairTownBranchCommandTrace, reviewTownBranchCommandProvenance } from "./townBranchHistory";
import type { TownActionImpact, TownBranchHistoryEntry, TownRecommendation, TownRecommendationPreview } from "./townSimulationTypes";

describe("prependTownBranchHistory", () => {
  it("prepends execution history and keeps preview context", () => {
    const history = prependTownBranchHistory([], {
      impact: impact("Surge", 1, 2),
      preview: preview(),
      recommendation: recommendation()
    });

    expect(history[0]?.actionTitle).toBe("Surge");
    expect(history[0]?.previewScore).toBe(0.82);
    expect(history[0]?.previewSource).toBe("dry_run");
    expect(history[0]?.previewStressDelta).toBe(-0.18);
    expect(history[0]?.actionEvidenceEventId).toBe("rec-surge");
    expect(history[0]?.actionEvidenceSource).toBe("proposal_evidence");
    expect(history[0]?.actionTypeId).toBe("town.policy.adjust_services");
    expect(history[0]?.actionParameters).toEqual({});
    expect(history[0]?.strategy).toBe("aggressive");
    expect(history[0]?.targetObjectIds).toEqual(["utility"]);
  });

  it("keeps explicit action metadata when no recommendation is attached", () => {
    const history = prependTownBranchHistory([], {
      actionParameters: {
        facilityIds: ["town-clinic"],
        focus: "service_capacity_queue"
      },
      actionTypeId: "town.policy.adjust_services",
      impact: impact("Boost services", 2, 3),
      targetObjectIds: ["town-clinic"]
    });

    expect(history[0]).toMatchObject({
      actionParameters: {
        facilityIds: ["town-clinic"],
        focus: "service_capacity_queue"
      },
      actionTypeId: "town.policy.adjust_services",
      targetObjectIds: ["town-clinic"]
    });
  });

  it("keeps explicit action evidence when no recommendation is attached", () => {
    const history = prependTownBranchHistory([], {
      actionEvidenceEventId: "event-selection-focus",
      actionEvidenceSource: "policy_event",
      actionParameters: {
        focus: "stressed_residents",
        residentIds: ["resident-risk"]
      },
      actionTypeId: "town.policy.resident_relief",
      impact: impact("Resident relief", 2, 3),
      targetObjectIds: ["resident-risk"]
    });

    expect(history[0]).toMatchObject({
      actionEvidenceEventId: "event-selection-focus",
      actionEvidenceSource: "policy_event",
      actionParameters: {
        focus: "stressed_residents",
        residentIds: ["resident-risk"]
      },
      actionTypeId: "town.policy.resident_relief",
      targetObjectIds: ["resident-risk"]
    });
  });

  it("keeps resident impact evidence with branch history", () => {
    const history = prependTownBranchHistory([], {
      impact: {
        ...impact("Resident support", 1, 2),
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
      }
    });

    expect(history[0]).toMatchObject({
      residentImpactTraces: [{
        id: "resident-1",
        stressDelta: -0.18
      }],
      residentServiceNeedDelta: -0.2,
      residentStressDelta: -0.18,
      strainedResidentDelta: -1
    });
  });

  it("keeps backend resident care effectiveness with branch history", () => {
    const history = prependTownBranchHistory([], {
      impact: {
        ...impact("Backend resident support", 1, 2),
        residentCareEffectiveness: {
          affectedTargets: 3,
          improvedTargets: 2,
          runsWithOutcome: 1,
          serviceNeedDelta: -0.31,
          state: "mixed",
          stressDelta: -0.27,
          worsenedTargets: 0
        }
      }
    });

    expect(history[0]?.residentCareEffectiveness).toMatchObject({
      affectedTargets: 3,
      improvedTargets: 2,
      serviceNeedDelta: -0.31,
      state: "mixed",
      stressDelta: -0.27
    });
  });

  it("keeps resident lifecycle evidence with branch history", () => {
    const history = prependTownBranchHistory([], {
      impact: {
        ...impact("Resident movement", 1, 2),
        residentLifecycleEvents: [{
          detail: "north-homes -> market-core",
          id: "2:resident-1:moved",
          residentId: "resident-1",
          residentLabel: "Market worker #1",
          severity: "info",
          tick: 2,
          type: "moved"
        }]
      }
    });

    expect(history[0]?.residentLifecycleEvents).toEqual([{
      detail: "north-homes -> market-core",
      id: "2:resident-1:moved",
      residentId: "resident-1",
      residentLabel: "Market worker #1",
      severity: "info",
      tick: 2,
      type: "moved"
    }]);
  });

  it("caps history to the latest five entries", () => {
    let history: readonly TownBranchHistoryEntry[] = [];
    for (let index = 0; index < 7; index += 1) {
      history = prependTownBranchHistory(history, {
        impact: impact(`Action ${index}`, index, index + 1)
      });
    }

    expect(history).toHaveLength(5);
    expect(history[0]?.actionTitle).toBe("Action 6");
    expect(history[4]?.actionTitle).toBe("Action 2");
  });

  it("keeps explicit action targets when no recommendation is attached", () => {
    const history = prependTownBranchHistory([], {
      impact: impact("Boost services", 2, 3),
      targetObjectIds: ["utility-ring"]
    });

    expect(history[0]?.targetObjectIds).toEqual(["utility-ring"]);
  });

  it("keeps dry-run preview context for manual actions", () => {
    const history = prependTownBranchHistory([], {
      commitAuthority: "client_projection",
      impact: impact("Buffer inventory", 3, 4),
      preview: preview(),
      targetObjectIds: ["market"]
    });

    expect(history[0]?.commitAuthority).toBe("client_projection");
    expect(history[0]?.previewScore).toBe(0.82);
    expect(history[0]?.previewSource).toBe("dry_run");
    expect(history[0]?.previewStressDelta).toBe(-0.18);
    expect(history[0]?.targetObjectIds).toEqual(["market"]);
  });

  it("keeps decision trace for autonomous actions", () => {
    const history = prependTownBranchHistory([], {
      commitAuthority: "backend_ledger",
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Surge is ready for automated execution.",
          isExecutable: true,
          label: "Surge",
          source: "execution_plan"
        },
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
      },
      impact: impact("Surge", 4, 5),
      preview: preview(),
      recommendation: recommendation()
    });

    expect(history[0]?.commitAuthority).toBe("backend_ledger");
    expect(history[0]?.decisionTrace).toEqual({
      actor: "autopilot",
      command: {
        actionId: "rec-surge",
        detail: "Surge is ready for automated execution.",
        isExecutable: true,
        label: "Surge",
        source: "execution_plan"
      },
      reason: "Ready with calibrated strong score 84.",
      signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
    });
  });

  it("keeps scheduler command trace for manual interventions", () => {
    const history = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "manual",
        command: {
          actionId: "resident_relief",
          detail: "Resident pressure is rising; test resident relief.",
          isExecutable: true,
          label: "Resident relief",
          source: "execution_plan"
        },
        reason: "Resident pressure is rising; test resident relief.",
        signals: [
          { label: "Scheduler", tone: "good", value: "manual_action:primary_action:Run resident relief" },
          { label: "Run outcome", tone: "neutral", value: "manual" }
        ]
      },
      impact: impact("Resident relief", 5, 6),
      preview: preview(),
      targetObjectIds: ["resident-1"]
    });

    expect(history[0]?.decisionTrace).toMatchObject({
      actor: "manual",
      command: {
        actionId: "resident_relief",
        label: "Resident relief",
        source: "execution_plan"
      },
      signals: [
        { label: "Scheduler", tone: "good", value: "manual_action:primary_action:Run resident relief" },
        { label: "Run outcome", tone: "neutral", value: "manual" }
      ]
    });
  });
});

describe("repairTownBranchCommandTrace", () => {
  it("repairs missing autopilot command evidence from branch history", () => {
    const history = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });

    const repaired = repairTownBranchCommandTrace(history, history[0]?.id ?? "");

    expect(repaired[0]?.decisionTrace?.command).toEqual({
      actionId: "rec-surge",
      detail: "Recovered from executed run 4->5; source command evidence was reconstructed from branch history.",
      isExecutable: true,
      label: "Surge",
      provenanceReviewed: false,
      source: "history_repair"
    });
  });

  it("leaves non-matching or already traced history untouched", () => {
    const tracedHistory = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Surge is ready for automated execution.",
          isExecutable: true,
          label: "Surge",
          source: "execution_plan"
        },
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });

    expect(repairTownBranchCommandTrace(tracedHistory, tracedHistory[0]?.id ?? "")).toBe(tracedHistory);
    expect(repairTownBranchCommandTrace(tracedHistory, "missing")).toEqual(tracedHistory);
  });
});

describe("reviewTownBranchCommandProvenance", () => {
  it("marks repaired command provenance as reviewed", () => {
    const repairedHistory = repairTownBranchCommandTrace(prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    }), "Surge-5-0");

    const reviewed = reviewTownBranchCommandProvenance(repairedHistory, repairedHistory[0]?.id ?? "");

    expect(reviewed[0]?.decisionTrace?.command?.provenanceReviewed).toBe(true);
  });

  it("leaves plan-backed or missing command provenance untouched", () => {
    const tracedHistory = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Surge is ready for automated execution.",
          isExecutable: true,
          label: "Surge",
          source: "execution_plan"
        },
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });

    expect(reviewTownBranchCommandProvenance(tracedHistory, tracedHistory[0]?.id ?? "")).toBe(tracedHistory);
  });
});

describe("completeTownBranchDecisionTraceSignals", () => {
  it("derives missing trace signals from available run context", () => {
    const history = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Scheduler", tone: "good", value: "execute" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });

    const completed = completeTownBranchDecisionTraceSignals(history, history[0]?.id ?? "", [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Trace quality", tone: "good", value: "plan-backed" }
    ]);

    expect(completed[0]?.decisionTrace?.signals).toEqual([
      { label: "Scheduler", tone: "good", value: "execute" },
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Trace quality", tone: "good", value: "plan-backed" }
    ]);
  });

  it("derives maintenance trace signals when the completion scope includes maintenance", () => {
    const history = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [
          { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Run outcome", tone: "good", value: "compare" },
          { label: "Scheduler", tone: "good", value: "execute" },
          { label: "Trace quality", tone: "good", value: "plan-backed" }
        ]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });

    const completed = completeTownBranchDecisionTraceSignals(history, history[0]?.id ?? "", [
      { label: "Maintenance", tone: "good", value: "trace completion ready" }
    ], { includeMaintenance: true });

    expect(completed[0]?.decisionTrace?.signals.map((signal) => signal.label)).toEqual([
      "Roadmap",
      "Run outcome",
      "Scheduler",
      "Trace quality",
      "Maintenance"
    ]);
  });

  it("derives resident impact trace signals from the history entry", () => {
    const history = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [
          { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Run outcome", tone: "good", value: "compare" },
          { label: "Scheduler", tone: "good", value: "execute" },
          { label: "Trace quality", tone: "good", value: "plan-backed" }
        ]
      },
      impact: {
        ...impact("Resident support", 4, 5),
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
      },
      targetObjectIds: ["resident-1"]
    });

    const completed = completeTownBranchDecisionTraceSignals(history, history[0]?.id ?? "", [], { includeResidentImpact: true });

    expect(completed[0]?.decisionTrace?.signals.slice(-2)).toEqual([{
      label: "Resident impact",
      tone: "good",
      value: "improved:1 resident / stress -0.18 / need -0.2 / watch -1"
    }, {
      label: "Care outcome",
      tone: "good",
      value: "1/1 improved targets / stress -0.18 / need -0.2"
    }]);
  });

  it("leaves history untouched when no missing trace signals can be derived", () => {
    const history = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Scheduler", tone: "good", value: "execute" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });

    expect(completeTownBranchDecisionTraceSignals(history, history[0]?.id ?? "", [])).toBe(history);
    expect(completeTownBranchDecisionTraceSignals(history, "missing", [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" }
    ])).toBe(history);
  });

  it("derives missing trace signals across a selected batch", () => {
    const first = prependTownBranchHistory([], {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Scheduler", tone: "good", value: "execute" }]
      },
      impact: impact("Surge", 4, 5),
      recommendation: recommendation()
    });
    const history = prependTownBranchHistory(first, {
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 72.",
        signals: [{ label: "Run outcome", tone: "good", value: "compare" }]
      },
      impact: impact("Balance", 5, 6),
      recommendation: recommendation()
    });

    const completed = completeTownBranchDecisionTraceSignalBatch(history, history.map((entry) => entry.id), [
      { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
      { label: "Run outcome", tone: "good", value: "compare" },
      { label: "Scheduler", tone: "good", value: "execute" },
      { label: "Trace quality", tone: "good", value: "plan-backed" }
    ]);

    expect(completed[0]?.decisionTrace?.signals.map((signal) => signal.label)).toEqual([
      "Run outcome",
      "Roadmap",
      "Scheduler",
      "Trace quality"
    ]);
    expect(completed[1]?.decisionTrace?.signals.map((signal) => signal.label)).toEqual([
      "Scheduler",
      "Roadmap",
      "Run outcome",
      "Trace quality"
    ]);
  });
});

function impact(actionTitle: string, tickFrom: number, tickTo: number): TownActionImpact {
  return {
    actionTitle,
    id: `${actionTitle}-${tickTo}`,
    resourceDelta: 3,
    stressDelta: -0.2,
    strainedDistrictDelta: -1,
    tickFrom,
    tickTo,
    verdict: "improved"
  };
}

function preview(): TownRecommendationPreview {
  return {
    confidence: 0.8,
    cost: 4,
    label: "dry-run preview",
    projectedRelief: 2,
    score: 0.82,
    source: "dry_run",
    stressDelta: -0.18,
    verdict: "strong"
  };
}

function recommendation(): TownRecommendation {
  return {
    actionTypeId: "town.policy.adjust_services",
    confidence: 0.8,
    evidenceEventId: "rec-surge",
    evidenceSource: "proposal_evidence",
    id: "rec-surge",
    parameters: {},
    rationale: "Surge output.",
    strategy: "aggressive",
    targetObjectIds: ["utility"],
    title: "Surge"
  };
}
