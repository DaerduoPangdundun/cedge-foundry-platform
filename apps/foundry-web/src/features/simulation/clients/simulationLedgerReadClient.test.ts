import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationEvents,
  loadSimulationMetrics,
  loadSimulationState,
  simulationEventsPath,
  simulationMetricsPath,
  simulationStatePath
} from "./simulationLedgerReadClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationLedgerReadClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds encoded raw ledger read paths", () => {
    expect(simulationEventsPath("run one", {
      eventType: "city zone updated",
      fromTick: 1,
      limit: 20,
      toTick: 3
    })).toBe(
      "/api/simulation-runs/run%20one/events?fromTick=1&toTick=3&limit=20&eventType=city+zone+updated"
    );
    expect(simulationMetricsPath("run one", {
      metricKey: "city.population",
      scopeId: "zone north",
      scopeType: "zone"
    })).toBe(
      "/api/simulation-runs/run%20one/metrics?metricKey=city.population&scopeType=zone&scopeId=zone+north"
    );
    expect(simulationStatePath("run one", {
      limit: 10,
      objectId: "zone north",
      objectTypeId: "city zone"
    })).toBe(
      "/api/simulation-runs/run%20one/state?objectTypeId=city+zone&objectId=zone+north&limit=10"
    );
  });

  it("loads typed events through apiGet", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      items: [{
        eventId: "event-one",
        eventType: "city.zone.updated"
      }],
      kind: "simulation_events",
      page: { limit: 100, nextCursor: null, truncated: false },
      runId: "run-city"
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationEvents(
      createProjectScopedSimulationUrl("project-one"),
      "run-city"
    );

    expect(result.kind).toBe("simulation_events");
    expect(result.items[0]?.eventType).toBe("city.zone.updated");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-city/events?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("loads typed metrics and state through apiGet", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [{
          metricKey: "city.population",
          metricValue: 1200
        }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-city"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [{
          objectId: "zone-north",
          objectTypeId: "city_zone"
        }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-city",
      }));
    vi.stubGlobal("fetch", fetchMock);

    const scoped = createProjectScopedSimulationUrl("project-one");
    const metrics = await loadSimulationMetrics(scoped, "run-city");
    const state = await loadSimulationState(scoped, "run-city");

    expect(metrics.kind).toBe("simulation_metrics");
    expect(metrics.items[0]?.metricValue).toBe(1200);
    expect(state.kind).toBe("simulation_state");
    expect(state.items[0]?.objectId).toBe("zone-north");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/simulation-runs/run-city/metrics?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/simulation-runs/run-city/state?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects mismatched ledger read responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      kind: "simulation_metrics",
      items: [],
      page: { limit: 100, nextCursor: null, truncated: false },
      runId: "run-city"
    })));

    await expect(loadSimulationEvents(
      createProjectScopedSimulationUrl("project-one"),
      "run-city"
    )).rejects.toThrow("simulation ledger client received non-events response");
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}
