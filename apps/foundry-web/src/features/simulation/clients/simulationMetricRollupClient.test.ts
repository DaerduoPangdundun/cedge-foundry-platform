import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationMetricRollup,
  simulationMetricRollupPath
} from "./simulationMetricRollupClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationMetricRollupClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the read-scoped metric rollup path with encoded query parameters", () => {
    expect(simulationMetricRollupPath("run one", {
      aggregation: "sum",
      bucketSizeTicks: 5,
      fromTick: 1,
      limit: 100,
      metricKey: "queue.backlog rows",
      scopeId: "node one",
      scopeType: "node",
      toTick: 10
    })).toBe(
      "/api/simulation-runs/run%20one/metrics/rollup?metricKey=queue.backlog+rows&aggregation=sum&bucketSizeTicks=5&fromTick=1&toTick=10&limit=100&scopeType=node&scopeId=node+one"
    );
  });

  it("loads a shared typed metric rollup result through apiGet", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        aggregation: "avg",
        bucketSizeTicks: 2,
        kind: "simulation_metric_rollup",
        metricKey: "city.population",
        points: [{
          bucketEndTick: 2,
          bucketStartTick: 1,
          count: 2,
          value: 12
        }],
        runId: "run-rollup",
        sourceLimit: 1000,
        sourceMetricCount: 2,
        sourceTruncated: false
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationMetricRollup(
      createProjectScopedSimulationUrl("project-one"),
      "run-rollup",
      {
        aggregation: "avg",
        bucketSizeTicks: 2,
        metricKey: "city.population"
      }
    );

    expect(result.kind).toBe("simulation_metric_rollup");
    expect(result.points[0]?.value).toBe(12);
    expect(result.sourceMetricCount).toBe(2);
    expect(result.sourceTruncated).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-rollup/metrics/rollup?metricKey=city.population&aggregation=avg&bucketSizeTicks=2&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects non-rollup responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_metrics",
        metrics: []
      })
    })));

    await expect(loadSimulationMetricRollup(
      createProjectScopedSimulationUrl("project-one"),
      "run-rollup",
      {
        aggregation: "avg",
        bucketSizeTicks: 2,
        metricKey: "city.population"
      }
    )).rejects.toThrow("simulation metric rollup client received invalid response");
  });
});
