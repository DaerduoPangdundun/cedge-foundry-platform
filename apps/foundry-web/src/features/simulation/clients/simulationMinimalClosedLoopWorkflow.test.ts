import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  loadSimulationMinimalClosedLoopReadinessWorkflowFromDraft,
  loadSimulationMinimalClosedLoopReadinessWorkflow,
  runAndSummarizeSimulationMinimalClosedLoop,
  runAndSummarizeSimulationMinimalClosedLoopFromDraft
} from "./simulationMinimalClosedLoopWorkflow";

describe("simulationMinimalClosedLoopWorkflow", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads a non-mutating readiness workflow report before execution", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(capabilities({
      workers: "not_configured"
    })));
    vi.stubGlobal("fetch", fetchMock);

    const workflow = await loadSimulationMinimalClosedLoopReadinessWorkflow({
      scenario: {
        name: "Workflow"
      },
      tick: {},
      workerQuery: {
        jobs: {}
      }
    });

    expect(workflow.readinessResult.readiness.canRun).toBe(false);
    expect(workflow.readinessResult.readiness.blockers).toEqual([
      "simulation workers is not_configured"
    ]);
    expect(workflow.report).toMatchObject({
      canMutate: false,
      hasAsyncEvidenceReads: true,
      status: "blocked",
      stage: "readiness"
    });
    expect(workflow.decision).toEqual({
      action: "resolve_readiness",
      blockers: ["simulation workers is not_configured"],
      canProceed: false,
      warnings: []
    });
    expect(workflow.report.preview.plan.map((step) => step.id)).toEqual([
      "load_capabilities",
      "create_scenario",
      "create_run",
      "advance_tick",
      "load_events",
      "load_metrics",
      "load_state",
      "load_worker_jobs"
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("loads readiness workflow reports directly from drafts", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(capabilities()));
    vi.stubGlobal("fetch", fetchMock);

    const workflow = await loadSimulationMinimalClosedLoopReadinessWorkflowFromDraft({
      evidence: {
        rollup: {
          aggregation: "sum",
          bucketSizeTicks: 1,
          metricKey: "workflow.count"
        }
      },
      scenario: {
        name: "Draft readiness"
      }
    });

    expect(workflow.readinessResult.readiness.canRun).toBe(true);
    expect(workflow.report).toMatchObject({
      canMutate: true,
      hasDerivedEvidenceReads: true,
      stage: "readiness",
      status: "ready"
    });
    expect(workflow.decision).toEqual({
      action: "run",
      blockers: [],
      canProceed: true,
      warnings: []
    });
    expect(workflow.report.preview.plan.at(-1)?.id).toBe("load_rollup");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("runs the minimal closed loop and returns a summary from the produced result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Workflow",
          scenarioId: "scenario-workflow"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-workflow",
          scenarioId: "scenario-workflow"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [{ eventType: "workflow.changed" }],
        intents: [],
        kind: "simulation_tick",
        metrics: [{ metricKey: "workflow.count", metricValue: 1 }],
        run: {
          currentTick: 1,
          runId: "run-workflow"
        },
        states: [{ objectId: "object-one", objectTypeId: "workflow_object" }],
        tick: {
          runId: "run-workflow",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ eventType: "workflow.changed" }],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-workflow"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [{ metricKey: "workflow.count", metricValue: 1 }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-workflow"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [{ objectId: "object-one", objectTypeId: "workflow_object" }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-workflow",
      }));
    vi.stubGlobal("fetch", fetchMock);

    const workflow = await runAndSummarizeSimulationMinimalClosedLoop(
      createProjectScopedSimulationUrl("project-one"),
      {
        scenario: {
          name: "Workflow",
          scenarioId: "scenario-workflow"
        },
        tick: {
          events: [{ eventType: "workflow.changed" }],
          metrics: [{ metricKey: "workflow.count", metricValue: 1 }],
          statePatches: [{
            objectId: "object-one",
            objectTypeId: "workflow_object",
            state: { count: 1 }
          }]
        }
      }
    );

    expect(workflow.result.run.run.runId).toBe("run-workflow");
    expect(workflow.summary).toMatchObject({
      eventCount: 1,
      metricCount: 1,
      mutatingStepCount: 3,
      objectStateCount: 1,
      planStepCount: 7,
      scenarioId: "scenario-workflow",
      tickIndex: 1
    });
    expect(workflow.report).toMatchObject({
      canMutate: true,
      hasAsyncEvidenceReads: false,
      status: "completed",
      stage: "result"
    });
    expect(workflow.decision).toEqual({
      action: "inspect_result",
      blockers: [],
      canProceed: true,
      warnings: []
    });
    expect(workflow.report.summary).toEqual(workflow.summary);
    expect(workflow.report.preview.stepCount).toBe(7);
    expect(workflow.report.surfaces.filter((surface) => surface.required).map((surface) => surface.surface)).toEqual([
      "runtime",
      "store"
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("runs and summarizes minimal closed loops directly from drafts", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Draft Workflow",
          scenarioId: "scenario-draft-workflow"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-draft-workflow",
          scenarioId: "scenario-draft-workflow"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [{ eventType: "draft.changed" }],
        intents: [],
        kind: "simulation_tick",
        metrics: [{ metricKey: "draft.count", metricValue: 2 }],
        run: {
          currentTick: 1,
          runId: "run-draft-workflow"
        },
        states: [],
        tick: {
          runId: "run-draft-workflow",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ eventType: "draft.changed" }],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-draft-workflow"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [{ metricKey: "draft.count", metricValue: 2 }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-draft-workflow"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-draft-workflow",
      }));
    vi.stubGlobal("fetch", fetchMock);

    const workflow = await runAndSummarizeSimulationMinimalClosedLoopFromDraft(
      createProjectScopedSimulationUrl("project-one"),
      {
        events: [{ eventType: "draft.changed" }],
        metrics: [{ metricKey: "draft.count", metricValue: 2 }],
        scenario: {
          name: "Draft Workflow",
          scenarioId: "scenario-draft-workflow"
        },
        tick: {
          actor: "draft-runner"
        }
      }
    );

    expect(workflow.result.tick.tick.tickIndex).toBe(1);
    expect(workflow.summary).toMatchObject({
      eventCount: 1,
      metricCount: 1,
      scenarioId: "scenario-draft-workflow"
    });
    expect(workflow.decision.action).toBe("inspect_result");
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/v1/simulation-runs/run-draft-workflow/ticks?projectId=project-one",
      expect.objectContaining({
        body: JSON.stringify({
          actor: "draft-runner",
          events: [{ eventType: "draft.changed" }],
          metrics: [{ metricKey: "draft.count", metricValue: 2 }]
        }),
        method: "POST"
      })
    );
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}

function capabilities(overrides: {
  workers?: "ready" | "not_configured";
} = {}) {
  return {
    adapters: {
      metricStore: "memory",
      persistence: "memory",
      proposalBridge: "none",
      ruleEngine: "none",
      snapshotMaterializer: "none",
      spatial: "none"
    },
    capabilityId: "core.simulation",
    generatedAt: "2026-06-26T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "none"
    },
    kind: "simulation_capabilities",
    limits: {
      defaultListLimit: 50,
      maxEventsPerRun: 1000,
      maxEventsPerTick: 100,
      maxListLimit: 1000,
      maxMetricsPerRun: 1000,
      maxMetricsPerTick: 100,
      maxObjectStatesPerRun: 1000,
      maxRunnerDiagnosticMessageLength: 1000,
      maxRunnerDiagnosticsPerTick: 20,
      maxRunsPerScenario: 20,
      maxStatePatchesPerTick: 100
    },
    ok: true,
    readiness: {
      migrations: readinessSignal("not_configured"),
      runtime: readinessSignal("ready"),
      schema: readinessSignal("not_configured"),
      store: readinessSignal("ready")
    },
    surfaces: {
      proposals: readinessSignal("ready"),
      replayEvidence: readinessSignal("ready"),
      rollups: readinessSignal("ready"),
      spatial: readinessSignal("ready"),
      workers: readinessSignal(overrides.workers ?? "ready")
    },
    warnings: []
  };
}

function readinessSignal(status: "ready" | "not_configured") {
  return {
    details: `${status} details`,
    mode: status === "ready" ? "ready_mode" : "none",
    status
  };
}
