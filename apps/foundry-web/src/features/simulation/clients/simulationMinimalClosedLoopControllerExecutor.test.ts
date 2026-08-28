import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  createSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import {
  runSimulationMinimalClosedLoopControllerStep,
  runSimulationMinimalClosedLoopControllerUntilSettled,
  summarizeSimulationMinimalClosedLoopControllerRun,
  timelineSimulationMinimalClosedLoopControllerRun
} from "./simulationMinimalClosedLoopControllerExecutor";

describe("simulationMinimalClosedLoopControllerExecutor", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("advances a preview state through readiness", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(capabilities()));
    vi.stubGlobal("fetch", fetchMock);
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Controller executor"
      }
    });

    const step = await runSimulationMinimalClosedLoopControllerStep(state);

    expect(step.execution.kind).toBe("readiness");
    expect(step.state.request).toBe(state.request);
    expect(step.state.report.stage).toBe("readiness");
    expect(step.state.decision.action).toBe("run");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not advance blocked states", async () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: " "
      }
    });

    const step = await runSimulationMinimalClosedLoopControllerStep(state);

    expect(step.execution.kind).toBe("blocked");
    expect(step.state).toBe(state);
  });

  it("advances a ready state through run execution", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Controller executor",
          scenarioId: "scenario-controller-executor"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-controller-executor",
          scenarioId: "scenario-controller-executor"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [],
        intents: [],
        kind: "simulation_tick",
        metrics: [],
        run: {
          currentTick: 1,
          ledger: {
            authority: "backend_ledger",
            committedTicks: 1,
            lastCommittedTick: 1
          },
          runId: "run-controller-executor"
        },
        states: [],
        tick: {
          runId: "run-controller-executor",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-controller-executor"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-controller-executor"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-controller-executor",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const initial = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Controller executor",
        scenarioId: "scenario-controller-executor"
      }
    });
    const readinessStep = await runSimulationMinimalClosedLoopControllerStep(initial);

    const runStep = await runSimulationMinimalClosedLoopControllerStep(
      readinessStep.state,
      createProjectScopedSimulationUrl("project-one")
    );

    expect(runStep.execution.kind).toBe("run");
    expect(runStep.state.workflow?.result.run.run.runId).toBe("run-controller-executor");
    expect(runStep.state.report.stage).toBe("result");
    expect(runStep.state.decision.action).toBe("inspect_result");
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("runs controller states until completed", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Controller executor",
          scenarioId: "scenario-controller-executor"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-controller-executor",
          scenarioId: "scenario-controller-executor"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [],
        intents: [],
        kind: "simulation_tick",
        metrics: [],
        run: {
          currentTick: 1,
          ledger: {
            authority: "backend_ledger",
            committedTicks: 1,
            lastCommittedTick: 1
          },
          runId: "run-controller-executor"
        },
        states: [],
        tick: {
          runId: "run-controller-executor",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-controller-executor"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-controller-executor"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-controller-executor",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const initial = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Controller executor",
        scenarioId: "scenario-controller-executor"
      }
    });

    const run = await runSimulationMinimalClosedLoopControllerUntilSettled(initial, {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });

    expect(run.stopReason).toBe("completed");
    expect(run.steps.map((step) => step.execution.kind)).toEqual(["readiness", "run"]);
    expect(run.finalState.workflow?.result.run.run.runId).toBe("run-controller-executor");
    expect(run.finalState.decision.action).toBe("inspect_result");
    expect(summarizeSimulationMinimalClosedLoopControllerRun(run)).toEqual({
      blockedStepCount: 0,
      finalDecisionAction: "inspect_result",
      readinessStepCount: 1,
      runStepCount: 1,
      stepCount: 2,
      stopReason: "completed"
    });
    expect(timelineSimulationMinimalClosedLoopControllerRun(run)).toEqual([
      {
        commandKind: "load_readiness",
        decisionAction: "run",
        executionKind: "readiness",
        index: 0,
        reportStage: "readiness",
        reportStatus: "ready"
      },
      {
        commandKind: "run",
        decisionAction: "inspect_result",
        executionKind: "run",
        index: 1,
        reportStage: "result",
        reportStatus: "completed"
      }
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("stops bounded controller runs when blocked", async () => {
    const initial = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: " "
      }
    });

    const run = await runSimulationMinimalClosedLoopControllerUntilSettled(initial);

    expect(run.stopReason).toBe("blocked");
    expect(run.steps).toHaveLength(1);
    expect(run.finalState).toBe(initial);
    expect(summarizeSimulationMinimalClosedLoopControllerRun(run)).toMatchObject({
      blockedStepCount: 1,
      finalDecisionAction: "fix_request",
      stopReason: "blocked"
    });
    expect(timelineSimulationMinimalClosedLoopControllerRun(run)).toEqual([{
      commandKind: "blocked",
      decisionAction: "fix_request",
      executionKind: "blocked",
      index: 0,
      reportStage: "preview",
      reportStatus: "blocked"
    }]);
  });

  it("stops bounded controller runs at max steps", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(capabilities()));
    vi.stubGlobal("fetch", fetchMock);
    const initial = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Controller executor"
      }
    });

    const run = await runSimulationMinimalClosedLoopControllerUntilSettled(initial, {
      maxSteps: 1
    });

    expect(run.stopReason).toBe("max_steps");
    expect(run.steps.map((step) => step.execution.kind)).toEqual(["readiness"]);
    expect(run.finalState.decision.action).toBe("run");
    expect(summarizeSimulationMinimalClosedLoopControllerRun(run)).toMatchObject({
      readinessStepCount: 1,
      runStepCount: 0,
      stepCount: 1,
      stopReason: "max_steps"
    });
    expect(timelineSimulationMinimalClosedLoopControllerRun(run)[0]).toMatchObject({
      commandKind: "load_readiness",
      executionKind: "readiness",
      reportStage: "readiness"
    });
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}

function capabilities() {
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
      workers: readinessSignal("ready")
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
