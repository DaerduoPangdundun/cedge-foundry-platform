import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  commandSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopCommand";
import {
  applySimulationMinimalClosedLoopReadinessWorkflow,
  applySimulationMinimalClosedLoopRunWorkflow,
  createSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import {
  executeSimulationMinimalClosedLoopCommand
} from "./simulationMinimalClosedLoopCommandExecutor";
import type {
  SimulationMinimalClosedLoopReadinessWorkflowResult,
  SimulationMinimalClosedLoopWorkflowResult
} from "./simulationMinimalClosedLoopWorkflow";

describe("simulationMinimalClosedLoopCommandExecutor", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("executes readiness commands through the readiness workflow", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(capabilities()));
    vi.stubGlobal("fetch", fetchMock);
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Executor"
      }
    });

    const execution = await executeSimulationMinimalClosedLoopCommand(
      commandSimulationMinimalClosedLoopControllerState(state)
    );

    expect(execution.kind).toBe("readiness");
    if (execution.kind === "readiness") {
      expect(execution.workflow.decision.action).toBe("run");
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("executes run commands through the run workflow", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Executor",
          scenarioId: "scenario-executor"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-executor",
          scenarioId: "scenario-executor"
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
          runId: "run-executor"
        },
        states: [],
        tick: {
          runId: "run-executor",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-executor"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-executor"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-executor",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const state = applySimulationMinimalClosedLoopReadinessWorkflow(
      createSimulationMinimalClosedLoopControllerState({
        scenario: {
          name: "Executor",
          scenarioId: "scenario-executor"
        }
      }),
      readinessWorkflowFixture()
    );

    const execution = await executeSimulationMinimalClosedLoopCommand(
      commandSimulationMinimalClosedLoopControllerState(
        state,
        createProjectScopedSimulationUrl("project-one")
      )
    );

    expect(execution.kind).toBe("run");
    if (execution.kind === "run") {
      expect(execution.workflow.result.run.run.runId).toBe("run-executor");
      expect(execution.workflow.decision.action).toBe("inspect_result");
    }
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("returns inspect-result commands without re-running workflows", async () => {
    const workflow = workflowResultFixture();
    const state = applySimulationMinimalClosedLoopRunWorkflow(
      createSimulationMinimalClosedLoopControllerState({
        scenario: {
          name: "Executor"
        }
      }),
      workflow
    );

    const execution = await executeSimulationMinimalClosedLoopCommand(
      commandSimulationMinimalClosedLoopControllerState(state)
    );

    expect(execution).toMatchObject({
      kind: "inspect_result",
      workflow
    });
  });

  it("does not execute blocked commands", async () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: " "
      }
    });

    await expect(executeSimulationMinimalClosedLoopCommand(
      commandSimulationMinimalClosedLoopControllerState(state)
    )).resolves.toMatchObject({
      kind: "blocked"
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

function readinessWorkflowFixture(): SimulationMinimalClosedLoopReadinessWorkflowResult {
  return {
    decision: {
      action: "run",
      blockers: [],
      canProceed: true,
      warnings: []
    },
    readinessResult: {} as SimulationMinimalClosedLoopReadinessWorkflowResult["readinessResult"],
    report: {
      canMutate: true,
      hasAsyncEvidenceReads: false,
      hasDerivedEvidenceReads: false,
      preview: {
        hasRequestIssues: false,
        includesDerivedEvidenceReads: false,
        mutatingStepCount: 3,
        plan: [],
        readOnlyStepCount: 4,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store"],
        stepCount: 7
      },
      stage: "readiness",
      status: "ready",
      surfaces: []
    }
  };
}

function workflowResultFixture(): SimulationMinimalClosedLoopWorkflowResult {
  return {
    decision: {
      action: "inspect_result",
      blockers: [],
      canProceed: true,
      warnings: []
    },
    report: {
      ...readinessWorkflowFixture().report,
      stage: "result",
      status: "completed"
    },
    result: {} as SimulationMinimalClosedLoopWorkflowResult["result"],
    summary: {} as SimulationMinimalClosedLoopWorkflowResult["summary"]
  };
}
