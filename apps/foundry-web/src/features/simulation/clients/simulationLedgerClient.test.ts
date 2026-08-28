import { afterEach, describe, expect, it, vi } from "vitest";
import {
  advanceSimulationTick,
  createSimulationRun,
  createSimulationScenario,
  simulationRunCreatePath,
  simulationScenarioCreatePath,
  simulationTickAdvancePath
} from "./simulationLedgerClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationLedgerClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds encoded minimal ledger mutation paths", () => {
    expect(simulationScenarioCreatePath()).toBe("/api/simulations/scenarios");
    expect(simulationRunCreatePath("scenario one")).toBe(
      "/api/simulations/scenarios/scenario%20one/runs"
    );
    expect(simulationTickAdvancePath("run one")).toBe("/api/simulation-runs/run%20one/ticks");
  });

  it("creates a scenario through the scoped simulation API", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      kind: "simulation_scenario",
      scenario: {
        name: "City sandbox",
        scenarioId: "scenario-city"
      }
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createSimulationScenario(
      createProjectScopedSimulationUrl("project-one"),
      {
        name: "City sandbox",
        parameters: {
          inputRatePerSecond: 1000
        },
        scenarioId: "scenario-city"
      }
    );

    expect(result.kind).toBe("simulation_scenario");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/scenarios?projectId=project-one",
      expect.objectContaining({
        body: JSON.stringify({
          name: "City sandbox",
          parameters: {
            inputRatePerSecond: 1000
          },
          scenarioId: "scenario-city"
        }),
        credentials: "same-origin",
        method: "POST"
      })
    );
  });

  it("creates a run and advances a tick through typed minimal ledger requests", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-city",
          scenarioId: "scenario-city"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [],
        intents: [],
        kind: "simulation_tick",
        metrics: [{
          metricKey: "city.population",
          metricValue: 1200
        }],
        run: {
          currentTick: 1,
          runId: "run-city"
        },
        states: [],
        tick: {
          tickIndex: 1,
          runId: "run-city"
        }
      }));
    vi.stubGlobal("fetch", fetchMock);

    const scoped = createProjectScopedSimulationUrl("project-one");
    const run = await createSimulationRun(scoped, "scenario-city", {
      clockMode: "manual",
      runId: "run-city"
    });
    const tick = await advanceSimulationTick(scoped, "run-city", {
      metrics: [{
        metricKey: "city.population",
        metricValue: 1200
      }]
    });

    expect(run.kind).toBe("simulation_run");
    expect(tick.kind).toBe("simulation_tick");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/simulations/scenarios/scenario-city/runs?projectId=project-one",
      expect.objectContaining({
        body: JSON.stringify({
          clockMode: "manual",
          runId: "run-city"
        }),
        credentials: "same-origin",
        method: "POST"
      })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/simulation-runs/run-city/ticks?projectId=project-one",
      expect.objectContaining({
        body: JSON.stringify({
          metrics: [{
            metricKey: "city.population",
            metricValue: 1200
          }]
        }),
        credentials: "same-origin",
        method: "POST"
      })
    );
  });

  it("rejects preview-shaped responses from the committed tick endpoint", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      authority: "backend_preview",
      committed: false,
      events: [],
      intents: [],
      kind: "simulation_tick_preview",
      metrics: [],
      run: {
        currentTick: 0,
        runId: "run-city"
      },
      states: [],
      tick: {
        tickIndex: 1,
        runId: "run-city"
      }
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(advanceSimulationTick(
      createProjectScopedSimulationUrl("project-one"),
      "run-city",
      {}
    )).rejects.toThrow("simulation ledger client received non-committed tick response");
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}
