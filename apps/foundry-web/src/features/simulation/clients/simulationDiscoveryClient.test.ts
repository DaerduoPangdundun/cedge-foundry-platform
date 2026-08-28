import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationRun,
  loadSimulationRuns,
  loadSimulationScenario,
  loadSimulationScenarios,
  simulationRunPath,
  simulationRunsPath,
  simulationScenarioPath,
  simulationScenariosPath
} from "./simulationDiscoveryClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationDiscoveryClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds encoded scenario and run discovery paths", () => {
    expect(simulationScenariosPath({ limit: 20 })).toBe("/api/simulations/scenarios?limit=20");
    expect(simulationScenarioPath("scenario one")).toBe("/api/simulations/scenarios/scenario%20one");
    expect(simulationRunsPath("scenario one", { limit: 10 })).toBe(
      "/api/simulations/scenarios/scenario%20one/runs?limit=10"
    );
    expect(simulationRunPath("run one")).toBe("/api/simulation-runs/run%20one");
  });

  it("loads scenario list and scenario detail through apiGet", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenarios",
        scenarios: [{
          name: "City sandbox",
          scenarioId: "scenario-city"
        }]
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "City sandbox",
          scenarioId: "scenario-city"
        }
      }));
    vi.stubGlobal("fetch", fetchMock);

    const scoped = createProjectScopedSimulationUrl("project-one");
    const scenarios = await loadSimulationScenarios(scoped, { limit: 20 });
    const scenario = await loadSimulationScenario(scoped, "scenario-city");

    expect(scenarios.kind).toBe("simulation_scenarios");
    expect(scenario.scenario.scenarioId).toBe("scenario-city");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/simulations/scenarios?limit=20&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/simulations/scenarios/scenario-city?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("loads run list and run detail through apiGet", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_runs",
        runs: [{
          runId: "run-city",
          scenarioId: "scenario-city"
        }]
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 1,
          runId: "run-city",
          scenarioId: "scenario-city"
        }
      }));
    vi.stubGlobal("fetch", fetchMock);

    const scoped = createProjectScopedSimulationUrl("project-one");
    const runs = await loadSimulationRuns(scoped, "scenario-city", { limit: 10 });
    const run = await loadSimulationRun(scoped, "run-city");

    expect(runs.kind).toBe("simulation_runs");
    expect(run.run.currentTick).toBe(1);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/simulations/scenarios/scenario-city/runs?limit=10&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/simulation-runs/run-city?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects mismatched discovery responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      kind: "simulation_runs",
      runs: []
    })));

    await expect(loadSimulationScenario(
      createProjectScopedSimulationUrl("project-one"),
      "scenario-city"
    )).rejects.toThrow("simulation discovery client received non-scenario response");
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}
