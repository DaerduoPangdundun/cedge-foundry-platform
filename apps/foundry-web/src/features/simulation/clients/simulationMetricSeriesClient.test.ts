import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationMetricSeries,
  simulationMetricSeriesPath
} from "./simulationMetricSeriesClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationMetricSeriesClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the read-scoped metric series path with encoded query parameters", () => {
    expect(simulationMetricSeriesPath("run one", {
      aggregation: "latest",
      bucketSizeTicks: 5,
      fromTick: 1,
      limit: 100,
      metricKey: "queue.backlog rows",
      scopeId: "node one",
      scopeType: "node",
      toTick: 10
    })).toBe(
      "/api/simulation-runs/run%20one/metric-series?metricKey=queue.backlog+rows&aggregation=latest&bucketSizeTicks=5&fromTick=1&toTick=10&limit=100&scopeType=node&scopeId=node+one"
    );
  });

  it("loads a shared typed metric series result through apiGet", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        aggregation: "avg",
        bucketSizeTicks: 2,
        kind: "simulation_metric_series",
        metricKey: "city.population",
        points: [{
          bucketEndTick: 2,
          bucketStartTick: 1,
          count: 2,
          value: 12
        }],
        runId: "run-series",
        sourceLimit: 1000,
        sourceMetricCount: 2,
        sourceTruncated: false
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationMetricSeries(
      createProjectScopedSimulationUrl("project-one"),
      "run-series",
      {
        aggregation: "avg",
        bucketSizeTicks: 2,
        metricKey: "city.population"
      }
    );

    expect(result.kind).toBe("simulation_metric_series");
    expect(result.points[0]?.value).toBe(12);
    expect(result.sourceMetricCount).toBe(2);
    expect(result.sourceTruncated).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-series/metric-series?metricKey=city.population&aggregation=avg&bucketSizeTicks=2&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects non-series responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_metric_rollup",
        points: [],
        sourceLimit: 1000,
        sourceMetricCount: 0,
        sourceTruncated: false
      })
    })));

    await expect(loadSimulationMetricSeries(
      createProjectScopedSimulationUrl("project-one"),
      "run-series",
      {
        aggregation: "avg",
        bucketSizeTicks: 2,
        metricKey: "city.population"
      }
    )).rejects.toThrow("simulation metric series client received invalid response");
  });
});
