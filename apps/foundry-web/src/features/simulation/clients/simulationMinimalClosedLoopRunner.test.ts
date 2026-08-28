import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  prepareSimulationMinimalClosedLoopDraft,
  runSimulationMinimalClosedLoopDraftUntilSettled
} from "./simulationMinimalClosedLoopRunner";

describe("simulationMinimalClosedLoopRunner", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prepares a draft view model without network work", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const prepared = prepareSimulationMinimalClosedLoopDraft({
      scenario: {
        name: "Prepared",
        scenarioId: "scenario-prepared"
      }
    });

    expect(prepared.state.decision.action).toBe("load_readiness");
    expect(prepared.viewModel).toMatchObject({
      primaryAction: "load_readiness",
      primaryActionEnabled: true,
      status: "needs_readiness"
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prepares a blocked view model for invalid drafts without network work", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const prepared = prepareSimulationMinimalClosedLoopDraft({
      scenario: {
        name: " "
      }
    });

    expect(prepared.state.decision.action).toBe("fix_request");
    expect(prepared.viewModel).toMatchObject({
      disabledReason: "fix_request",
      primaryAction: "fix_request",
      primaryActionEnabled: false,
      status: "blocked"
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("runs draft controller loops until completed and returns a view model", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse(capabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Runner",
          scenarioId: "scenario-runner"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-runner",
          scenarioId: "scenario-runner"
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
          runId: "run-runner"
        },
        states: [],
        tick: {
          runId: "run-runner",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-runner"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-runner"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-runner",
      }));
    vi.stubGlobal("fetch", fetchMock);

    const settled = await runSimulationMinimalClosedLoopDraftUntilSettled({
      scenario: {
        name: "Runner",
        scenarioId: "scenario-runner"
      }
    }, {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });

    expect(settled.run.stopReason).toBe("completed");
    expect(settled.viewModel).toMatchObject({
      primaryAction: "inspect_result",
      runSummary: {
        readinessStepCount: 1,
        runStepCount: 1
      },
      status: "completed"
    });
    expect(settled.viewModel.timeline.map((item) => item.executionKind)).toEqual(["readiness", "run"]);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("returns a blocked view model for invalid drafts without network work", async () => {
    const settled = await runSimulationMinimalClosedLoopDraftUntilSettled({
      scenario: {
        name: " "
      }
    });

    expect(settled.run.stopReason).toBe("blocked");
    expect(settled.viewModel).toMatchObject({
      disabledReason: "fix_request",
      primaryAction: "fix_request",
      primaryActionEnabled: false,
      status: "blocked"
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
