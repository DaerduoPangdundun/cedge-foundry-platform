import { describe, expect, it } from "vitest";

import { buildTownRunControlPlan, buildTownRunStatusInput, presentTownRunNextActions, primaryTownRunNextAction, summarizeTownRunNextActionAvailability, summarizeTownRunReadinessChecks, townRunAutomationGate, townRunAutopilotControlState, townRunNextActionAvailability, townRunNextActions, townRunPrimaryActionHint, townRunReadinessChecks, townRunStatus, type TownRunStatusInput } from "./townRunStatus";

describe("townRunStatus", () => {
  it("builds run status input from timeline and audit summaries", () => {
    expect(buildTownRunStatusInput({
      auditQueue: {
        detail: "1 evidence repair",
        openItems: 1
      },
      branchCount: 2,
      connection: {
        label: "Simulation API",
        mode: "api",
        runId: "run-town"
      },
      isAdvancing: false,
      isBootstrapping: false,
      recommendationCount: 3,
      source: {
        mode: "api",
        runId: "run-town"
      },
      timelineGuard: {
        reason: "Trace is incomplete.",
        state: "hold"
      },
      timelineSummary: {
        nextAction: "Replay missing trace."
      }
    })).toMatchObject({
      auditQueueDetail: "1 evidence repair",
      auditQueueOpenItems: 1,
      branchCount: 2,
      guardNextAction: "Replay missing trace.",
      guardReason: "Trace is incomplete.",
      guardState: "hold",
      recommendationCount: 3
    });
  });

  it("asks for bootstrap when no run id exists", () => {
    expect(townRunStatus(input({
      connection: {
        label: "Draft",
        mode: "draft",
        runId: undefined
      },
      source: {
        mode: "draft",
        runId: undefined
      }
    }))).toEqual({
      actionIntent: "bootstrap",
      actionLabel: "Bootstrap",
      detail: "No run id is attached yet; start a town run to leave the local draft.",
      isActionable: true,
      state: "needs_bootstrap",
      title: "Draft only",
      tone: "draft"
    });
  });

  it("prioritizes active bootstrap and advancing states", () => {
    expect(townRunStatus(input({ isBootstrapping: true })).state).toBe("bootstrapping");
    expect(townRunStatus(input({ isAdvancing: true })).state).toBe("advancing");
  });

  it("marks API errors as retryable fallback", () => {
    expect(townRunStatus(input({
      connection: {
        detail: "ECONNREFUSED",
        label: "Fallback",
        mode: "error",
        runId: "run-town"
      },
      source: {
        mode: "error",
        runId: "run-town"
      }
    }))).toEqual({
      actionIntent: "bootstrap",
      actionLabel: "Retry bootstrap",
      detail: "ECONNREFUSED",
      isActionable: true,
      state: "error",
      title: "Fallback active",
      tone: "warn"
    });
  });

  it("keeps guard holds separate from connection state", () => {
    expect(townRunStatus(input({ branchCount: 2, guardState: "hold" }))).toEqual({
      actionIntent: "review",
      actionLabel: "Review SOP",
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      isActionable: true,
      state: "guarded",
      title: "Guard hold",
      tone: "blocked"
    });
  });

  it("reports ready runs with or without recommendations", () => {
    expect(townRunStatus(input({ recommendationCount: 2 }))).toMatchObject({
      actionIntent: "compare",
      actionLabel: "Choose action",
      detail: "2 recommendations ready for branch comparison.",
      state: "ready",
      tone: "ready"
    });
    expect(townRunStatus(input({ recommendationCount: 0 }))).toMatchObject({
      actionIntent: "advance",
      actionLabel: "Next tick",
      detail: "Ledger is live; advance the town to generate the next decision point.",
      state: "ready",
      tone: "ready"
    });
  });

  it("uses backend recommendation count for API option readiness", () => {
    const status = townRunStatus(input({
      backendRecommendationCount: 2,
      recommendationCount: 0
    }));
    const checks = townRunReadinessChecks(input({
      backendRecommendationCount: 2,
      recommendationCount: 0
    }));

    expect(status).toMatchObject({
      actionIntent: "compare",
      detail: "2 recommendations ready for branch comparison."
    });
    expect(checks.find((check) => check.id === "options")).toMatchObject({
      detail: "2 candidate actions available from backend health.",
      severity: "pass"
    });
  });

  it("builds readiness checks for a fully ready run", () => {
    const checks = townRunReadinessChecks(input({
      branchCount: 3,
      recommendationCount: 2,
      source: {
        authority: "backend_ledger",
        committedTicks: 4,
        mode: "api",
        runId: "run-town"
      }
    }));
    expect(checks.map((check) => [check.id, check.severity])).toEqual([
      ["ledger", "pass"],
      ["connection", "pass"],
      ["guard", "pass"],
      ["workers", "pass"],
      ["options", "pass"],
      ["evidence", "pass"]
    ]);
    expect(summarizeTownRunReadinessChecks(checks)).toEqual({
      blockedChecks: 0,
      label: "6 pass / 0 watch / 0 block",
      passedChecks: 6,
      tone: "ready",
      totalChecks: 6,
      watchChecks: 0
    });
    expect(checks.find((check) => check.id === "ledger")?.detail).toBe("run run-town; backend ledger authority, 4 committed ticks.");
  });

  it("surfaces worker evidence readiness for API runs", () => {
    const checks = townRunReadinessChecks(input({
      workerEvidence: {
        jobCount: 1,
        latestJobStatus: "leased",
        resultCount: 0,
        tickIndex: 2
      }
    }));
    expect(checks.find((check) => check.id === "workers")).toEqual({
      detail: "1 worker job tracked, latest leased; waiting for committed result evidence for tick 2.",
      id: "workers",
      label: "Workers",
      severity: "watch"
    });

    const readyChecks = townRunReadinessChecks(input({
      workerEvidence: {
        jobCount: 1,
        latestJobStatus: "succeeded",
        resultCount: 1,
        tickIndex: 2
      }
    }));
    expect(readyChecks.find((check) => check.id === "workers")).toEqual({
      detail: "1 worker result for tick 2; 1 job tracked, latest succeeded.",
      id: "workers",
      label: "Workers",
      severity: "pass"
    });
  });

  it("warns when a run source is still a client projection", () => {
    const checks = townRunReadinessChecks(input({
      source: {
        authority: "client_projection",
        mode: "draft",
        runId: "run-town"
      }
    }));

    expect(checks.find((check) => check.id === "ledger")).toEqual({
      detail: "run run-town; local client projection, not backend ledger authority.",
      id: "ledger",
      label: "Ledger",
      severity: "watch"
    });
  });

  it("holds automation until a backend ledger has at least one committed tick", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      source: {
        authority: "backend_ledger",
        committedTicks: 0,
        mode: "api",
        runId: "run-town"
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "ledger")).toEqual({
      actionDetail: "Backend ledger exists but has no committed ticks yet; advance once to establish replayable world state.",
      actionLabel: "Commit first tick",
      detail: "run run-town; backend ledger authority, no committed ticks yet.",
      id: "ledger",
      label: "Ledger",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "ledger",
      detail: "Backend ledger exists but has no committed ticks yet; advance once to establish replayable world state.",
      intent: "advance",
      isEnabled: true,
      label: "Commit first tick",
      severity: "watch"
    });
    expect(plan.automationGate).toEqual({
      detail: "Backend ledger exists but has no committed ticks yet; advance once to establish replayable world state.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("adds backend run health readiness when API health metrics are available", () => {
    const checks = townRunReadinessChecks(input({
      runHealth: {
        blockers: 1,
        score: 0.65,
        state: "blocked",
        watches: 0
      }
    }));

    expect(checks.find((check) => check.id === "backend")).toEqual({
      actionDetail: "Backend run health blocked; score 65%, 1 blocker, 0 watches.",
      actionLabel: "Review backend health",
      detail: "Backend run health blocked; score 65%, 1 blocker, 0 watches.",
      id: "backend",
      label: "Backend",
      severity: "block"
    });
  });

  it("adds backend adapter capabilities to readiness checks", () => {
    const checks = townRunReadinessChecks(input({
      backendCapabilities: {
        persistence: "memory",
        ruleEngine: "inline",
        snapshotMaterializer: "object_set"
      }
    }));

    expect(checks.find((check) => check.id === "backend")).toEqual({
      detail: "Backend adapters ready: object_set snapshots, inline rules, memory persistence.",
      id: "backend",
      label: "Backend",
      severity: "pass"
    });
  });

  it("uses backend town snapshot readiness for backend checks", () => {
    const plan = buildTownRunControlPlan(input({
      backendTownReadiness: {
        status: "blocked",
        issues: [{
          code: "town_snapshot.no_state",
          message: "Town snapshot has no committed simulation state.",
          severity: "error"
        }],
        nextActions: ["Bootstrap or advance the town run before opening the simulation view."]
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "backend")).toEqual({
      actionDetail: "Bootstrap or advance the town run before opening the simulation view.",
      actionLabel: "Bootstrap town run",
      detail: "Backend town snapshot blocked; 1 issue. issues=town_snapshot.no_state. Next: Bootstrap or advance the town run before opening the simulation view.",
      id: "backend",
      label: "Backend",
      severity: "block"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "backend",
      detail: "Bootstrap or advance the town run before opening the simulation view.",
      intent: "bootstrap",
      label: "Bootstrap town run",
      severity: "block"
    });
    expect(plan.automationGate).toMatchObject({
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("watches backend adapter capabilities that are not ontology-backed", () => {
    const checks = townRunReadinessChecks(input({
      backendCapabilities: {
        persistence: "memory",
        ruleEngine: "none",
        snapshotMaterializer: "none"
      }
    }));

    expect(checks.find((check) => check.id === "backend")).toEqual({
      actionDetail: "Backend adapters need attention: none snapshots, none rules, memory persistence.",
      actionLabel: "Review backend adapters",
      detail: "Backend adapters need attention: none snapshots, none rules, memory persistence.",
      id: "backend",
      label: "Backend",
      severity: "watch"
    });
  });

  it("summarizes blocked and watch readiness checks", () => {
    const checks = townRunReadinessChecks(input({
      branchCount: 0,
      connection: {
        detail: "No route",
        label: "Fallback",
        mode: "error",
        runId: undefined
      },
      guardState: "hold",
      recommendationCount: 0,
      source: {
        detail: "No route",
        mode: "error",
        runId: undefined
      }
    }));
    expect(checks.map((check) => [check.id, check.severity])).toEqual([
      ["ledger", "block"],
      ["connection", "block"],
      ["guard", "watch"],
      ["options", "watch"],
      ["evidence", "watch"]
    ]);
    expect(summarizeTownRunReadinessChecks(checks)).toEqual({
      blockedChecks: 2,
      label: "0 pass / 3 watch / 2 block",
      passedChecks: 0,
      tone: "blocked",
      totalChecks: 5,
      watchChecks: 3
    });
  });

  it("builds next actions from blocked and watch checks", () => {
    const status = townRunStatus(input({
      branchCount: 0,
      connection: {
        detail: "No route",
        label: "Fallback",
        mode: "error",
        runId: undefined
      },
      guardState: "hold",
      recommendationCount: 0,
      source: {
        detail: "No route",
        mode: "error",
        runId: undefined
      }
    }));
    expect(townRunNextActions(townRunReadinessChecks(input({
      branchCount: 0,
      connection: {
        detail: "No route",
        label: "Fallback",
        mode: "error",
        runId: undefined
      },
      guardState: "hold",
      recommendationCount: 0,
      source: {
        detail: "No route",
        mode: "error",
        runId: undefined
      }
    })), status)).toEqual([{
      checkId: "ledger",
      detail: "No run id is attached yet.",
      intent: "bootstrap",
      label: "Create run ledger",
      priority: 1,
      severity: "block"
    }, {
      checkId: "connection",
      detail: "No route",
      intent: "bootstrap",
      label: "Retry connection",
      priority: 2,
      severity: "block"
    }, {
      checkId: "guard",
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      intent: "review",
      label: "Review SOP guard",
      priority: 4,
      severity: "watch"
    }, {
      checkId: "options",
      detail: "No recommendations; advance one tick to generate options.",
      intent: "advance",
      label: "Generate options",
      priority: 5,
      severity: "watch"
    }, {
      checkId: "evidence",
      detail: "No executed branch history yet.",
      intent: "advance",
      label: "Build evidence trail",
      priority: 6,
      severity: "watch"
    }]);
  });

  it("does not suggest next actions when readiness checks all pass", () => {
    const readyInput = input({ branchCount: 1, recommendationCount: 1 });
    expect(townRunNextActions(townRunReadinessChecks(readyInput), townRunStatus(readyInput))).toEqual([]);
  });

  it("marks next actions as enabled only when they can execute", () => {
    const draftInput = input({
      connection: {
        detail: "Connecting",
        label: "Connecting",
        mode: "draft",
        runId: "run-town"
      },
      recommendationCount: 0
    });
    expect(townRunNextActionAvailability([{
      checkId: "options",
      detail: "No recommendations; advance one tick to generate options.",
      intent: "advance",
      label: "Generate options",
      priority: 4,
      severity: "watch"
    }, {
      checkId: "connection",
      detail: "Connecting",
      intent: "wait",
      label: "Wait for connection",
      priority: 2,
      severity: "watch"
    }, {
      checkId: "guard",
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      intent: "review",
      label: "Review SOP guard",
      priority: 3,
      severity: "watch"
    }], draftInput)).toEqual([{
      checkId: "options",
      detail: "No recommendations; advance one tick to generate options.",
      disabledReason: "Wait for the Simulation API before advancing.",
      intent: "advance",
      isEnabled: false,
      label: "Generate options",
      priority: 4,
      severity: "watch"
    }, {
      checkId: "connection",
      detail: "Connecting",
      disabledReason: "Connecting",
      intent: "wait",
      isEnabled: false,
      label: "Wait for connection",
      priority: 2,
      severity: "watch"
    }, {
      checkId: "guard",
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      disabledReason: undefined,
      intent: "review",
      isEnabled: true,
      label: "Review SOP guard",
      priority: 3,
      severity: "watch"
    }]);
  });

  it("summarizes next action availability", () => {
    expect(summarizeTownRunNextActionAvailability([])).toEqual({
      blockedActions: 0,
      label: "No next actions",
      readyActions: 0,
      tone: "empty",
      totalActions: 0
    });
    expect(summarizeTownRunNextActionAvailability([{
      checkId: "guard",
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      intent: "review",
      isEnabled: true,
      label: "Review SOP guard",
      priority: 3,
      severity: "watch"
    }, {
      checkId: "options",
      detail: "No recommendations; advance one tick to generate options.",
      disabledReason: "Wait for the Simulation API before advancing.",
      intent: "advance",
      isEnabled: false,
      label: "Generate options",
      priority: 4,
      severity: "watch"
    }])).toEqual({
      blockedActions: 1,
      label: "1 ready / 1 blocked",
      readyActions: 1,
      tone: "blocked",
      totalActions: 2
    });
    expect(summarizeTownRunNextActionAvailability([{
      checkId: "ledger",
      detail: "No run id is attached yet.",
      intent: "bootstrap",
      isEnabled: true,
      label: "Create run ledger",
      priority: 1,
      severity: "block"
    }])).toEqual({
      blockedActions: 0,
      label: "1 ready / 0 blocked",
      readyActions: 1,
      tone: "ready",
      totalActions: 1
    });
  });

  it("selects the primary next action", () => {
    const blockedAction = {
      checkId: "options" as const,
      detail: "No recommendations; advance one tick to generate options.",
      disabledReason: "Wait for the Simulation API before advancing.",
      intent: "advance" as const,
      isEnabled: false,
      label: "Generate options",
      priority: 4,
      severity: "watch" as const
    };
    const readyAction = {
      checkId: "guard" as const,
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      intent: "review" as const,
      isEnabled: true,
      label: "Review SOP guard",
      priority: 3,
      severity: "watch" as const
    };
    expect(primaryTownRunNextAction([blockedAction, readyAction])).toBe(readyAction);
    expect(primaryTownRunNextAction([blockedAction])).toBe(blockedAction);
    expect(primaryTownRunNextAction([])).toBeUndefined();
  });

  it("marks the primary next action for presentation", () => {
    const actions = presentTownRunNextActions([{
      checkId: "options",
      detail: "No recommendations; advance one tick to generate options.",
      disabledReason: "Wait for the Simulation API before advancing.",
      intent: "advance",
      isEnabled: false,
      label: "Generate options",
      priority: 4,
      severity: "watch"
    }, {
      checkId: "guard",
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      intent: "review",
      isEnabled: true,
      label: "Review SOP guard",
      priority: 3,
      severity: "watch"
    }]);
    expect(actions.map((action) => [action.checkId, action.isPrimary])).toEqual([
      ["options", false],
      ["guard", true]
    ]);
    expect(presentTownRunNextActions([])).toEqual([]);
  });

  it("builds primary action hints", () => {
    const readyAction = {
      checkId: "guard" as const,
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      intent: "review" as const,
      isEnabled: true,
      label: "Review SOP guard",
      priority: 3,
      severity: "watch" as const
    };
    const blockedAction = {
      checkId: "options" as const,
      detail: "No recommendations; advance one tick to generate options.",
      disabledReason: "Wait for the Simulation API before advancing.",
      intent: "advance" as const,
      isEnabled: false,
      label: "Generate options",
      priority: 4,
      severity: "watch" as const
    };
    expect(townRunPrimaryActionHint(readyAction, townRunStatus(input()))).toEqual({
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      label: "Primary action",
      tone: "ready"
    });
    expect(townRunPrimaryActionHint(blockedAction, townRunStatus(input()))).toEqual({
      detail: "Wait for the Simulation API before advancing.",
      label: "Primary blocked",
      tone: "blocked"
    });
    expect(townRunPrimaryActionHint(undefined, townRunStatus(input({ recommendationCount: 0 })))).toEqual({
      detail: "Ledger is live; advance the town to generate the next decision point.",
      label: "Status action",
      tone: "ready"
    });
  });

  it("builds a complete run control plan", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 0,
      guardState: "hold",
      recommendationCount: 0
    }), { nextActionLimit: 2 });
    expect(plan.status.state).toBe("guarded");
    expect(plan.readinessSummary.label).toBe("3 pass / 3 watch / 0 block");
    expect(plan.nextActionSummary).toEqual({
      blockedActions: 0,
      label: "2 ready / 0 blocked",
      readyActions: 2,
      tone: "ready",
      totalActions: 2
    });
    expect(plan.nextActions.map((action) => [action.checkId, action.isPrimary])).toEqual([
      ["guard", true],
      ["options", false]
    ]);
    expect(plan.primaryAction?.label).toBe("Review SOP guard");
    expect(plan.primaryActionHint).toEqual({
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      label: "Primary action",
      tone: "ready"
    });
    expect(plan.automationGate).toEqual({
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      isOpen: false,
      label: "Automation held",
      tone: "blocked"
    });
  });

  it("carries specific guard hold reason through the run control plan", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 1,
      guardNextAction: "Replay or repair the missing autopilot command trace before resuming automation.",
      guardReason: "Autopilot command trace coverage is incomplete; hold automation until execution evidence is repaired.",
      guardState: "hold",
      recommendationCount: 1
    }));
    const detail = "Autopilot command trace coverage is incomplete; hold automation until execution evidence is repaired. Replay or repair the missing autopilot command trace before resuming automation.";

    expect(plan.status).toMatchObject({
      detail,
      state: "guarded"
    });
    expect(plan.readinessChecks.find((check) => check.id === "guard")?.detail).toBe(detail);
    expect(plan.automationGate).toEqual({
      detail,
      isOpen: false,
      label: "Automation held",
      tone: "blocked"
    });
  });

  it("promotes resident guard guidance into an executable manual action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 1,
      guardNextAction: "Pause autopilot and test a resident-focused relief branch before the next automated action.",
      guardReason: "Resident pressure or service need is rising across the timeline.",
      guardState: "hold",
      recommendationCount: 1
    }));

    expect(plan.primaryAction).toMatchObject({
      checkId: "guard",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief",
      severity: "watch"
    });
    expect(plan.primaryActionHint).toEqual({
      detail: "Resident pressure or service need is rising across the timeline. Pause autopilot and test a resident-focused relief branch before the next automated action.",
      label: "Primary action",
      tone: "ready"
    });
  });

  it("promotes resource guard guidance into an executable inventory buffer action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 1,
      guardNextAction: "Prefer buffer or conservative actions until resource cost stabilizes.",
      guardReason: "Resource cost is unstable across the timeline.",
      guardState: "hold",
      recommendationCount: 1
    }));

    expect(plan.primaryAction).toMatchObject({
      checkId: "guard",
      intent: "manual_action",
      isEnabled: true,
      label: "Run inventory buffer",
      manualActionId: "buffer_inventory",
      severity: "watch"
    });
  });

  it("promotes a critical resident care queue into an executable manual action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 1,
      recommendationCount: 2,
      residentCareQueue: {
        criticalCount: 1,
        queueState: "critical",
        topItems: [{
          label: "North service workers #1",
          pressureScore: 0.91,
          reason: "critical pressure"
        }],
        watchCount: 2
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "residents")).toMatchObject({
      actionLabel: "Run resident relief",
      id: "residents",
      label: "Residents",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief",
      severity: "watch"
    });
    expect(plan.primaryAction?.detail).toContain("North service workers #1");
  });

  it("promotes facility bottlenecks into an executable bottleneck buffer action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 1,
      facilityBottleneck: {
        bottleneckCount: 1,
        label: "1 constrained by water",
        shortageResources: ["water"],
        state: "critical",
        totalLoadLoss: 0.34
      },
      recommendationCount: 2
    }));

    expect(plan.readinessChecks.find((check) => check.id === "facilities")).toMatchObject({
      actionLabel: "Run bottleneck buffer",
      id: "facilities",
      label: "Facilities",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "facilities",
      intent: "manual_action",
      isEnabled: true,
      label: "Run bottleneck buffer",
      manualActionId: "buffer_bottleneck",
      severity: "watch"
    });
    expect(plan.primaryAction?.detail).toContain("shortage water");
  });

  it("promotes queued service outcomes into a service boost action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 1,
      recommendationCount: 2,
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
    }));

    expect(plan.readinessChecks.find((check) => check.id === "services")).toMatchObject({
      actionLabel: "Boost services",
      id: "services",
      label: "Services",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "services",
      intent: "manual_action",
      isEnabled: true,
      label: "Boost services",
      manualActionId: "boost_services",
      severity: "watch"
    });
    expect(plan.primaryAction?.detail).toContain("3 waiting");
  });

  it("promotes expiring backend policy lifecycle into policy cancellation", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      policyLifecycle: {
        activeEffectCount: 2,
        activeLeverCount: 1,
        averagePriorityScore: 0.72,
        evidenceBackedEffectCount: 1,
        maxRemainingTicks: 1,
        missingEvidenceEffectCount: 1,
        priorityScoredEffectCount: 2,
        state: "expiring",
        topLevers: []
      },
      recommendationCount: 2
    }));

    expect(plan.readinessChecks.find((check) => check.id === "policies")).toMatchObject({
      actionLabel: "Cancel policies",
      detail: "Policy lifecycle expiring; 2 active, 1 ticks left, evidence 1/2, priority 72.",
      id: "policies",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "policies",
      detail: "Policy lifecycle expiring; 2 active, 1 ticks left, evidence 1/2, priority 72. Cancel policy effects before the next automated branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Cancel policies",
      manualActionId: "cancel_policy_effects"
    });
  });

  it("promotes critical backend policy affordability into budget buffering", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      policyAffordability: {
        affordableCount: 1,
        budgetCurrent: 6,
        budgetWarningLevel: 24,
        recommendationCount: 3,
        state: "critical",
        topCost: 18,
        totalCost: 31,
        unaffordableCount: 2
      },
      recommendationCount: 3
    }));

    expect(plan.readinessChecks.find((check) => check.id === "policies")).toMatchObject({
      actionLabel: "Buffer inventory",
      detail: "Policy budget critical; 1/3 affordable, total cost 31, top cost 18, budget 6.",
      id: "policies",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "policies",
      detail: "Policy budget critical; 1/3 affordable, total cost 31, top cost 18, budget 6. Buffer policy budget before choosing a high-cost branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Buffer inventory",
      manualActionId: "buffer_inventory"
    });
  });

  it("keeps watch-level policy affordability as budget review", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      policyAffordability: {
        affordableCount: 3,
        budgetCurrent: 40,
        budgetWarningLevel: 24,
        recommendationCount: 3,
        state: "watch",
        topCost: 15,
        totalCost: 30,
        unaffordableCount: 0
      },
      recommendationCount: 3
    }));

    expect(plan.readinessChecks.find((check) => check.id === "policies")).toMatchObject({
      detail: "Policy budget watch; 3/3 affordable, total cost 30, top cost 15, budget 40.",
      id: "policies",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "policies",
      detail: "Policy budget watch; 3/3 affordable, total cost 30, top cost 15, budget 40.",
      intent: "review",
      isEnabled: true,
      label: "Review policy evidence"
    });
  });

  it("keeps missing policy evidence as review when effects are not expiring", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      policyLifecycle: {
        activeEffectCount: 3,
        activeLeverCount: 2,
        evidenceBackedEffectCount: 1,
        maxRemainingTicks: 4,
        missingEvidenceEffectCount: 2,
        priorityScoredEffectCount: 0,
        state: "active",
        topLevers: []
      },
      recommendationCount: 2
    }));

    expect(plan.readinessChecks.find((check) => check.id === "policies")).toMatchObject({
      detail: "Policy lifecycle active; 3 active, 4 ticks left, evidence 1/3.",
      id: "policies",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "policies",
      detail: "Policy lifecycle active; 3 active, 4 ticks left, evidence 1/3.",
      intent: "review",
      isEnabled: true,
      label: "Review policy evidence"
    });
  });

  it("does not add a facility readiness check when bottlenecks are clear", () => {
    const checks = townRunReadinessChecks(input({
      facilityBottleneck: {
        bottleneckCount: 0,
        label: "No facility bottleneck",
        shortageResources: [],
        state: "clear",
        totalLoadLoss: 0
      }
    }));

    expect(checks.some((check) => check.id === "facilities")).toBe(false);
  });

  it("promotes worsening care effectiveness into resident relief even when the queue is clear", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentCareEffectiveness: {
        affectedTargets: 2,
        improvedTargets: 1,
        label: "1/2 care targets improved",
        serviceNeedDelta: 0.06,
        state: "worsening",
        stressDelta: 0.08,
        worsenedTargets: 1
      },
      residentCareQueue: {
        criticalCount: 0,
        queueState: "clear",
        topItems: [],
        watchCount: 0
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "residents")).toMatchObject({
      detail: "Care effectiveness is worsening: 1/2 care targets improved, stress +0.08, need +0.06.",
      id: "residents",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief"
    });
  });

  it("adds idle backend resident policy coverage to resident relief details", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentCareQueue: {
        criticalCount: 1,
        queueState: "critical",
        topItems: [{
          label: "North worker",
          pressureScore: 0.87,
          reason: "stress"
        }],
        watchCount: 2
      },
      residentPolicyEffects: {
        activeCount: 0,
        householdIncomeCount: 0,
        residentReliefCount: 0,
        serviceCount: 0,
        state: "idle"
      }
    }));

    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief"
    });
    expect(plan.primaryAction?.detail).toContain("Backend resident policy coverage is idle; no resident-facing policy effect is active.");
  });

  it("adds narrow backend resident policy coverage to resident relief details", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentStateView: {
        attentionState: "watch",
        linkedIdentityCount: 8,
        partialIdentityCount: 1,
        riskCount: 0,
        totalResidents: 9,
        unlinkedIdentityCount: 0,
        unreviewedRiskCount: 0,
        watchCount: 2
      },
      residentPolicyEffects: {
        activeCount: 1,
        householdIncomeCount: 0,
        residentReliefCount: 0,
        serviceCount: 1,
        state: "active"
      }
    }));

    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      detail: "Resident state views watch; 0 risk / 2 watch, 8/9 linked. Run resident relief before the next automated branch. Backend resident policy coverage is active but narrow: 1 active / relief 0 / income 0 / service 1.",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief"
    });
  });

  it("promotes missed high-priority behavior coverage into resident relief", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentBehaviorCoverage: {
        coveredCount: 0,
        highCoveredCount: 0,
        highIntentCount: 1,
        items: [{
          covered: false,
          intentId: "intent-care",
          priority: "high",
          residentId: "resident-1",
          residentLabel: "North worker",
          type: "seek_care"
        }],
        missedHighCount: 1,
        state: "missed",
        targetCount: 0,
        totalIntentCount: 1
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "residents")).toMatchObject({
      actionLabel: "Run resident relief",
      detail: "Resident behavior coverage missed; 0/1 intents covered, 0/1 high, 1 high missed.",
      id: "residents",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      detail: "Resident behavior coverage missed; 0/1 intents covered, 0/1 high, 1 high missed. Run resident relief before the next automated branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief"
    });
  });

  it("promotes missed high-priority identity behavior coverage into dossier review", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentBehaviorCoverage: {
        coveredCount: 0,
        highCoveredCount: 0,
        highIntentCount: 1,
        items: [{
          covered: false,
          intentId: "intent-identity",
          priority: "high",
          residentId: "resident-2",
          residentLabel: "South elder",
          type: "review_identity"
        }],
        missedHighCount: 1,
        state: "missed",
        targetCount: 0,
        totalIntentCount: 1
      }
    }));

    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      detail: "Resident behavior coverage missed; 0/1 intents covered, 0/1 high, 1 high missed. Review resident dossiers before the next automated branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Review resident dossiers",
      manualActionId: "resident_dossier_review"
    });
  });

  it("uses backend resident selection identity risk as a dossier review action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentSelection: {
        attentionState: "risk",
        focusedResidentId: "resident-risk",
        focusedResidentLabel: "Risk Resident",
        manualActionId: "resident_dossier_review",
        pressureScore: 0.82,
        reason: "identity_risk"
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "residents")).toMatchObject({
      actionLabel: "Review resident dossiers",
      detail: "Backend resident focus risk; Risk Resident needs dossier review (identity_risk, score 82).",
      id: "residents",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      detail: "Backend resident focus risk; Risk Resident needs dossier review (identity_risk, score 82). Review resident dossiers before the next automated branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Review resident dossiers",
      manualActionId: "resident_dossier_review"
    });
  });

  it("uses backend resident selection care pressure as a resident relief action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentSelection: {
        attentionState: "watch",
        focusedResidentId: "resident-care",
        focusedResidentLabel: "Care Resident",
        manualActionId: "resident_relief",
        pressureScore: 0.74,
        reason: "care_pressure"
      }
    }));

    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      detail: "Backend resident focus watch; Care Resident needs resident relief (care_pressure, score 74). Run resident relief before the next automated branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief"
    });
  });

  it("promotes backend resident state-view identity risk into dossier review", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentCareQueue: {
        criticalCount: 0,
        queueState: "clear",
        topItems: [],
        watchCount: 0
      },
      residentStateView: {
        attentionState: "risk",
        linkedIdentityCount: 7,
        partialIdentityCount: 2,
        riskCount: 3,
        totalResidents: 9,
        unlinkedIdentityCount: 0,
        unreviewedRiskCount: 4,
        watchCount: 1
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "residents")).toMatchObject({
      actionLabel: "Review resident dossiers",
      detail: "Resident state views risk; 3 risk / 1 watch, 4 unreviewed identity risk.",
      id: "residents",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      intent: "manual_action",
      isEnabled: true,
      label: "Review resident dossiers",
      manualActionId: "resident_dossier_review"
    });
  });

  it("promotes backend resident state-view watch into resident relief", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      recommendationCount: 2,
      residentStateView: {
        attentionState: "watch",
        linkedIdentityCount: 8,
        partialIdentityCount: 1,
        riskCount: 0,
        totalResidents: 9,
        unlinkedIdentityCount: 0,
        unreviewedRiskCount: 0,
        watchCount: 2
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "residents")).toMatchObject({
      actionLabel: "Run resident relief",
      detail: "Resident state views watch; 0 risk / 2 watch, 8/9 linked.",
      id: "residents",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "residents",
      detail: "Resident state views watch; 0 risk / 2 watch, 8/9 linked. Run resident relief before the next automated branch.",
      intent: "manual_action",
      isEnabled: true,
      label: "Run resident relief",
      manualActionId: "resident_relief"
    });
  });

  it("blocks automation while audit queue items are open", () => {
    const plan = buildTownRunControlPlan(input({
      auditQueueDetail: "1 evidence repair / 1 provenance review",
      auditQueueOpenItems: 2,
      branchCount: 2,
      guardState: "clear",
      recommendationCount: 2
    }));

    expect(plan.readinessChecks.find((check) => check.id === "evidence")).toEqual({
      detail: "1 evidence repair / 1 provenance review",
      id: "evidence",
      label: "Evidence",
      severity: "block"
    });
    expect(plan.readinessSummary).toEqual({
      blockedChecks: 1,
      label: "5 pass / 0 watch / 1 block",
      passedChecks: 5,
      tone: "blocked",
      totalChecks: 6,
      watchChecks: 0
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "evidence",
      detail: "1 evidence repair / 1 provenance review",
      intent: "review",
      isEnabled: true,
      label: "Review audit queue",
      severity: "block"
    });
    expect(plan.primaryActionHint).toEqual({
      detail: "1 evidence repair / 1 provenance review",
      label: "Primary action",
      tone: "ready"
    });
    expect(plan.automationGate).toEqual({
      detail: "1 evidence repair / 1 provenance review",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
    expect(townRunAutopilotControlState({
      automationGate: plan.automationGate,
      decisionState: "ready",
      isEnabled: true
    })).toEqual({
      detail: "1 evidence repair / 1 provenance review",
      isDisabled: true,
      label: "Autopilot held",
      tone: "blocked"
    });
  });

  it("holds automation while trace coverage is mixed", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 3,
      recommendationCount: 2,
      traceCoverage: {
        detail: "1 explained / 1 partial / 1 empty across 3 runs.",
        label: "Trace coverage mixed",
        tone: "watch"
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "trace")).toEqual({
      detail: "1 explained / 1 partial / 1 empty across 3 runs.",
      id: "trace",
      label: "Trace",
      severity: "watch"
    });
    expect(plan.readinessSummary).toEqual({
      blockedChecks: 0,
      label: "6 pass / 1 watch / 0 block",
      passedChecks: 6,
      tone: "watch",
      totalChecks: 7,
      watchChecks: 1
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "trace",
      detail: "1 explained / 1 partial / 1 empty across 3 runs.",
      intent: "review",
      isEnabled: true,
      label: "Review trace coverage",
      severity: "watch"
    });
    expect(plan.automationGate).toEqual({
      detail: "1 explained / 1 partial / 1 empty across 3 runs.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("promotes trace batch completion when derivable trace gaps are available", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 3,
      recommendationCount: 2,
      traceCompletionBatch: {
        completableRuns: 2,
        detail: "2 / 3 open trace runs can be completed from current context; 1 remain blocked.",
        label: "Trace batch partial",
        tone: "watch"
      },
      traceCoverage: {
        detail: "1 explained / 2 partial / 0 empty across 3 runs.",
        label: "Trace coverage mixed",
        tone: "watch"
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "trace")).toEqual({
      actionDetail: "2 / 3 open trace runs can be completed from current context; 1 remain blocked.",
      actionLabel: "Apply trace batch",
      detail: "1 explained / 2 partial / 0 empty across 3 runs.",
      id: "trace",
      label: "Trace",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "trace",
      detail: "2 / 3 open trace runs can be completed from current context; 1 remain blocked.",
      intent: "complete_trace",
      isEnabled: true,
      label: "Apply trace batch",
      severity: "watch"
    });
  });

  it("watches maintenance coverage after traced runs exist", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 3,
      recommendationCount: 2,
      traceCoverage: {
        detail: "3 explained / 0 partial / 0 empty across 3 runs.",
        label: "Trace coverage explained",
        tone: "ready"
      },
      traceMaintenanceCoverage: {
        detail: "1 / 3 traced runs include maintenance state.",
        label: "Maintenance coverage partial",
        tone: "watch",
        totalTraceRuns: 3
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "maintenance")).toEqual({
      detail: "1 / 3 traced runs include maintenance state.",
      id: "maintenance",
      label: "Maintenance",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "maintenance",
      detail: "1 / 3 traced runs include maintenance state.",
      intent: "review",
      isEnabled: true,
      label: "Review maintenance coverage",
      severity: "watch"
    });
  });

  it("promotes maintenance batch completion when maintenance gaps are derivable", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 3,
      recommendationCount: 2,
      traceCompletionBatch: {
        completableRuns: 2,
        detail: "2 / 2 open trace runs can be completed from current context.",
        label: "Trace batch ready",
        tone: "ready"
      },
      traceCoverage: {
        detail: "3 explained / 0 partial / 0 empty across 3 runs.",
        label: "Trace coverage explained",
        tone: "ready"
      },
      traceMaintenanceCoverage: {
        detail: "1 / 3 traced runs include maintenance state.",
        label: "Maintenance coverage partial",
        tone: "watch",
        totalTraceRuns: 3
      }
    }));

    expect(plan.readinessChecks.find((check) => check.id === "maintenance")).toEqual({
      actionDetail: "2 / 2 open trace runs can be completed from current context.",
      actionLabel: "Apply maintenance batch",
      detail: "1 / 3 traced runs include maintenance state.",
      id: "maintenance",
      label: "Maintenance",
      severity: "watch"
    });
    expect(plan.primaryAction).toMatchObject({
      checkId: "maintenance",
      detail: "2 / 2 open trace runs can be completed from current context.",
      intent: "complete_trace",
      isEnabled: true,
      label: "Apply maintenance batch",
      severity: "watch"
    });
  });

  it("holds automation while layer contracts are not fully live", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      layerTopology: {
        detail: "1 layer edge waiting; do not couple directly into real services.",
        nextAction: {
          detail: "2 audit items must be drained before automated execution resumes.",
          label: "Wait for Simulation"
        },
        openEdges: 2,
        tone: "waiting"
      },
      recommendationCount: 2
    }));

    expect(plan.readinessChecks.find((check) => check.id === "layers")).toEqual({
      actionDetail: "2 audit items must be drained before automated execution resumes.",
      actionLabel: "Wait for Simulation",
      detail: "1 layer edge waiting; do not couple directly into real services.",
      id: "layers",
      label: "Layers",
      severity: "watch"
    });
    expect(plan.readinessSummary).toEqual({
      blockedChecks: 0,
      label: "6 pass / 1 watch / 0 block",
      passedChecks: 6,
      tone: "watch",
      totalChecks: 7,
      watchChecks: 1
    });
    expect(plan.primaryAction).toEqual({
      checkId: "layers",
      detail: "2 audit items must be drained before automated execution resumes.",
      intent: "wait",
      isEnabled: true,
      label: "Wait for Simulation",
      priority: 3,
      severity: "watch"
    });
    expect(plan.primaryActionHint).toEqual({
      detail: "2 audit items must be drained before automated execution resumes.",
      label: "Primary action",
      tone: "ready"
    });
    expect(plan.automationGate).toEqual({
      detail: "2 audit items must be drained before automated execution resumes.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("surfaces blocked layer contracts as a review action", () => {
    const plan = buildTownRunControlPlan(input({
      branchCount: 2,
      layerTopology: {
        detail: "2 layer edges blocked; keep fallback isolated.",
        nextAction: {
          detail: "Ontology-backed snapshot input is unavailable.",
          label: "Review Ontology"
        },
        openEdges: 1,
        tone: "blocked"
      },
      recommendationCount: 2
    }));

    expect(plan.primaryAction).toEqual({
      checkId: "layers",
      detail: "Ontology-backed snapshot input is unavailable.",
      intent: "review",
      isEnabled: true,
      label: "Review Ontology",
      priority: 3,
      severity: "block"
    });
    expect(plan.primaryActionHint).toEqual({
      detail: "Ontology-backed snapshot input is unavailable.",
      label: "Primary action",
      tone: "ready"
    });
    expect(plan.automationGate).toEqual({
      detail: "Ontology-backed snapshot input is unavailable.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("opens automation only for enabled compare actions", () => {
    const status = townRunStatus(input({ recommendationCount: 2 }));
    expect(townRunAutomationGate(input({ recommendationCount: 2 }), {
      checkId: "options",
      detail: "2 candidate actions available.",
      intent: "compare",
      isEnabled: true,
      label: "Choose action",
      priority: 4,
      severity: "watch"
    }, status)).toEqual({
      detail: "2 candidate actions available.",
      isOpen: true,
      label: "Automation ready",
      tone: "ready"
    });
    expect(townRunAutomationGate(input({ recommendationCount: 0 }), {
      checkId: "options",
      detail: "No recommendations; advance one tick to generate options.",
      intent: "advance",
      isEnabled: true,
      label: "Generate options",
      priority: 4,
      severity: "watch"
    }, townRunStatus(input({ recommendationCount: 0 })))).toMatchObject({
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
    expect(townRunAutomationGate(input({
      branchCount: 1,
      recommendationCount: 2
    }), undefined, townRunStatus(input({
      branchCount: 1,
      recommendationCount: 2
    })))).toEqual({
      detail: "2 recommendations ready for branch comparison.",
      isOpen: true,
      label: "Automation ready",
      tone: "ready"
    });
    expect(townRunAutomationGate(input({
      recommendationCount: 2,
      runHealth: {
        blockers: 1,
        score: 0.65,
        state: "blocked",
        watches: 0
      }
    }), {
      checkId: "options",
      detail: "2 candidate actions available.",
      intent: "compare",
      isEnabled: true,
      label: "Choose action",
      priority: 4,
      severity: "watch"
    }, townRunStatus(input({
      recommendationCount: 2
    })))).toEqual({
      detail: "Backend run health blocked; score 65%, 1 blocker, 0 watches.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("keeps automation closed until backend ledger authority has committed ticks", () => {
    const compareAction = {
      checkId: "options" as const,
      detail: "2 candidate actions available.",
      intent: "compare" as const,
      isEnabled: true,
      label: "Choose action",
      priority: 4,
      severity: "watch" as const
    };
    const clientProjection = input({
      branchCount: 1,
      recommendationCount: 2,
      source: {
        authority: "client_projection",
        mode: "draft",
        runId: "run-town"
      },
      workerEvidence: {
        jobCount: 2,
        latestJobStatus: "succeeded",
        resultCount: 2,
        tickIndex: 4
      }
    });
    expect(townRunAutomationGate(clientProjection, compareAction, townRunStatus(clientProjection))).toEqual({
      detail: "run run-town; local client projection, not backend ledger authority.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });

    const zeroCommitLedger = input({
      branchCount: 1,
      recommendationCount: 2,
      source: {
        authority: "backend_ledger",
        committedTicks: 0,
        mode: "api",
        runId: "run-town"
      },
      workerEvidence: {
        jobCount: 2,
        latestJobStatus: "succeeded",
        resultCount: 2,
        tickIndex: 1
      }
    });
    expect(townRunAutomationGate(zeroCommitLedger, compareAction, townRunStatus(zeroCommitLedger))).toEqual({
      detail: "Backend ledger exists but has no committed ticks yet; advance once to establish replayable world state.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });

    const committedLedger = input({
      branchCount: 1,
      recommendationCount: 2,
      source: {
        authority: "backend_ledger",
        committedTicks: 1,
        mode: "api",
        runId: "run-town"
      }
    });
    expect(townRunAutomationGate(committedLedger, compareAction, townRunStatus(committedLedger))).toEqual({
      detail: "2 candidate actions available.",
      isOpen: true,
      label: "Automation ready",
      tone: "ready"
    });

    const workerEvidenceOnly = input({
      branchCount: 1,
      recommendationCount: 0,
      source: {
        authority: "backend_ledger",
        committedTicks: 2,
        mode: "api",
        runId: "run-town"
      },
      workerEvidence: {
        jobCount: 2,
        latestJobStatus: "succeeded",
        resultCount: 2,
        tickIndex: 2
      }
    });
    const plan = buildTownRunControlPlan(workerEvidenceOnly);
    expect(plan.readinessChecks.find((check) => check.id === "workers")?.severity).toBe("pass");
    expect(plan.automationGate).toEqual({
      detail: "No recommendations; advance one tick to generate options.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    });
  });

  it("builds autopilot control state from gate and decision state", () => {
    const readyGate = {
      detail: "2 recommendations ready for branch comparison.",
      isOpen: true,
      label: "Automation ready",
      tone: "ready" as const
    };
    const heldGate = {
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      isOpen: false,
      label: "Automation held",
      tone: "blocked" as const
    };
    expect(townRunAutopilotControlState({
      automationGate: readyGate,
      decisionState: "ready",
      isEnabled: false
    })).toEqual({
      detail: "2 recommendations ready for branch comparison.",
      isDisabled: false,
      label: "Autopilot off",
      tone: "off"
    });
    expect(townRunAutopilotControlState({
      automationGate: readyGate,
      decisionState: "ready",
      isEnabled: true
    })).toMatchObject({
      isDisabled: false,
      label: "Autopilot on",
      tone: "on"
    });
    expect(townRunAutopilotControlState({
      automationGate: heldGate,
      decisionState: "ready",
      isEnabled: true
    })).toEqual({
      detail: "Automation is paused until the timeline audit has enough positive evidence.",
      isDisabled: true,
      label: "Autopilot held",
      tone: "blocked"
    });
    expect(townRunAutopilotControlState({
      automationGate: readyGate,
      decisionState: "blocked",
      isEnabled: false
    })).toEqual({
      detail: "Autopilot decision is blocked.",
      isDisabled: true,
      label: "Autopilot blocked",
      tone: "blocked"
    });
    expect(townRunAutopilotControlState({
      automationGate: readyGate,
      decisionState: "idle",
      isEnabled: false
    })).toMatchObject({
      isDisabled: false,
      label: "Autopilot off",
      tone: "off"
    });
    expect(townRunAutopilotControlState({
      automationGate: readyGate,
      decisionState: "waiting",
      isEnabled: true
    })).toMatchObject({
      isDisabled: false,
      label: "Autopilot on",
      tone: "on"
    });
  });
});

function input(overrides: Partial<TownRunStatusInput> = {}): TownRunStatusInput {
  return {
    branchCount: 0,
    connection: {
      label: "Simulation API",
      mode: "api",
      runId: "run-town"
    },
    guardState: "clear",
    isAdvancing: false,
    isBootstrapping: false,
    recommendationCount: 1,
    source: {
      mode: "api",
      runId: "run-town"
    },
    workerEvidence: {
      jobCount: 1,
      latestJobStatus: "succeeded",
      resultCount: 1,
      tickIndex: 1
    },
    ...overrides
  };
}
