import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownAutopilotExecutionPlan, chooseTownAutopilotDecision, townAutopilotExecutionCommand, townAutopilotExecutionPreview, townAutopilotExecutionReadiness, townAutopilotMaintenanceAction, townAutopilotMaintenanceSignal, townAutopilotRecoverySummary } from "./townAutopilotDecision";
import type { TownBranchCalibrationSummary } from "./townBranchCalibration";
import type { TownRecommendation, TownRecommendationPreview, TownSimulationSnapshot } from "./townSimulationTypes";

describe("chooseTownAutopilotDecision", () => {
  it("blocks until the town is backed by an API run", () => {
    const decision = chooseTownAutopilotDecision(createDraftTownSnapshot(0), {}, calibration());

    expect(decision).toMatchObject({
      label: "Connect run",
      signals: [{ label: "State", tone: "warn", value: "No API run" }],
      state: "blocked"
    });
  });

  it("blocks API-mode client projections before automated branch execution", () => {
    const decision = chooseTownAutopilotDecision({
      ...apiSnapshot([recommendation("rec-services", "Boost services")]),
      source: {
        authority: "client_projection",
        mode: "api",
        label: "Simulation API",
        runId: "run-town"
      }
    }, {
      "rec-services": preview(0.84, "strong", "dry_run")
    }, calibration());

    expect(decision).toMatchObject({
      label: "Confirm ledger",
      reason: "Autopilot waits for backend ledger authority before executing branches.",
      signals: [{ label: "Ledger", tone: "warn", value: "Client projection" }],
      state: "blocked"
    });
  });

  it("blocks backend ledger runs until the first tick is committed", () => {
    const decision = chooseTownAutopilotDecision({
      ...apiSnapshot([recommendation("rec-services", "Boost services")]),
      source: {
        authority: "backend_ledger",
        committedTicks: 0,
        mode: "api",
        label: "Simulation API",
        runId: "run-town"
      }
    }, {
      "rec-services": preview(0.84, "strong", "dry_run")
    }, calibration());

    expect(decision).toMatchObject({
      label: "Commit first tick",
      reason: "Autopilot waits for at least one committed backend ledger tick.",
      signals: [{ label: "Ledger", tone: "warn", value: "0 committed ticks" }],
      state: "blocked"
    });
  });

  it("selects the highest calibrated branch when the threshold is met", () => {
    const snapshot = apiSnapshot([
      recommendation("rec-buffer", "Buffer stock"),
      recommendation("rec-services", "Boost services")
    ]);

    const decision = chooseTownAutopilotDecision(snapshot, {
      "rec-buffer": preview(0.65, "balanced", "dry_run"),
      "rec-services": preview(0.84, "strong", "dry_run")
    }, calibration());

    expect(decision).toMatchObject({
      actionId: "rec-services",
      label: "Boost services",
      score: 0.84,
      state: "ready",
      verdict: "strong"
    });
    expect(decision.signals).toEqual([
      { label: "Score", tone: "good", value: "84 / 72" },
      { label: "Evidence", tone: "good", value: "Dry run" },
      { label: "Verdict", tone: "good", value: "strong" },
      { label: "Calibration", tone: "good", value: "balanced / 2" }
    ]);
  });

  it("waits when optimistic calibration discounts the best score below threshold", () => {
    const snapshot = apiSnapshot([
      recommendation("rec-services", "Boost services")
    ]);

    const decision = chooseTownAutopilotDecision(snapshot, {
      "rec-services": preview(0.8, "strong", "dry_run")
    }, calibration({
      bias: "optimistic",
      maxAbsError: 0.22,
      verdict: "drifting"
    }));

    expect(decision).toMatchObject({
      actionId: "rec-services",
      score: 0.58,
      state: "waiting",
      verdict: "balanced"
    });
    expect(decision.signals).toContainEqual({
      label: "Calibration",
      tone: "warn",
      value: "optimistic / 2"
    });
  });

  it("prefers dry-run evidence when calibrated scores tie", () => {
    const snapshot = apiSnapshot([
      recommendation("rec-local", "Local branch"),
      recommendation("rec-dry", "Dry branch")
    ]);

    const decision = chooseTownAutopilotDecision(snapshot, {
      "rec-local": preview(0.74, "strong", "local"),
      "rec-dry": preview(0.74, "strong", "dry_run")
    }, calibration());

    expect(decision.actionId).toBe("rec-dry");
  });

  it("prefers backend evidence over local previews when calibrated scores tie", () => {
    const snapshot = apiSnapshot([
      recommendation("rec-local", "Local branch"),
      {
        ...recommendation("rec-backend", "Backend branch"),
        evidenceEventId: "event-backend",
        evidenceSource: "proposal_evidence"
      }
    ]);

    const decision = chooseTownAutopilotDecision(snapshot, {}, calibration(), { minScore: 0.5 });

    expect(decision.actionId).toBe("rec-backend");
    expect(decision.signals).toContainEqual({
      label: "Evidence",
      tone: "good",
      value: "Backend evidence"
    });
  });

  it("prioritizes facility-targeted service queue recommendations", () => {
    const snapshot = apiSnapshot([
      recommendation("rec-generic-service", "Boost utility services"),
      {
        ...recommendation("rec-clinic-queue", "Expand clinic queue"),
        parameters: {
          facilityIds: ["town-clinic"],
          focus: "service_capacity_queue"
        },
        targetObjectIds: ["town-clinic"]
      }
    ]);

    const decision = chooseTownAutopilotDecision({
      ...snapshot,
      residentServiceOutcome: {
        capacity: 2,
        demandCount: 5,
        evidenceEventCount: 5,
        evidenceState: "covered",
        missingEvidenceCount: 0,
        servedCount: 2,
        state: "queued",
        utilization: 2.5,
        waitingCount: 3
      }
    }, {
      "rec-clinic-queue": preview(0.7, "balanced", "dry_run"),
      "rec-generic-service": preview(0.72, "strong", "dry_run")
    }, calibration());

    expect(decision).toMatchObject({
      actionId: "rec-clinic-queue",
      label: "Expand clinic queue",
      score: 0.743,
      state: "ready"
    });
    expect(decision.signals).toContainEqual({
      label: "Service queue",
      tone: "good",
      value: "+4 priority"
    });
  });

  it("prioritizes resident relief when backend resident state view is risky", () => {
    const snapshot = apiSnapshot([
      recommendation("rec-generic-service", "Boost utility services"),
      {
        ...recommendation("rec-resident-relief", "Resident relief"),
        actionTypeId: "town.policy.resident_relief",
        parameters: {
          residentIds: ["resident-a"],
          reliefMultiplier: 1.18
        },
        targetObjectIds: ["resident-a"]
      }
    ]);

    const decision = chooseTownAutopilotDecision({
      ...snapshot,
      residentStateView: {
        attentionState: "risk",
        linkedIdentityCount: 7,
        partialIdentityCount: 2,
        riskCount: 3,
        totalResidents: 9,
        unlinkedIdentityCount: 0,
        unreviewedRiskCount: 4,
        watchCount: 2
      }
    }, {
      "rec-generic-service": preview(0.72, "strong", "dry_run"),
      "rec-resident-relief": preview(0.69, "balanced", "dry_run")
    }, calibration());

    expect(decision).toMatchObject({
      actionId: "rec-resident-relief",
      label: "Resident relief",
      score: 0.738,
      state: "ready"
    });
    expect(decision.signals).toContainEqual({
      label: "Resident state",
      tone: "good",
      value: "+5 priority"
    });
  });

  it("builds execution previews for autopilot states", () => {
    expect(townAutopilotExecutionPreview({
      actionId: "rec-services",
      label: "Boost services",
      reason: "Ready with calibrated strong score 84.",
      score: 0.84,
      signals: [],
      state: "ready",
      verdict: "strong"
    })).toEqual({
      detail: "Boost services / score 84 / strong",
      label: "Will execute",
      tone: "ready"
    });
    expect(townAutopilotExecutionPreview({
      actionId: "rec-services",
      label: "Boost services",
      reason: "Waiting for calibrated score 58 to reach 72.",
      score: 0.58,
      signals: [],
      state: "waiting",
      verdict: "balanced"
    })).toEqual({
      detail: "Boost services / score 58 / Waiting for calibrated score 58 to reach 72.",
      label: "Candidate waiting",
      tone: "waiting"
    });
    expect(townAutopilotExecutionPreview({
      label: "Connect run",
      reason: "Autopilot waits for an API-backed simulation run.",
      signals: [],
      state: "blocked"
    })).toEqual({
      detail: "Autopilot waits for an API-backed simulation run.",
      label: "Cannot execute",
      tone: "blocked"
    });
  });

  it("builds execution readiness from control state and decision", () => {
    expect(townAutopilotExecutionReadiness({
      controlState: {
        detail: "Timeline guard is holding automated execution.",
        isDisabled: true
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      }
    })).toEqual({
      detail: "Timeline guard is holding automated execution.",
      isExecutable: false,
      label: "Execution blocked",
      tone: "blocked"
    });
    expect(townAutopilotExecutionReadiness({
      auditQueueOpenItems: 2,
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      }
    })).toEqual({
      detail: "2 audit queue items must be cleared before automated execution.",
      isExecutable: false,
      label: "Execution blocked",
      tone: "blocked"
    });
    expect(townAutopilotExecutionReadiness({
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      },
      layerTopology: {
        detail: "0 active / 3 detached; draft path is still cleanly separated.",
        nextAction: {
          detail: "Town sandbox is still using local draft facts before a run ledger exists.",
          label: "Keep Ontology detached"
        },
        openEdges: 0,
        tone: "standby"
      }
    })).toEqual({
      detail: "Keep Ontology detached: Town sandbox is still using local draft facts before a run ledger exists.",
      isExecutable: false,
      label: "Execution waiting",
      tone: "waiting"
    });
    expect(townAutopilotExecutionReadiness({
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      },
      layerTopology: {
        detail: "2 layer edges blocked; keep fallback isolated.",
        nextAction: {
          detail: "Ontology-backed snapshot input is unavailable.",
          label: "Review Ontology"
        },
        openEdges: 1,
        tone: "blocked"
      }
    })).toEqual({
      detail: "Review Ontology: Ontology-backed snapshot input is unavailable.",
      isExecutable: false,
      label: "Execution blocked",
      tone: "blocked"
    });
    expect(townAutopilotExecutionReadiness({
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Waiting for calibrated score 58 to reach 72.",
        score: 0.58,
        signals: [],
        state: "waiting",
        verdict: "balanced"
      }
    })).toEqual({
      detail: "Waiting for calibrated score 58 to reach 72.",
      isExecutable: false,
      label: "Execution waiting",
      tone: "waiting"
    });
    expect(townAutopilotExecutionReadiness({
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      }
    })).toEqual({
      detail: "Boost services is ready for automated execution.",
      isExecutable: true,
      label: "Execution ready",
      tone: "ready"
    });
  });

  it("builds an execution plan from preview and readiness", () => {
    expect(buildTownAutopilotExecutionPlan({
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      }
    })).toEqual({
      command: {
        actionId: "rec-services",
        detail: "Boost services is ready for automated execution.",
        isExecutable: true,
        label: "Boost services"
      },
      preview: {
        detail: "Boost services / score 84 / strong",
        label: "Will execute",
        tone: "ready"
      },
      readiness: {
        detail: "Boost services is ready for automated execution.",
        isExecutable: true,
        label: "Execution ready",
        tone: "ready"
      }
    });
    expect(buildTownAutopilotExecutionPlan({
      auditQueueOpenItems: 1,
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      }
    }).command).toEqual({
      detail: "1 audit queue item must be cleared before automated execution.",
      isExecutable: false,
      label: "No executable command"
    });
    expect(buildTownAutopilotExecutionPlan({
      controlState: {
        detail: "Automation ready.",
        isDisabled: false
      },
      decision: {
        actionId: "rec-services",
        label: "Boost services",
        reason: "Ready with calibrated strong score 84.",
        score: 0.84,
        signals: [],
        state: "ready",
        verdict: "strong"
      },
      layerTopology: {
        detail: "1 layer edge waiting; do not couple directly into real services.",
        nextAction: {
          detail: "2 audit items must be drained before automated execution resumes.",
          label: "Wait for Simulation"
        },
        openEdges: 2,
        tone: "waiting"
      }
    }).command).toEqual({
      detail: "Wait for Simulation: 2 audit items must be drained before automated execution resumes.",
      isExecutable: false,
      label: "No executable command"
    });
  });

  it("builds execution commands from readiness", () => {
    expect(townAutopilotExecutionCommand({
      actionId: "rec-services",
      label: "Boost services",
      reason: "Ready with calibrated strong score 84.",
      score: 0.84,
      signals: [],
      state: "ready",
      verdict: "strong"
    }, {
      detail: "Boost services is ready for automated execution.",
      isExecutable: true,
      label: "Execution ready",
      tone: "ready"
    })).toEqual({
      actionId: "rec-services",
      detail: "Boost services is ready for automated execution.",
      isExecutable: true,
      label: "Boost services"
    });
    expect(townAutopilotExecutionCommand({
      actionId: "rec-services",
      label: "Boost services",
      reason: "Waiting for calibrated score 58 to reach 72.",
      score: 0.58,
      signals: [],
      state: "waiting",
      verdict: "balanced"
    }, {
      detail: "Waiting for calibrated score 58 to reach 72.",
      isExecutable: false,
      label: "Execution waiting",
      tone: "waiting"
    })).toEqual({
      detail: "Waiting for calibrated score 58 to reach 72.",
      isExecutable: false,
      label: "No executable command"
    });
  });

  it("summarizes automation recovery after audit queue actions", () => {
    expect(townAutopilotRecoverySummary({
      readiness: {
        detail: "1 audit queue item must be cleared before automated execution.",
        isExecutable: false,
        label: "Execution blocked",
        tone: "blocked"
      }
    })).toEqual({
      detail: "Audit queue is still driving the next automation recovery step.",
      label: "Recovery pending",
      tone: "waiting"
    });
    expect(townAutopilotRecoverySummary({
      queueActionResult: { isQueueClear: true },
      readiness: {
        detail: "Boost services is ready for automated execution.",
        isExecutable: true,
        label: "Execution ready",
        tone: "ready"
      }
    })).toEqual({
      detail: "Boost services is ready for automated execution.",
      label: "Automation recovered",
      tone: "ready"
    });
    expect(townAutopilotRecoverySummary({
      queueActionResult: { isQueueClear: true },
      readiness: {
        detail: "Waiting for calibrated score 58 to reach 72.",
        isExecutable: false,
        label: "Execution waiting",
        tone: "waiting"
      }
    })).toEqual({
      detail: "Waiting for calibrated score 58 to reach 72.",
      label: "Recovery waiting",
      tone: "waiting"
    });
    expect(townAutopilotRecoverySummary({
      queueActionResult: { isQueueClear: true },
      readiness: {
        detail: "Automation guard is still holding execution.",
        isExecutable: false,
        label: "Execution blocked",
        tone: "blocked"
      }
    })).toEqual({
      detail: "Automation guard is still holding execution.",
      label: "Recovery blocked",
      tone: "blocked"
    });
    expect(townAutopilotRecoverySummary({
      readiness: {
        detail: "Execution is waiting for trace coverage.",
        isExecutable: false,
        label: "Execution waiting",
        tone: "waiting"
      },
      traceActionResult: {
        detail: "Applied Roadmap, Run outcome, Trace quality and closed this trace gap.",
        label: "Trace completion applied",
        tone: "ready"
      }
    })).toEqual({
      detail: "Applied Roadmap, Run outcome, Trace quality and closed this trace gap.",
      label: "Trace maintenance recovered",
      tone: "ready"
    });
    expect(townAutopilotRecoverySummary({
      readiness: {
        detail: "Execution is waiting for trace coverage.",
        isExecutable: false,
        label: "Execution waiting",
        tone: "waiting"
      },
      traceActionResult: {
        detail: "Applied Roadmap; still missing Run outcome, Trace quality.",
        label: "Trace completion applied partly",
        tone: "watch"
      }
    })).toEqual({
      detail: "Applied Roadmap; still missing Run outcome, Trace quality.",
      label: "Trace maintenance pending",
      tone: "waiting"
    });
  });

  it("guards automatic trace maintenance execution", () => {
    const ready = townAutopilotMaintenanceAction(readyMaintenanceInput());

    expect(ready).toEqual({
      detail: "2 open trace runs can be completed from current context.",
      key: "run-town:7:complete_trace:run-a,run-b",
      label: "Apply trace batch",
      shouldExecute: true,
      tone: "ready"
    });
    expect(townAutopilotMaintenanceAction({
      ...readyMaintenanceInput(),
      completedKey: ready.key
    })).toMatchObject({
      key: ready.key,
      shouldExecute: false,
      tone: "standby"
    });
    expect(townAutopilotMaintenanceAction({
      ...readyMaintenanceInput(),
      isAutopilotEnabled: false
    })).toMatchObject({
      shouldExecute: false,
      tone: "standby"
    });
  });

  it("turns maintenance state into a decision signal", () => {
    expect(townAutopilotMaintenanceSignal(townAutopilotMaintenanceAction(readyMaintenanceInput()))).toEqual({
      label: "Maintenance",
      tone: "good",
      value: "execute:Apply trace batch"
    });
    expect(townAutopilotMaintenanceSignal(townAutopilotMaintenanceAction({
      ...readyMaintenanceInput(),
      isAutopilotEnabled: false
    }))).toEqual({
      label: "Maintenance",
      tone: "neutral",
      value: "hold:Maintenance standby"
    });
  });
});

function readyMaintenanceInput() {
  return {
    historyIds: ["run-a", "run-b"],
    isAutopilotEnabled: true,
    runId: "run-town",
    schedulerIntent: {
      detail: "2 open trace runs can be completed from current context.",
      isExecutable: true,
      kind: "complete_trace",
      label: "Apply trace batch"
    },
    tick: 7
  };
}

function apiSnapshot(recommendations: readonly TownRecommendation[]): TownSimulationSnapshot {
  return {
    ...createDraftTownSnapshot(0),
    recommendations,
    source: {
      mode: "api",
      label: "Simulation API",
      runId: "run-town"
    }
  };
}

function recommendation(id: string, title: string): TownRecommendation {
  return {
    actionTypeId: "town.policy.adjust_services",
    confidence: 0.72,
    estimatedCost: 4,
    expectedUnmetDemandAfter: 0,
    expectedUnmetDemandReduction: 2,
    id,
    parameters: {},
    rationale: title,
    strategy: "aggressive",
    targetObjectIds: ["utility"],
    title
  };
}

function preview(
  score: number,
  verdict: TownRecommendationPreview["verdict"],
  source: TownRecommendationPreview["source"]
): TownRecommendationPreview {
  return {
    confidence: score,
    cost: 4,
    label: "preview",
    projectedRelief: 2,
    score,
    source,
    verdict
  };
}

function calibration(input: Partial<TownBranchCalibrationSummary> = {}): TownBranchCalibrationSummary {
  return {
    averageError: 0,
    bias: "balanced",
    explanation: "ok",
    maxAbsError: 0,
    nextAction: "continue",
    sampleCount: 2,
    verdict: "calibrated",
    worstError: 0,
    ...input
  };
}
